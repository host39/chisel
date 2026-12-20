//! The composition root prepares the schema before building the HTTP app.

use std::collections::HashMap;

use axum::Router;
use chisel_core::BoxError;
use chisel_database::operations::migrate;
use chisel_database::{DbPool, Env};
use chisel_logger::LoggerOptions;
use rsauth::{AuthConfig, RsAuth};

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

        let settings = if config.auth_disabled {
            None
        } else {
            Some(auth_config(&std::env::vars().collect())?)
        };

        let db = chisel_database::create_pool(&config.db);
        migrate::prepare(&db, config.auto_migrate).await?;
        let auth = match settings {
            Some(settings) => Some(
                RsAuth::builder()
                    .pool(db.clone())
                    .config(settings)
                    .build()
                    .await?,
            ),
            None => None,
        };
        let app = create_app(AppDependencies {
            config: config.clone(),
            db: db.clone(),
            auth,
        });

        Ok(Self { config, app, db })
    }
}

fn auth_config(vars: &HashMap<String, String>) -> Result<AuthConfig, BoxError> {
    let settings = AuthConfig::parse(vars)?;
    // The provider would otherwise write the first administrator token to the log.
    if settings.setup_token().is_none() {
        return Err("api.config.env.invalid AUTH_SETUP_TOKEN".into());
    }
    Ok(settings)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn refuses_implicit_setup_tokens() {
        let mut settings = HashMap::from([(
            "AUTH_OPAQUE_SETUP".to_owned(),
            rsauth::opaque::generate_setup(),
        )]);
        assert_eq!(
            auth_config(&settings).unwrap_err().to_string(),
            "api.config.env.invalid AUTH_SETUP_TOKEN"
        );
        settings.insert(
            "AUTH_SETUP_TOKEN".to_owned(),
            "test-admin-setup-token".to_owned(),
        );
        assert!(auth_config(&settings).is_ok());
    }
}
