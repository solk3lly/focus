use super::files::{file_ext, valid, Dir};
use super::Notes;
use rustix::fs::OFlags;
use std::{
    fs::{self, File},
    io::{ErrorKind, Read, Seek, SeekFrom},
    os::unix::fs::OpenOptionsExt,
    path::Path,
    sync::Mutex,
};
use tauri::{http, AppHandle, Manager, UriSchemeResponder};

pub const MAX_CHUNK: u64 = 2 * 1024 * 1024;
pub const MAX_FULL: u64 = 64 * 1024 * 1024;

pub fn mime_type(path: &str) -> &'static str {
    match file_ext(path).as_str() {
        "md" | "markdown" => "text/markdown; charset=utf-8",
        "txt" | "log" | "rst" | "adoc" | "org" | "ini" | "cfg" | "conf" | "diff" | "patch"
        | "tex" | "bib" => "text/plain; charset=utf-8",
        "py" | "pyw" => "text/x-python; charset=utf-8",
        "js" | "mjs" | "cjs" => "text/javascript; charset=utf-8",
        "ts" | "tsx" | "jsx" | "rs" | "c" | "h" | "cpp" | "cc" | "cxx" | "hpp" | "hh" | "java"
        | "kt" | "go" | "rb" | "lua" | "php" | "sql" | "sh" | "bash" | "zsh" | "toml" | "yaml"
        | "yml" | "scss" | "sass" | "less" => "text/plain; charset=utf-8",
        "json" | "jsonc" | "jsonl" | "ndjson" => "application/json; charset=utf-8",
        "html" | "htm" => "text/html; charset=utf-8",
        "css" => "text/css; charset=utf-8",
        "xml" | "xsl" => "application/xml; charset=utf-8",
        "csv" => "text/csv; charset=utf-8",
        "tsv" => "text/tab-separated-values; charset=utf-8",
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "webp" => "image/webp",
        "gif" => "image/gif",
        "svg" => "image/svg+xml",
        "bmp" => "image/bmp",
        "avif" => "image/avif",
        "ico" => "image/x-icon",
        "tif" | "tiff" => "image/tiff",
        "heic" => "image/heic",
        "heif" => "image/heif",
        "pdf" => "application/pdf",
        "epub" => "application/epub+zip",
        "mobi" | "azw3" => "application/x-mobipocket-ebook",
        "fb2" => "application/x-fictionbook+xml",
        "cbz" => "application/vnd.comicbook+zip",
        "docx" => "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        "odt" => "application/vnd.oasis.opendocument.text",
        "rtf" => "application/rtf",
        "xlsx" => "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "xls" => "application/vnd.ms-excel",
        "xlsb" => "application/vnd.ms-excel.sheet.binary.macroEnabled.12",
        "xlsm" => "application/vnd.ms-excel.sheet.macroEnabled.12",
        "ods" => "application/vnd.oasis.opendocument.spreadsheet",
        "pptx" => "application/vnd.openxmlformats-officedocument.presentationml.presentation",
        "parquet" => "application/vnd.apache.parquet",
        "vtt" => "text/vtt",
        "mp3" => "audio/mpeg",
        "wav" => "audio/wav",
        "ogg" | "opus" => "audio/ogg",
        "flac" => "audio/flac",
        "m4a" => "audio/mp4",
        "aac" => "audio/aac",
        "mp4" => "video/mp4",
        "webm" => "video/webm",
        "mkv" => "video/x-matroska",
        "mov" => "video/quicktime",
        "ogv" => "video/ogg",
        _ => "application/octet-stream",
    }
}

pub fn parse_range(header: &str, total: u64) -> Result<(u64, u64), u16> {
    if total == 0 {
        return Err(416);
    }
    let spec = header.trim().strip_prefix("bytes=").ok_or(416u16)?;
    if spec.contains(',') {
        return Err(416);
    }
    let (start_str, end_str) = spec.split_once('-').ok_or(416u16)?;
    let start_str = start_str.trim();
    let end_str = end_str.trim();
    if start_str.is_empty() {
        let suffix: u64 = end_str.parse().map_err(|_| 416u16)?;
        if suffix == 0 {
            return Err(416);
        }
        let len = suffix.min(total).min(MAX_CHUNK);
        return Ok((total - len, total - 1));
    }
    let start: u64 = start_str.parse().map_err(|_| 416u16)?;
    if start >= total {
        return Err(416);
    }
    let capped_max = start.saturating_add(MAX_CHUNK - 1).min(total - 1);
    if end_str.is_empty() {
        return Ok((start, capped_max));
    }
    let end: u64 = end_str.parse().map_err(|_| 416u16)?;
    if end < start {
        return Err(416);
    }
    Ok((start, end.min(capped_max)))
}

pub fn decode_uri_path(raw: &str) -> Option<String> {
    let bytes = raw.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' {
            if i + 2 >= bytes.len() {
                return None;
            }
            let hi = (bytes[i + 1] as char).to_digit(16)?;
            let lo = (bytes[i + 2] as char).to_digit(16)?;
            let decoded = (hi * 16 + lo) as u8;
            if decoded == 0 {
                return None;
            }
            out.push(decoded);
            i += 3;
        } else {
            out.push(bytes[i]);
            i += 1;
        }
    }
    String::from_utf8(out).ok()
}

