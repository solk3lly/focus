//! Tauri IPC command for SQLite FTS5 global full-text search.

use tauri::State;

use crate::db::models::GlobalSearchResult;
use crate::db::search_repo;
use crate::state::AppState;

use super::CommandError;

#[tauri::command]
pub fn global_search(
    state: State<'_, AppState>,
    query: String,
    limit: Option<usize>,
) -> Result<Vec<GlobalSearchResult>, CommandError> {
    let db = state.lock_db()?;
    Ok(search_repo::global_search(
        db.conn(),
        &query,
        limit.unwrap_or(30),
    )?)
}
