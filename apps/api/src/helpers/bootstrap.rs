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
    pub auth: RsAuth,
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

        let settings = auth_config(&std::env::vars().collect())?;
        if !config.environment.is_local() && settings.trusted_proxies().is_empty() {
            tracing::warn!(
                "api.auth.proxy.unconfigured Behind a reverse proxy, sign-in limits are shared. Configure AUTH_TRUSTED_PROXIES and overwrite X-Forwarded-For at the proxy."
            );
        }
        let db = chisel_database::create_pool(&config.db);
        migrate::prepare(&db, config.auto_migrate).await?;
        let auth = RsAuth::builder()
            .pool(db.clone())
            .config(settings)
            .build()
            .await?;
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
    let settings = AuthConfig::parse(vars)?;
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
        assert!(auth_config(&settings).is_ok());
        for retired in ["AUTH_DISABLED", "AUTH_VAULT"] {
            let mut vars = settings.clone();
            vars.insert(retired.to_owned(), "true".to_owned());
            assert!(auth_config(&vars).is_err());
        }
    }

    #[test]
    fn proxy_preserves_distinct_client_addresses_for_sign_in_limits() {
        let config = auth_config(&HashMap::from([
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
            (
                "AUTH_ENCRYPTION_KEY".to_owned(),
                "BwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwc".to_owned(),
            ),
            ("AUTH_TRUSTED_PROXIES".to_owned(), "192.0.2.10".to_owned()),
        ]))
        .unwrap();
        let proxy = Some("192.0.2.10".parse().unwrap());
        for client in ["198.51.100.1", "198.51.100.2"] {
            assert_eq!(
                rsauth::client_ip(proxy, [client], config.trusted_proxies()),
                Some(client.parse().unwrap())
            );
        }
    }
}