pub struct StreamPayload {
    pub status: u16,
    pub content_type: &'static str,
    pub total: u64,
    pub content_len: u64,
    pub range: Option<(u64, u64)>,
    pub body: Vec<u8>,
}

pub fn active_content_csp(path: &str) -> Option<&'static str> {
    match file_ext(path).as_str() {
        "svg" => Some("default-src 'none'; style-src 'unsafe-inline'"),
        "html" | "htm" | "xml" | "xsl" => Some("sandbox; default-src 'none'"),
        _ => None,
    }
}

pub fn serve_file(
    root: &File,
    rel_path: &str,
    range_header: Option<&str>,
) -> Result<StreamPayload, u16> {
    serve_file_opts(root, rel_path, range_header, false)
}

pub fn serve_file_opts(
    root: &File,
    rel_path: &str,
    range_header: Option<&str>,
    head_only: bool,
) -> Result<StreamPayload, u16> {
    serve_file_internal(root, rel_path, range_header, head_only).map_err(|(code, _)| code)
}

fn serve_file_internal(
    root: &File,
    rel_path: &str,
    range_header: Option<&str>,
    head_only: bool,
) -> Result<StreamPayload, (u16, Option<u64>)> {
    if !valid(rel_path) {
        return Err((403, None));
    }
    let p = Path::new(rel_path);
    let parent = p.parent().unwrap_or_else(|| Path::new(""));
    let name = p.file_name().ok_or((403u16, None))?;
    let dir = Dir::open(root, parent).map_err(|e| match e.kind() {
        ErrorKind::NotFound => (404u16, None),
        _ => (403u16, None),
    })?;
    let mut file = fs::OpenOptions::new()
        .read(true)
        .custom_flags((OFlags::NOFOLLOW | OFlags::NONBLOCK).bits() as i32)
        .open(dir.path().join(name))
        .map_err(|e| match e.kind() {
            ErrorKind::NotFound => (404u16, None),
            _ => (403u16, None),
        })?;
    let meta = file.metadata().map_err(|_| (403u16, None))?;
    if !meta.is_file() {
        return Err((403, None));
    }
    let total = meta.len();
    let content_type = mime_type(rel_path);
    if let Some(hdr) = range_header {
        let (start, end) = parse_range(hdr, total).map_err(|code| (code, Some(total)))?;
        let content_len = end - start + 1;
        let body = if head_only {
            Vec::new()
        } else {
            file.seek(SeekFrom::Start(start)).map_err(|_| (500u16, None))?;
            let mut buf = vec![0u8; content_len as usize];
            file.read_exact(&mut buf).map_err(|_| (500u16, None))?;
            buf
        };
        return Ok(StreamPayload {
            status: 206,
            content_type,
            total,
            content_len,
            range: Some((start, end)),
            body,
        });
    }
    if head_only {
        return Ok(StreamPayload {
            status: 200,
            content_type,
            total,
            content_len: total,
            range: None,
            body: Vec::new(),
        });
    }
    if total > MAX_FULL {
        return Err((413, None));
    }
    let mut body = Vec::with_capacity(total as usize);
    file.take(MAX_FULL + 1)
        .read_to_end(&mut body)
        .map_err(|_| (500u16, None))?;
    if body.len() as u64 > MAX_FULL {
        return Err((413, None));
    }
    let content_len = body.len() as u64;
    Ok(StreamPayload {
        status: 200,
        content_type,
        total,
        content_len,
        range: None,
        body,
    })
}

fn parse_ddfile_path(uri: &http::Uri) -> Option<(String, String)> {
    let raw = uri.path().strip_prefix('/')?;
    let (id, rest) = raw.split_once('/')?;
    if id.is_empty() || !id.bytes().all(|b| b.is_ascii_hexdigit()) {
        return None;
    }
    let rel = decode_uri_path(rest)?;
    Some((id.to_string(), rel))
}

fn empty_status(status: u16, total: Option<u64>) -> http::Response<Vec<u8>> {
    let mut builder = http::Response::builder()
        .status(status)
        .header("X-Content-Type-Options", "nosniff");
    if let Some(len) = total {
        builder = builder.header("Content-Range", format!("bytes */{len}"));
    }
    builder.body(Vec::new()).unwrap()
}

