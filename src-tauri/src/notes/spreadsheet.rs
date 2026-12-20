use super::*;
use calamine::{open_workbook_auto_from_rs, Cell, Data, DataRef, Range, Reader, Sheets};
use rustix::fs::{openat2, Mode, OFlags, ResolveFlags};
use std::{
    io::{Cursor, Read},
    os::unix::fs::MetadataExt,
    sync::Arc,
};

type Workbook = Sheets<Cursor<Arc<[u8]>>>;
type FileId = (u64, u64, u64, SystemTime);
const MAX_BYTES: u64 = 128 * 1024 * 1024;

#[derive(Default)]
pub struct Cache {
    sheet: Option<Sheet>,
}
struct Sheet {
    identity: FileId,
    name: String,
    data: Range<Data>,
    query: Value,
    order: Vec<usize>,
}

fn workbook(file: File) -> Result<Workbook> {
    let mut buf = Vec::new();
    file.take(MAX_BYTES + 1).read_to_end(&mut buf)?;
    if buf.len() as u64 > MAX_BYTES {
        return Err(Error::other("Workbook exceeds 128 MiB"));
    }
    if buf.starts_with(b"PK") {
        let mut archive = zip::ZipArchive::new(Cursor::new(&buf)).map_err(Error::other)?;
        let mut total = 0u64;
        for i in 0..archive.len() {
            total = total.saturating_add(archive.by_index_raw(i).map_err(Error::other)?.size());
            if total > 512 * 1024 * 1024 {
                return Err(Error::other("Expanded workbook exceeds 512 MiB"));
            }
        }
    }
    open_workbook_auto_from_rs(Cursor::new(Arc::<[u8]>::from(buf))).map_err(Error::other)
}
// A worksheet's declared dimension can be missing or smaller than its data.
// Visit sparse cells without building the dense range Calamine returns for worksheet_range.
fn bounds<'a>(
    mut next: impl FnMut() -> Result<Option<Cell<DataRef<'a>>>>,
) -> Result<(usize, usize)> {
    let (mut top, mut left, mut bottom, mut right) = (u32::MAX, u32::MAX, 0, 0);
    let mut count = 0usize;
    while let Some(cell) = next()? {
        if matches!(cell.get_value(), DataRef::Empty) {
            continue;
        }
        count += 1;
        if count > 10_000_000 {
            return Err(Error::other("Sheet exceeds ten million cells"));
        }
        let (row, col) = cell.get_position();
        top = top.min(row);
        left = left.min(col);
        bottom = bottom.max(row);
        right = right.max(col);
    }
    if count == 0 {
        return Ok((0, 0));
    }
    Ok(((bottom - top) as usize + 1, (right - left) as usize + 1))
}

fn dimensions(book: &mut Workbook, name: &str) -> Result<Option<(usize, usize)>> {
    match book {
        Sheets::Xlsx(book) => {
            let mut reader = book.worksheet_cells_reader(name).map_err(Error::other)?;
            bounds(|| reader.next_cell().map_err(Error::other)).map(Some)
        }
        Sheets::Xlsb(book) => {
            let mut reader = book.worksheet_cells_reader(name).map_err(Error::other)?;
            bounds(|| reader.next_cell().map_err(Error::other)).map(Some)
        }
        // Calamine loads XLS and ODS eagerly. Asking for a range here would
        // clone each sheet just to display its name. Defer that to selection.
        Sheets::Ods(_) | Sheets::Xls(_) => Ok(None),
    }
}

