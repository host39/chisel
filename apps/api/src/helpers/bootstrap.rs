//! The composition root prepares the schema before building the HTTP app.

use axum::Router;
use chisel_core::BoxError;
use chisel_database::operations::migrate;
use chisel_database::{DbPool, Env};
use chisel_logger::LoggerOptions;

use crate::config::AppConfig;
use crate::{AppDependencies, create_app};

pub struct ApiContext {
    pub config: AppConfig,
    pub app: Router,
    pub db: DbPool,
}

impl ApiContext {
    /// Builds the context from the process environment. Must run inside a Tokio runtime.
    pub async fn create() -> Result<Self, BoxError> {
        let env = Env::load();
        let mut config = AppConfig::parse(&env)?;
        config.ai = crate::config::ai::Connections::load(&env)?;
        chisel_logger::init(LoggerOptions {
            environment: config.environment,
            level: config.log_level,
        })?;

        let db = chisel_database::create_pool(&config.db);
        migrate::prepare(&db, config.auto_migrate).await?;
        let app = create_app(AppDependencies {
            config: config.clone(),
            db: db.clone(),
            token_verifier: None,
        });

        Ok(Self { config, app, db })
    }
}