pub fn handle_protocol(
    app: &AppHandle,
    request: http::Request<Vec<u8>>,
    responder: UriSchemeResponder,
) {
    let method = request.method().clone();
    if method != http::Method::GET && method != http::Method::HEAD {
        responder.respond(empty_status(405, None));
        return;
    }
    let Some((id, rel)) = parse_ddfile_path(request.uri()) else {
        responder.respond(empty_status(400, None));
        return;
    };
    let root_entry = app
        .state::<Mutex<Notes>>()
        .lock()
        .unwrap()
        .active_root_for(&id);
    let Some((root, single)) = root_entry else {
        responder.respond(empty_status(404, None));
        return;
    };
    if let Some(ref only) = single {
        if only != &rel {
            responder.respond(empty_status(403, None));
            return;
        }
    }
    let range_header = request
        .headers()
        .get(http::header::RANGE)
        .and_then(|v| v.to_str().ok())
        .map(str::to_string);
    let is_head = method == http::Method::HEAD;
    let csp = active_content_csp(&rel);
    tauri::async_runtime::spawn_blocking(move || {
        let resp = match serve_file_internal(&root, &rel, range_header.as_deref(), is_head) {
            Ok(payload) => {
                let mut builder = http::Response::builder()
                    .status(payload.status)
                    .header(http::header::CONTENT_TYPE, payload.content_type)
                    .header(http::header::ACCESS_CONTROL_ALLOW_ORIGIN, "tauri://localhost")
                    .header(http::header::ACCESS_CONTROL_EXPOSE_HEADERS, "Accept-Ranges, Content-Length, Content-Range")
                    .header(http::header::ACCEPT_RANGES, "bytes")
                    .header("X-Content-Type-Options", "nosniff")
                    .header(http::header::CONTENT_LENGTH, payload.content_len.to_string());
                if let Some((start, end)) = payload.range {
                    builder = builder.header(
                        http::header::CONTENT_RANGE,
                        format!("bytes {start}-{end}/{}", payload.total),
                    );
                }
                if let Some(policy) = csp {
                    builder = builder.header(http::header::CONTENT_SECURITY_POLICY, policy);
                }
                builder.body(payload.body).unwrap()
            }
            Err((code, total)) => empty_status(code, total),
        };
        responder.respond(resp);
    });
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::{fs, os::unix::fs::symlink};

    #[test]
    fn parse_range_handles_closed_open_suffix_and_invalid() {
        assert_eq!(parse_range("bytes=0-9", 100), Ok((0, 9)));
        assert_eq!(parse_range("bytes=90-200", 100), Ok((90, 99)));
        assert_eq!(parse_range("bytes=-10", 100), Ok((90, 99)));
        assert_eq!(parse_range("bytes=50-", 100), Ok((50, 99)));
        let big = MAX_CHUNK * 4;
        assert_eq!(parse_range("bytes=0-", big), Ok((0, MAX_CHUNK - 1)));
        assert_eq!(parse_range("bytes=200-300", 100), Err(416));
        assert_eq!(parse_range("bytes=0-1,2-3", 100), Err(416));
        assert_eq!(parse_range("items=0-5", 100), Err(416));
        assert_eq!(parse_range("bytes=0-0", 0), Err(416));
    }

    #[test]
    fn serve_file_streams_bytes_mimes_and_blocks_escapes() {
        let tmp = tempfile::tempdir().unwrap();
        let outside = tempfile::tempdir().unwrap();
        let secret = outside.path().join("secret.txt");
        fs::write(&secret, b"TOP_SECRET").unwrap();
        fs::create_dir(tmp.path().join(".git")).unwrap();
        fs::write(tmp.path().join(".git/config"), b"[core]").unwrap();
        symlink(&secret, tmp.path().join("escape.txt")).unwrap();

        let fixtures = [
            ("clip.mp4", "video/mp4"),
            ("song.mp3", "audio/mpeg"),
            ("paper.pdf", "application/pdf"),
            ("book.epub", "application/epub+zip"),
            ("pic.png", "image/png"),
            ("vec.svg", "image/svg+xml"),
            (
                "doc.docx",
                "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
            ),
        ];
        for (name, _) in fixtures {
            fs::write(tmp.path().join(name), b"0123456789abcdef").unwrap();
        }
        let root = fs::File::open(tmp.path()).unwrap();
        for (name, mime) in fixtures {
            let full = serve_file(&root, name, None).unwrap();
            assert_eq!(full.status, 200);
            assert_eq!(full.content_type, mime);
            assert_eq!(full.body, b"0123456789abcdef");

            let part = serve_file(&root, name, Some("bytes=4-9")).unwrap();
            assert_eq!(part.status, 206);
            assert_eq!(part.range, Some((4, 9)));
            assert_eq!(part.total, 16);
            assert_eq!(part.body, b"456789");
        }
        assert!(matches!(serve_file(&root, ".git/config", None), Err(403)));
        assert!(matches!(serve_file(&root, "../outside", None), Err(403)));
        assert!(matches!(serve_file(&root, "escape.txt", None), Err(403)));
        assert!(matches!(serve_file(&root, "missing.png", None), Err(404)));

        // HEAD skips reading file body and returns Content-Length metadata cleanly.
        let head = serve_file_opts(&root, "clip.mp4", None, true).unwrap();
        assert_eq!(head.status, 200);
        assert_eq!(head.total, 16);
        assert!(head.body.is_empty());
        assert!(active_content_csp("page.html").is_some());
        assert!(active_content_csp("doc.xml").is_some());
        assert!(active_content_csp("vec.svg").is_some());
        assert!(active_content_csp("pic.png").is_none());
    }
}
