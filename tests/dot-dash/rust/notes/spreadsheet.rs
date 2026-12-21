use super::*;
fn fixture() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("fixtures")
}
#[test]
fn compressed_and_expanded_limits() {
    let t = tempfile::tempdir().unwrap();
    let p = t.path().join("large.xlsx");
    File::create(&p).unwrap().set_len(MAX_BYTES + 1).unwrap();
    assert!(workbook(File::open(p).unwrap())
        .err()
        .unwrap()
        .to_string()
        .contains("128 MiB"));
    assert!(
        workbook(File::open(fixture().join("expanded.xlsx")).unwrap())
            .err()
            .unwrap()
            .to_string()
            .contains("512 MiB")
    );
}
#[test]
fn sparse_bounds() {
    for (v, e) in [
        (vec![], (0, 0)),
        (vec![(0, 0)], (1, 1)),
        (vec![(100000, 10)], (1, 1)),
        (vec![(0, 0), (100000, 10)], (100001, 11)),
    ] {
        let mut it = v.into_iter();
        assert_eq!(
            bounds(|| Ok(it.next().map(|p| Cell::new(p, DataRef::Int(1))))).unwrap(),
            e
        );
    }
    let mut n = 0;
    let b = bounds(|| {
        n += 1;
        Ok((n <= 10_000_001).then(|| Cell::new((n, 0), DataRef::Int(1))))
    });
    assert!(b.is_err());
    assert!(check_size((20000, 500)).is_ok());
    assert!(check_size((20001, 500)).is_err());
    assert!(check_size((1, 513)).is_err());
}
#[test]
fn workbook_types_and_cache() {
    let root = File::open(fixture()).unwrap();
    let mut c = Cache::default();
    for path in ["book.xls", "book.ods"] {
        let mut b = workbook(File::open(fixture().join(path)).unwrap()).unwrap();
        assert_eq!(dimensions(&mut b, "Scores").unwrap(), None);
        assert_eq!(
            c.request(&root, &json!({"path":path,"sheet":"Scores"}))
                .unwrap()["rows"],
            json!([["Value"]])
        );
    }
    let mut req = json!({"path":"book.xlsx","op":"spreadsheet-meta"});
    let meta = c.request(&root, &req).unwrap();
    println!("workbook {meta}");
    assert_eq!(meta["sheets"].as_array().unwrap().len(), 5);
    req["op"] = json!("spreadsheet-rows");
    for name in ["empty", "long", "wide", "far"] {
        req["sheet"] = json!(name);
        let res = c.request(&root, &req);
        match name {
            "empty" => assert_eq!(res.unwrap()["totalRows"], 0),
            "long" => assert_eq!(
                res.unwrap()["headers"][0].as_str().unwrap().chars().count(),
                32767
            ),
            "wide" => assert!(res.unwrap_err().to_string().contains("512")),
            _ => assert_eq!(res.unwrap()["totalRows"], 100000),
        }
    }
    req["sheet"] = json!("Data '字' 1");
    let data = c.request(&root, &req).unwrap();
    println!("cells {data}");
    assert_eq!(data["rows"][0][3], "20");
    assert_eq!(data["rows"][1][0], "2.5");
    for (k, v, n) in [
        ("query", json!("ALP"), 1),
        ("query", json!(""), 2),
        ("filters", json!([{"id":"1","value":"beTa"}]), 1),
        ("filters", json!([{"id":"700","value":"z"}]), 0),
        ("filters", json!([]), 2),
    ] {
        req[k] = v;
        assert_eq!(c.request(&root, &req).unwrap()["totalRows"], n);
    }
    for (id, desc, first) in [("0", false, "2.5"), ("0", true, "10"), ("999", false, "10")] {
        req["sorting"] = json!([{"id":id,"desc":desc}]);
        assert_eq!(c.request(&root, &req).unwrap()["rows"][0][0], first);
    }
}
