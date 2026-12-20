use crate::{
    catalog::Catalog,
    database::Database,
    session_store::{SessionStore, Token, Unavailable},
    workspace,
};
use argon2::{password_hash::SaltString, Argon2, PasswordHash, PasswordHasher, PasswordVerifier};
use postgres::Transaction;
use rand_core::OsRng;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{
    collections::HashMap,
    time::{Duration, Instant},
};
use unicode_normalization::UnicodeNormalization;

pub type Params = HashMap<String, String>;
pub type Outcome = Result<Reply, Reply>;
#[derive(Deserialize, Default)]
pub struct Request {
    pub path: String,
    pub method: String,
    pub body: Value,
    pub range: Option<String>,
    pub prefer: Option<String>,
    pub session: Option<String>,
}
#[derive(Serialize, Debug)]
pub struct Reply {
    pub status: u16,
    pub body: Value,
    pub range: Option<String>,
}
impl Reply {
    pub fn ok(body: Value) -> Self {
        Self {
            status: if body.is_null() { 204 } else { 200 },
            body,
            range: None,
        }
    }
    pub fn empty() -> Self {
        Self::ok(Value::Null)
    }
    pub fn error(status: u16, message: &str) -> Self {
        Self {
            status,
            body: json!({"message":message}),
            range: None,
        }
    }
}
pub fn invalid() -> Reply {
    Reply::error(400, "Unsupported workspace request.")
}
fn unauthorized() -> Reply {
    Reply::error(401, "Sign in again.")
}
fn credentials() -> Reply {
    Reply {
        status: 400,
        body: json!({"error_code":"invalid_credentials"}),
        range: None,
    }
}
impl From<postgres::Error> for Reply {
    fn from(e: postgres::Error) -> Self {
        if let Some(err) = e.as_db_error() {
            let code = err.code().code();
            if matches!(
                err.message(),
                "POSITION_CONFLICT" | "CLOUD_CONFLICT" | "ACCOUNT_CHANGED"
            ) {
                return Self::error(409, err.message());
            }
            if matches!(code, "23505" | "23P01" | "PT409") {
                return Self {
                    status: 409,
                    body: json!({"code":code,"message":"Conflicting record."}),
                    range: None,
                };
            }
            if code == "42501" {
                return Self::error(403, "Access denied.");
            }
            if code.starts_with("22") || code.starts_with("23") || code == "P0001" {
                return Self::error(400, "Invalid data.");
            }
            eprintln!("Database error {code}");
        }
        Self::error(
            503,
            "Local database unavailable. Check the focus-web-postgres user service and retry.",
        )
    }
}
impl From<Unavailable> for Reply {
    fn from(_: Unavailable) -> Self {
        Self {
            status: 503,
            body: json!({"error_code":"keyring_unavailable"}),
            range: None,
        }
    }
}
fn role(tx: &mut Transaction, user: &str, session: &str) -> Result<(), Reply> {
    tx.batch_execute("set local role authenticated")?;
    tx.query_one(
        "select set_config('focus.user_id',$1,true),set_config('focus.session_id',$2,true)",
        &[&user, &session],
    )?;
    Ok(())
}

