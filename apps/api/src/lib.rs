//! HTTP adapter: builds the axum app from its dependencies.
//!
//! The server gets its dependencies from [`helpers::bootstrap::ApiContext::create`].
//! Route handlers never wire services themselves.

pub mod config;
pub mod helpers;
pub mod routes;

use std::sync::Arc;

use axum::Router;
use axum::middleware::from_fn;
use chisel_database::DbPool;
use chisel_middleware::{
    CorsOptions, Vaults, catch_panics, cors, deadline, method_not_allowed, request_id,
    request_logger, security_headers,
};
use rsauth::RsAuth;

pub use crate::config::{AppConfig, AppState};

struct AppDependencies {
    config: AppConfig,
    db: DbPool,
    auth: Option<RsAuth>,
}

fn create_app(dependencies: AppDependencies) -> Router {
    let AppDependencies { config, db, auth } = dependencies;
    assert!(
        auth.is_some() || (config.auth_disabled && config.environment.is_local()),
        "protected routes require an authentication provider"
    );
    let cors_options = CorsOptions {
        allow_localhost: config.environment.is_local(),
        allowed_origins: config.cors_allowed_origins.clone(),
    };
    let vaults = Vaults::new(auth.as_ref().and_then(|auth| auth.vault().cloned()));
    let state = AppState {
        config: Arc::new(config),
        db,
        vaults: vaults.clone(),
    };

    let (guarded, openapi) = routes::router(auth.as_ref(), vaults).split_for_parts();
    // Covers the health and sign-in routes. Protected routes set theirs behind the guard.
    let guarded = guarded.method_not_allowed_fallback(method_not_allowed);

    // Local documentation has its own public routes.
    #[cfg(feature = "docs")]
    let guarded = if state.config.environment.is_local() {
        guarded.merge(routes::docs::router(openapi))
    } else {
        guarded
    };
    #[cfg(not(feature = "docs"))]
    drop(openapi);

    guarded
        .layer(from_fn(deadline))
        .layer(catch_panics())
        .layer(from_fn(request_logger))
        .layer(from_fn(request_id))
        .layer(from_fn(security_headers))
        .layer(cors(cors_options))
        .with_state(state)
}
