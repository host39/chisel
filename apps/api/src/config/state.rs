use std::sync::Arc;

use chisel_database::DbPool;
use chisel_middleware::Vaults;

use crate::config::AppConfig;

/// Shared state handed to every handler via `State<AppState>`.
#[derive(Clone)]
pub struct AppState {
    pub config: Arc<AppConfig>,
    pub db: DbPool,
    pub vaults: Vaults,
    pub(crate) auth: Arc<rsauth::AuthService>,
}
