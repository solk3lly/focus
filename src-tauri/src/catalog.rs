use crate::backend::{Outcome, Params, Reply};
use serde_json::{json, Value};
use std::{
    collections::{HashMap, HashSet},
    time::Instant,
};

struct Bucket {
    start: Instant,
    count: usize,
    pages: HashSet<String>,
}
pub struct Catalog {
    data: Value,
    users: HashMap<String, Bucket>,
}
impl Catalog {
    pub fn new() -> Self {
        Self {
            data: serde_json::from_str(include_str!(concat!(env!("OUT_DIR"), "/catalog.json")))
                .unwrap(),
            users: HashMap::new(),
        }
    }
    pub fn get(&mut self, user: &str, path: &str, q: &Params) -> Outcome {
        self.users.retain(|_, b| b.start.elapsed().as_secs() < 60);
        let b = self.users.entry(user.into()).or_insert_with(|| Bucket {
            start: Instant::now(),
            count: 0,
            pages: HashSet::new(),
        });
        let unavailable = || Reply::error(404, "Material unavailable.");
        let limited = || Reply {
            status: 429,
            body: json!({"error":"Too many requests.","retryAfter":60-b.start.elapsed().as_secs().min(60)}),
            range: None,
        };
        if let Some(page) = self.data["pages"].get(path) {
            if b.pages.len() >= 30 && !b.pages.contains(path) {
                return Err(limited());
            }
            b.pages.insert(path.into());
            return Ok(Reply::ok(page.clone()));
        }
        if b.count >= 60 {
            return Err(limited());
        }
        b.count += 1;
        let param = |k: &str| q.get(k).map(String::as_str).unwrap_or("");
        let id = param("id");
        if path == "/study/library/catalog.json" {
            return self.data["books"]
                .get(id)
                .cloned()
                .map(Reply::ok)
                .ok_or_else(unavailable);
        }
        if path != "/api/catalog" {
            return Err(unavailable());
        }
        let kind = param("kind");
        let term = param("q").trim().to_lowercase();
        let offset = param("offset").parse::<usize>().unwrap_or(0);
        let matches = |val: &Value| {
            val.as_str()
                .is_some_and(|v| v.to_lowercase().contains(&term))
        };
        let entries: Vec<_> = self.data["entries"]
            .as_array()
            .unwrap()
            .iter()
            .filter(|e| {
                (id.is_empty() || e["id"] == id)
                    && (matches!(kind, "" | "all") || e["kind"] == kind)
                    && (!q.contains_key("ids")
                        || param("ids").split(',').take(20).any(|v| e["id"] == v))
                    && (term.is_empty()
                        || ["title", "titleEn", "description", "subject", "subjectEn"]
                            .iter()
                            .any(|k| matches(&e[*k]))
                        || (e["kind"] == "roadmap"
                            && e["topics"].as_array().is_some_and(|ts| {
                                ts.iter()
                                    .any(|t| matches(&t["title"]) || matches(&t["titleEn"]))
                            })))
            })
            .collect();
        Ok(Reply::ok(
            json!({"hasBooks":self.data["books"].as_object().is_some_and(|books| !books.is_empty()),"total":entries.len(),"items":entries.iter().skip(offset).take(20).collect::<Vec<_>>()}),
        ))
    }
}

#[test]
fn quotas_and_publication() {
    let mut catalog = Catalog::new();
    let path = "/api/catalog";
    let q = Params::from([("kind".into(), "roadmap".into())]);
    assert!(
        catalog.get("a", path, &q).unwrap().body["total"]
            .as_u64()
            .unwrap()
            > 0
    );
    for _ in 1..60 {
        catalog.get("a", path, &q).unwrap();
    }
    assert_eq!(catalog.get("a", path, &q).unwrap_err().status, 429);
    assert_eq!(
        catalog
            .get("b", "/study/library/documents/unpublished.json", &q)
            .unwrap_err()
            .status,
        404
    );
}