fn check_size((height, width): (usize, usize)) -> Result<()> {
    if height.saturating_mul(width) > 10_000_000 {
        return Err(Error::other("Sheet exceeds ten million cells"));
    }
    if width > 512 {
        return Err(Error::other(
            "Sheet exceeds 512 columns. Open externally to view all columns.",
        ));
    }
    Ok(())
}
fn cell(d: &Data) -> String {
    match d {
        Data::Empty => String::new(),
        Data::String(s) => s.chars().take(32767).collect(),
        _ => d.to_string(),
    }
}
fn column(v: &Value) -> Option<usize> {
    v["id"].as_str()?.parse().ok()
}
impl Sheet {
    fn select(&mut self, arg: &Value) {
        let key = json!([arg["query"], arg["filters"], arg["sorting"]]);
        if self.query == key {
            return;
        }
        let text = arg["query"].as_str().unwrap_or("").to_lowercase();
        let filters = arg["filters"]
            .as_array()
            .into_iter()
            .flatten()
            .filter_map(|v| Some((column(v)?, v["value"].as_str()?.to_lowercase())))
            .collect::<Vec<_>>();
        let sort = arg["sorting"]
            .as_array()
            .into_iter()
            .flatten()
            .filter_map(|v| Some((column(v)?, v["desc"] == true)))
            .collect::<Vec<_>>();
        let data = &self.data;
        self.order = (1..data.height())
            .filter(|&i| {
                let row = &data[i];
                (text.is_empty() || row.iter().any(|v| cell(v).to_lowercase().contains(&text)))
                    && filters.iter().all(|(col, q)| {
                        row.get(*col)
                            .is_some_and(|v| cell(v).to_lowercase().contains(q))
                    })
            })
            .collect();
        for &(col, desc) in sort.iter().rev() {
            if col >= data.width() {
                continue;
            }
            self.order.sort_by(|&a, &b| {
                let (a, b) = (&data[(a, col)], &data[(b, col)]);
                let order = match (a, b) {
                    (Data::Float(x), Data::Float(y)) => x.total_cmp(y),
                    (Data::Int(x), Data::Int(y)) => x.cmp(y),
                    _ => cell(a).cmp(&cell(b)),
                };
                if desc {
                    order.reverse()
                } else {
                    order
                }
            })
        }
        self.query = key;
    }
}
impl Cache {
    pub fn request(&mut self, root: &File, arg: &Value) -> Result<Value> {
        let path = arg["path"]
            .as_str()
            .filter(|p| valid(p) && classify_file(p) == "spreadsheet")
            .ok_or_else(invalid)?;
        let file = File::from(openat2(
            root,
            path,
            OFlags::RDONLY | OFlags::NONBLOCK | OFlags::CLOEXEC,
            Mode::empty(),
            ResolveFlags::BENEATH | ResolveFlags::NO_SYMLINKS,
        )?);
        let meta = file.metadata()?;
        if !meta.is_file() {
            return Err(invalid());
        }
        let identity = (meta.dev(), meta.ino(), meta.len(), meta.modified()?);
        if arg["op"] == "spreadsheet-meta" {
            let mut book = workbook(file)?;
            let mut sheets = Vec::new();
            for name in book.sheet_names() {
                let (rows, cols) = dimensions(&mut book, &name).ok().flatten().unzip();
                sheets.push(json!({"name":name,"rows":rows,"cols":cols}));
            }
            return Ok(json!({"sheets":sheets}));
        }
        let name = arg["sheet"].as_str().ok_or_else(invalid)?;
        if !self
            .sheet
            .as_ref()
            .is_some_and(|s| s.identity == identity && s.name == name)
        {
            self.sheet = None;
            let mut book = workbook(file)?;
            if let Some(size) = dimensions(&mut book, name)? {
                check_size(size)?;
            }
            let data = book.worksheet_range(name).map_err(Error::other)?;
            check_size(data.get_size())?;
            self.sheet = Some(Sheet {
                identity,
                name: name.to_owned(),
                data,
                order: Vec::new(),
                query: Value::Null,
            });
        }
        let sheet = self.sheet.as_mut().unwrap();
        sheet.select(arg);
        let offset = arg["offset"].as_u64().unwrap_or(0) as usize;
        let limit = arg["limit"].as_u64().unwrap_or(500).min(2000) as usize;
        let format = |row: &[Data]| row.iter().map(cell).collect::<Vec<_>>();
        let headers = sheet.data.rows().next().map(format).unwrap_or_default();
        let rows = sheet
            .order
            .iter()
            .skip(offset)
            .take(limit)
            .map(|&i| format(&sheet.data[i]))
            .collect::<Vec<_>>();
        Ok(json!({"headers":headers,"rows":rows,"totalRows":sheet.order.len()}))
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    use std::{io::Write, os::unix::fs::symlink};
    fn make_sheet(path: &std::path::Path, last: &str) {
        let mut zip = zip::ZipWriter::new(File::create(path).unwrap());
        for (name, text) in [
            (
                "_rels/.rels",
                r#"<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>"#,
            ),
            (
                "xl/workbook.xml",
                r#"<workbook xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Scores" sheetId="1" r:id="rId1"/></sheets></workbook>"#,
            ),
            (
                "xl/_rels/workbook.xml.rels",
                r#"<Relationships><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>"#,
            ),
            (
                "xl/worksheets/sheet1.xml",
                r#"<worksheet><dimension ref="A1:A2"/><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>Score</t></is></c></row><row r="2"><c r="A2"><v>20</v></c></row><row r="3"><c r="A3"><v>10</v></c></row></sheetData></worksheet>"#,
            ),
        ] {
            zip.start_file(name, zip::write::SimpleFileOptions::default())
                .unwrap();
            zip.write_all(
                text.replace("A3", last)
                    .replace(
                        "r=\"3\"",
                        &format!("r=\"{}\"", last.trim_start_matches(char::is_alphabetic)),
                    )
                    .as_bytes(),
            )
            .unwrap();
        }
        zip.finish().unwrap();
    }
    #[test]
    fn sparse_sheet_bounds_come_from_cells_before_allocating_a_range() {
        let temp = tempfile::tempdir().unwrap();
        let root = File::open(temp.path()).unwrap();
        let path = temp.path().join("sparse.xlsx");
        make_sheet(&path, "ALL10001");
        let mut cache = Cache::default();
        let meta = cache
            .request(
                &root,
                &json!({"op":"spreadsheet-meta","path":"sparse.xlsx"}),
            )
            .unwrap();
        assert_eq!(meta["sheets"][0]["rows"], 10001);
        let page = cache.request(
            &root,
            &json!({"op":"spreadsheet-rows","path":"sparse.xlsx","sheet":"Scores"}),
        );
        assert!(page.unwrap_err().to_string().contains("ten million"));
    }
    #[test]
    fn paged_workbook_in_sandbox() {
        let temp = tempfile::tempdir().unwrap();
        let root = File::open(temp.path()).unwrap();
        let path = temp.path().join("book.xlsx");
        make_sheet(&path, "A3");
        let mut cache = Cache::default();
        let mut arg = json!({"op":"spreadsheet-meta","path":"book.xlsx"});
        assert_eq!(
            cache.request(&root, &arg).unwrap()["sheets"],
            json!([{"name":"Scores","rows":3,"cols":1}])
        );
        arg = json!({"op":"spreadsheet-rows","path":"book.xlsx","sheet":"Scores","offset":1,"limit":1});
        let page = cache.request(&root, &arg).unwrap();
        assert_eq!(page["headers"], json!(["Score"]));
        assert_eq!(page["rows"], json!([["10"]]));
        assert_eq!(page["totalRows"], 2);
        arg["sorting"] = json!([{"id":"0","desc":false}]);
        assert_eq!(cache.request(&root, &arg).unwrap()["rows"], json!([["20"]]));
        symlink(&path, temp.path().join("link.xlsx")).unwrap();
        std::fs::copy(&path, temp.path().join(".hidden.xlsx")).unwrap();
        for name in ["link.xlsx", ".hidden.xlsx", "../book.xlsx"] {
            arg["path"] = json!(name);
            assert!(cache.request(&root, &arg).is_err())
        }
    }
}
