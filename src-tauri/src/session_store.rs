//! A desktop session is a random token in the user's login keyring.
//! PostgreSQL only receives its digest. Neither value is returned over IPC.
use rand_core::{OsRng, RngCore};
use secret_service::{EncryptionType, Error, SecretService};
use sha2::{Digest, Sha256};
use std::{collections::HashMap, time::Duration};
use zeroize::Zeroizing;

pub struct Token(Zeroizing<Vec<u8>>);

impl Token {
    pub fn new() -> Self {
        let mut bytes = Zeroizing::new(vec![0; 32]);
        OsRng.fill_bytes(&mut bytes);
        Self(bytes)
    }

    pub fn digest(&self) -> Vec<u8> {
        Sha256::digest(&*self.0).to_vec()
    }
}

pub struct SessionStore {
    database: String,
    profile: String,
}

enum Action<'a> {
    Load,
    Save(&'a Token),
    Clear,
}

#[derive(Debug)]
pub struct Unavailable;

impl SessionStore {
    pub fn new(database: &str) -> Self {
        Self {
            database: database.into(),
            profile: "desktop".into(),
        }
    }

    #[cfg(test)]
    pub fn isolated(database: &str, id: u64) -> Self {
        Self {
            database: database.into(),
            profile: format!("check-{id}"),
        }
    }

    fn attributes(&self) -> HashMap<&str, &str> {
        HashMap::from([
            ("application", "io.github.solk3lly.focus"),
            ("database", self.database.as_str()),
            ("profile", self.profile.as_str()),
        ])
    }

    pub fn load(&self) -> Result<Option<Token>, Unavailable> {
        self.run(Action::Load)
    }

    pub fn save(&self, token: Option<&Token>) -> Result<(), Unavailable> {
        self.run(token.map_or(Action::Clear, Action::Save))
            .map(|_| ())
    }

    // Called on the same blocking worker as the PostgreSQL client.
    fn run(&self, action: Action<'_>) -> Result<Option<Token>, Unavailable> {
        tauri::async_runtime::block_on(async {
            tokio::time::timeout(Duration::from_secs(5), self.access(action))
                .await
                .map_err(|_| Unavailable)?
                .map_err(|_| Unavailable)
        })
    }

    async fn access(&self, action: Action<'_>) -> Result<Option<Token>, Error> {
        let service = SecretService::connect(EncryptionType::Dh).await?;
        let collection = service.get_default_collection().await?;
        collection.ensure_unlocked().await?;
        match action {
            Action::Load => {
                let entries = collection.search_items(self.attributes()).await?;
                match entries.as_slice() {
                    [] => return Ok(None),
                    [entry] => {
                        let bytes = Zeroizing::new(entry.get_secret().await?);
                        if bytes.len() == 32 {
                            return Ok(Some(Token(bytes)));
                        }
                        entry.delete().await?;
                    }
                    _ => return Err(Error::Unavailable),
                }
            }
            Action::Save(token) => {
                collection
                    .create_item(
                        "Focus Desktop",
                        self.attributes(),
                        &token.0,
                        true,
                        "application/octet-stream",
                    )
                    .await?;
            }
            Action::Clear => {
                for entry in collection.search_items(self.attributes()).await? {
                    entry.delete().await?;
                }
            }
        }
        Ok(None)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn token_is_random_and_only_its_digest_is_used_for_lookup() {
        let token = Token::new();
        assert_eq!(token.0.len(), 32);
        assert!(token.digest() != *token.0);
        assert!(token.digest() != Token::new().digest());
    }

    #[test]
    fn keyring_scope_is_stable_and_database_specific() {
        let main = SessionStore::new("focus_web");
        assert_eq!(
            main.attributes(),
            SessionStore::new("focus_web").attributes()
        );
        assert_ne!(
            main.attributes(),
            SessionStore::new("focus_web_check").attributes()
        );
        assert_ne!(
            main.attributes(),
            SessionStore::isolated("focus_web", 5).attributes()
        );
    }
}
