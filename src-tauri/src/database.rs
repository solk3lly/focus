use postgres::{Client, Config, NoTls};
use serde::Deserialize;
use std::{
    collections::HashMap,
    env,
    fs::{self, OpenOptions},
    os::unix::fs::{DirBuilderExt, OpenOptionsExt},
    path::PathBuf,
    process::{Command, Stdio},
    time::{Duration, SystemTime, UNIX_EPOCH},
};

#[derive(Clone)]
pub struct Database {
    name: String,
    socket: PathBuf,
}
#[derive(Deserialize)]
struct Migration {
    name: String,
    checksum: String,
    body: String,
}
type Failure = Box<dyn std::error::Error>;

impl Database {
    pub fn name(&self) -> &str {
        &self.name
    }

    pub fn local(name: String) -> Result<Self, Failure> {
        if !regex::Regex::new(r"^focus_web(?:_check(?:_[a-z0-9]+)?)?$")?.is_match(&name) {
            return Err("Invalid Focus database".into());
        }
        Ok(Self {
            name,
            socket: PathBuf::from(env::var("HOME")?).join(".local/share/focus-web"),
        })
    }
    fn connect(&self, role: &str) -> Result<Client, postgres::Error> {
        Config::new()
            .host_path(&self.socket)
            .port(55482)
            .dbname(&self.name)
            .user(role)
            .connect_timeout(Duration::from_secs(5))
            .connect(NoTls)
    }
    pub fn client(&self) -> Result<Client, postgres::Error> {
        let mut client = self.connect("focus_app")?;
        client.batch_execute("set statement_timeout = '15s'")?;
        Ok(client)
    }
    // The dump runs before the first schema change while other migrators wait on the lock.
    fn backup(&self) -> Result<PathBuf, Failure> {
        let dir = self.socket.join("migration-backups");
        fs::DirBuilder::new()
            .mode(0o700)
            .recursive(true)
            .create(&dir)?;
        let path = dir.join(format!(
            "{}-{}.dump",
            self.name,
            SystemTime::now().duration_since(UNIX_EPOCH)?.as_nanos()
        ));
        let file = OpenOptions::new()
            .mode(0o600)
            .write(true)
            .create_new(true)
            .open(&path)?;
        let dumped = Command::new("/usr/bin/pg_dump")
            .args(["-Fc", "-w", "-h"])
            .arg(&self.socket)
            .args(["-p", "55482", "-U", "focus_owner", "-d", &self.name])
            .stdout(file.try_clone()?)
            .status()?;
        file.sync_all()?;
        if !dumped.success()
            || !Command::new("/usr/bin/pg_restore")
                .arg("--list")
                .arg(&path)
                .stdout(Stdio::null())
                .status()?
                .success()
        {
            fs::remove_file(path)?;
            return Err("Backup validation failed. No migration was applied.".into());
        }
        fs::File::open(dir)?.sync_all()?;
        Ok(path)
    }
    pub fn migrate(&self) -> Result<(), Failure> {
        let migrations: Vec<Migration> =
            serde_json::from_str(include_str!(concat!(env!("OUT_DIR"), "/migrations.json")))?;
        self.apply(&migrations)
    }
    fn apply(&self, migrations: &[Migration]) -> Result<(), Failure> {
        let mut client = self.connect("focus_owner")?;
        let mut tx = client.transaction()?;
        tx.batch_execute("select pg_advisory_xact_lock(55482);
          create schema if not exists focus_admin;
          create table if not exists focus_admin.migrations
            (name text primary key, checksum text not null, applied_at timestamptz not null default now())")?;
        let applied: HashMap<String, String> = tx
            .query("select name,checksum from focus_admin.migrations", &[])?
            .iter()
            .map(|r| (r.get(0), r.get(1)))
            .collect();
        let n = applied.len();
        if n > migrations.len()
            || migrations[..n]
                .iter()
                .any(|m| applied.get(&m.name) != Some(&m.checksum))
        {
            return Err("Migration history mismatch. Check the database version.".into());
        }
        if n < migrations.len() {
            let path = self.backup()?;
            for m in &migrations[n..] {
                if tx.batch_execute(&m.body).is_err()
                    || tx
                        .execute(
                            "insert into focus_admin.migrations(name,checksum) values ($1,$2)",
                            &[&m.name, &m.checksum],
                        )
                        .is_err()
                {
                    tx.rollback()?;
                    return Err(format!(
                        "Migration {} rolled back. Backup {}",
                        m.name,
                        path.display()
                    )
                    .into());
                }
            }
        }
        tx.commit()?;
        Ok(())
    }
}

#[test]
#[ignore = "requires local focus_web_check"]
fn migration_recovers_atomically() {
    let db = Database::local("focus_web_check".into()).unwrap();
    db.migrate().unwrap();
    let mut plan: Vec<Migration> =
        serde_json::from_str(include_str!(concat!(env!("OUT_DIR"), "/migrations.json"))).unwrap();
    plan.push(Migration {
        name: "test_one".into(),
        checksum: "1".into(),
        body: "create table focus_admin.rollback_probe(id int)".into(),
    });
    plan.push(Migration {
        name: "test_two".into(),
        checksum: "2".into(),
        body: "select 1/0".into(),
    });
    assert!(db
        .apply(&plan)
        .unwrap_err()
        .to_string()
        .contains("test_two rolled back"));
    let mut owner = db.connect("focus_owner").unwrap();
    assert!(owner
        .query_one(
            "select to_regclass('focus_admin.rollback_probe') is null",
            &[]
        )
        .unwrap()
        .get::<_, bool>(0));
    db.migrate().unwrap();
    plan[0].checksum.clear();
    assert!(db
        .apply(&plan)
        .unwrap_err()
        .to_string()
        .contains("history mismatch"));
}
