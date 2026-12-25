//! The composition root prepares the schema before building the HTTP app.

use std::collections::HashMap;
use std::time::Duration;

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
    /// `None` while sign-in is disabled for local development.
    pub auth: Option<RsAuth>,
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
            auth: auth.clone(),
        });

        Ok(Self {
            config,
            app,
            db,
            auth,
        })
    }
}

/// Deletes expired sessions and stale sign-in records every hour while the server runs.
pub async fn purge(auth: RsAuth) {
    let mut hourly = tokio::time::interval(Duration::from_secs(60 * 60));
    loop {
        hourly.tick().await;
        if let Err(error) = auth.service().purge().await {
            tracing::warn!(error = %error, "api.auth.purge.failed");
        }
    }
}

fn auth_config(vars: &HashMap<String, String>) -> Result<AuthConfig, BoxError> {
    let mut vars = vars.clone();
    vars.entry("AUTH_VAULT".to_owned())
        .or_insert_with(|| "true".to_owned());
    let settings = AuthConfig::parse_with(&vars, &["AUTH_DISABLED"])?;
    // Without vaults the server cannot tell which accounts are encrypted, and would take their
    // plaintext.
    if !settings.vault() {
        return Err("api.config.env.invalid AUTH_VAULT".into());
    }
    // The provider would otherwise write the first administrator token to the log.
    if settings.setup_token().is_none() {
        return Err("api.config.env.invalid AUTH_SETUP_TOKEN".into());
    }
    // rsauth's Postgres storage needs it, and would only say so after migrating.
    if settings.encryption().is_none() {
        return Err("api.config.env.invalid AUTH_ENCRYPTION_KEY".into());
    }
    Ok(settings)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn requires_an_encryption_key() {
        let settings = HashMap::from([
            (
                "AUTH_OPAQUE_SETUP".to_owned(),
                rsauth::opaque::generate_setup(),
            ),
            (
                "AUTH_SETUP_TOKEN".to_owned(),
                "test-admin-setup-token".to_owned(),
            ),
            (
                "AUTH_PUBLIC_URL".to_owned(),
                "https://chisel.example.com".to_owned(),
            ),
        ]);
        assert_eq!(
            auth_config(&settings).unwrap_err().to_string(),
            "api.config.env.invalid AUTH_ENCRYPTION_KEY"
        );
    }

    #[test]
    fn refuses_implicit_setup_tokens() {
        let mut settings = HashMap::from([
            (
                "AUTH_OPAQUE_SETUP".to_owned(),
                rsauth::opaque::generate_setup(),
            ),
            (
                "AUTH_PUBLIC_URL".to_owned(),
                "https://chisel.example.com".to_owned(),
            ),
            ("AUTH_DISABLED".to_owned(), "false".to_owned()),
        ]);
        assert_eq!(
            auth_config(&settings).unwrap_err().to_string(),
            "api.config.env.invalid AUTH_SETUP_TOKEN"
        );
        settings.insert(
            "AUTH_SETUP_TOKEN".to_owned(),
            "test-admin-setup-token".to_owned(),
        );
        settings.insert(
            "AUTH_ENCRYPTION_KEY".to_owned(),
            "BwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwc".to_owned(),
        );
        assert!(auth_config(&settings).unwrap().vault());
        settings.insert("AUTH_VAULT".to_owned(), "false".to_owned());
        assert_eq!(
            auth_config(&settings).unwrap_err().to_string(),
            "api.config.env.invalid AUTH_VAULT"
        );
    }
}
