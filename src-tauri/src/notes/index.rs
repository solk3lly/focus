use super::*;
use std::collections::HashMap;
#[derive(Default)]
pub struct Index {
    // Fingerprints are disposable. The webview keeps the searchable text and parsed link graph.
    known: HashMap<String, (u64, u128, String)>,
}
impl Index {
    pub fn batch(&mut self, root: &File, arg: &Value) -> Result<Value> {
        let paths = arg["paths"]
            .as_array()
            .filter(|p| p.len() <= 64)
            .ok_or_else(invalid)?;
        let mut rows = vec![];
        let mut bytes = 0;
        for p in paths {
            let path = p
                .as_str()
                .filter(|s| valid(s) && markdown(s))
                .ok_or_else(invalid)?;
            let result = (|| -> Result<Value> {
                let name = Path::new(path);
                let dir = Dir::open(root, name.parent().unwrap())?;
                let target = dir.path().join(name.file_name().unwrap());
                let m = fs::symlink_metadata(&target)?;
                if !m.is_file() {
                    return Err(invalid());
                }
                let time = m
                    .modified()?
                    .duration_since(UNIX_EPOCH)
                    .unwrap_or_default()
                    .as_nanos();
                if arg["refresh"] != true
                    && self
                        .known
                        .get(path)
                        .is_some_and(|prev| prev.0 == m.len() && prev.1 == time)
                {
                    return Ok(json!({"path":path,"unchanged":true}));
                }
                let text = read_text(&target)?;
                let revision = hash(text.as_bytes());
                bytes += text.len();
                self.known
                    .insert(path.into(), (m.len(), time, revision.clone()));
                Ok(json!({"path":path,"text":text,"revision":revision}))
            })();
            rows.push(result.unwrap_or_else(|_| {
                self.known.remove(path);
                json!({"path":path,"failed":true})
            }));
            if bytes >= 1024 * 1024 {
                break;
            }
        }
        Ok(json!(rows))
    }
}
#[test]
fn index_scales() {
    for n in [100, 1000, 10000] {
        let tmp = tempfile::tempdir().unwrap();
        let root = File::open(tmp.path()).unwrap();
        let names: Vec<_> = (0..n).map(|i| format!("doc-{i}.md")).collect();
        for (i, name) in names.iter().enumerate() {
            fs::write(
                tmp.path().join(name),
                format!(
                    "# Test {i}\n[[doc-{}]] {}",
                    (i + 1) % n,
                    if i % 5 == 0 { "needle" } else { "" }
                ),
            )
            .unwrap()
        }
        let start = std::time::Instant::now();
        let mut index = Index::default();
        let mut hits = 0;
        read_text(&tmp.path().join(&names[0])).unwrap();
        let first = start.elapsed();
        for batch in names.chunks(64) {
            let out = index.batch(&root, &json!({"paths":batch})).unwrap();
            hits += out
                .as_array()
                .unwrap()
                .iter()
                .filter(|e| e["text"].as_str().unwrap().contains("needle"))
                .count();
        }
        assert_eq!(hits, n / 5);
        assert_eq!(index.known.len(), n);
        println!(
            "index n={n} first={first:?} full={:?} {}",
            start.elapsed(),
            fs::read_to_string("/proc/self/status")
                .unwrap()
                .lines()
                .find(|s| s.starts_with("VmRSS:"))
                .unwrap()
        );
    }
}