pub struct Backend {
    db: Database,
    store: SessionStore,
    digest: Option<Vec<u8>>,
    attempts: u32,
    reset: Instant,
    catalog: Catalog,
    pub account: Option<String>,
    pub session: Option<String>,
}
impl Backend {
    pub fn new(db: Database) -> Self {
        let store = SessionStore::new(db.name());
        Self::with_store(db, store)
    }
    pub(crate) fn with_store(db: Database, store: SessionStore) -> Self {
        Self {
            db,
            store,
            digest: None,
            attempts: 0,
            reset: Instant::now(),
            catalog: Catalog::new(),
            session: None,
            account: None,
        }
    }
    fn login(&mut self, signup: bool, body: &Value) -> Outcome {
        if Instant::now() >= self.reset {
            self.reset = Instant::now() + Duration::from_secs(60);
            self.attempts = 0
        }
        self.attempts += 1;
        if self.attempts > 30 {
            return Err(Reply::error(429, "Please wait before trying again."));
        }
        let email = body["email"]
            .as_str()
            .unwrap_or("")
            .trim()
            .nfc()
            .collect::<String>()
            .to_lowercase();
        let password = body["password"].as_str().unwrap_or("");
        if email.encode_utf16().count() > 254
            || !regex::Regex::new(r"^[^\s@\p{C}]+@[^\s@\p{C}]+\.[^\s@\p{C}]+$")
                .unwrap()
                .is_match(&email)
            || !(8..=128).contains(&password.encode_utf16().count())
        {
            return Err(credentials());
        }
        let mut client = self.db.client()?;
        let mut tx = client.transaction()?;
        let alg = Argon2::default();
        let hash = || {
            alg.hash_password(password.as_bytes(), &SaltString::generate(&mut OsRng))
                .map(|h| h.to_string())
                .map_err(|_| credentials())
        };
        let user: String = if signup {
            tx.query_one("insert into auth.users(email,password_hash) values ($1,$2) returning id::text",&[&email,&hash()?])
            .map_err(|e|if e.code()==Some(&postgres::error::SqlState::UNIQUE_VIOLATION){
                Reply{status:409,body:json!({"code":"23505","error_code":"email_in_use","message":"This email is already registered."}),range:None}
            }else{e.into()})?.get(0)
        } else {
            let Some(row) = tx.query_opt(
                "select id::text,password_hash from auth.users where email=$1",
                &[&email],
            )?
            else {
                hash()?;
                return Err(credentials());
            };
            let encoded: String = row.get(1);
            let stored = PasswordHash::new(&encoded).map_err(|_| credentials())?;
            alg.verify_password(password.as_bytes(), &stored)
                .map_err(|_| credentials())?;
            row.get(0)
        };
        let previous = self.store.load()?;
        if let Some(token) = &previous {
            tx.execute(
                "delete from auth.sessions where token_hash=$1",
                &[&token.digest()],
            )?;
        }
        let token = Token::new();
        let digest = token.digest();
        // Only desktop sessions opt out of the seven-day web default.
        let id: String = tx.query_one(
            "insert into auth.sessions(user_id,token_hash,not_after) values($1::text::uuid,$2,'infinity'::timestamptz) returning id::text",
            &[&user, &digest],
        )?.get(0);
        if signup {
            role(&mut tx, &user, &id)?;
            tx.execute("insert into public.user_client_state(user_id) values ($1::text::uuid) on conflict do nothing",&[&user])?;
        }
        // A failed keyring write rolls back the session and any signup.
        self.store.save(Some(&token))?;
        if let Err(error) = tx.commit() {
            self.store.save(previous.as_ref())?;
            return Err(error.into());
        }
        self.digest = Some(digest);
        self.account = Some(user.clone());
        self.session = Some(id.clone());
        Ok(Reply::ok(
            json!({"user":{"id":user,"email":email},"sessionId":id}),
        ))
    }
    pub fn handle(&mut self, req: Request) -> Outcome {
        let (path, query) = req.path.split_once('?').unwrap_or((&req.path, ""));
        let q: Params = url::form_urlencoded::parse(query.as_bytes())
            .into_owned()
            .collect();
        let method = req.method.as_str();
        let account = matches!(path, "/api/account/login" | "/api/account/signup");
        if req.body.to_string().len() > if account { 4096 } else { 5 * 1024 * 1024 } {
            return Err(Reply::error(413, "Request too large."));
        }
        if account && method == "POST" {
            return self.login(path.ends_with("/signup"), &req.body);
        }
        let session = path == "/auth/session";
        if session && method == "GET" && self.digest.is_none() {
            self.digest = self.store.load()?.map(|token| token.digest());
        }
        let digest = self.digest.as_ref().ok_or_else(unauthorized)?;
        let mut client = self.db.client()?;
        let mut tx = client.transaction()?;
        let Some(row)=tx.query_opt("select s.id::text,s.user_id::text,u.email from auth.sessions s join auth.users u on u.id=s.user_id where s.token_hash=$1 and s.not_after>now()",&[digest])? else{
            self.forget();
            return Err(unauthorized())
        };
        let (id, user, email): (String, String, String) = (row.get(0), row.get(1), row.get(2));
        let expected = match (session, method) {
            (true, "GET") => Some(id.as_str()),
            (true, "POST") => req.body["sessionId"].as_str(),
            _ => req.session.as_deref(),
        };
        if expected != Some(id.as_str()) {
            return Err(unauthorized());
        }
        if session && method == "DELETE" {
            tx.execute("delete from auth.sessions where token_hash=$1", &[digest])?;
            tx.commit()?;
            self.forget();
            return Ok(Reply::empty());
        }
        role(&mut tx, &user, &id)?;
        let reply = if session && matches!(method, "POST" | "GET") {
            let state: Option<Value> = tx
                .query_opt(
                    "select to_jsonb(s)-'user_id' from public.user_client_state s",
                    &[],
                )?
                .map(|r| r.get(0));
            let seen: bool = tx
                .query_one(
                    "select exists(select from public.desktop_releases where version=$1)",
                    &[&env!("CARGO_PKG_VERSION")],
                )?
                .get(0);
            Reply::ok(json!({"user":user,"email":email,"sessionId":id,"state":state,"seen":seen}))
        } else if path == "/desktop/seen" && method == "POST" {
            tx.execute(
                "insert into public.desktop_releases(version) values ($1) on conflict do nothing",
                &[&env!("CARGO_PKG_VERSION")],
            )?;
            Reply::empty()
        } else if let Some(table) = path.strip_prefix("/api/data/") {
            workspace::query(&mut tx, &user, table, &q, &req)?
        } else if method == "GET" {
            self.catalog.get(&user, path, &q)?
        } else {
            return Err(invalid());
        };
        tx.commit()?;
        self.account = Some(user);
        self.session = Some(id);
        Ok(reply)
    }

    fn forget(&mut self) {
        self.account = None;
        self.session = None;
        self.digest = None;
        // The database has already revoked the token. A locked keyring cannot
        // restore access and the stale entry will be removed on the next boot.
        if self.store.save(None).is_err() {
            eprintln!("Could not remove the revoked desktop token from the keyring.");
        }
    }
}
