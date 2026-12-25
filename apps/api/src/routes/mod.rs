//! Route modules. Each exposes `router()` with its OpenAPI-documented handlers; mount it here.

pub mod ai;
pub mod designs;
#[cfg(feature = "docs")]
pub mod docs;
pub mod edits;
pub mod encrypted;
pub mod health;
pub mod mcp;
pub mod photographic;
pub mod photos;
pub mod plan_review;
pub mod preview;
mod sample;

use axum::extract::DefaultBodyLimit;
use axum::middleware::from_fn;
use chisel_contracts::ErrorResponse;
use chisel_middleware::{caller, method_not_allowed, not_found};
use rsauth::RsAuth;
use utoipa::OpenApi;
use utoipa::openapi::security::SecurityRequirement;
use utoipa_axum::router::OpenApiRouter;

use crate::config::AppState;

#[derive(OpenApi)]
#[openapi(
    info(
        title = "Chisel API",
        version = "0.0.0",
        description = "HTTP API built from the Chisel starter."
    ),
    tags((name = "health", description = "Liveness and readiness checks")),
    components(schemas(ErrorResponse))
)]
pub struct ApiDoc;

/// Every documented route, collected into one router plus the OpenAPI document.
pub(crate) fn router(auth: &RsAuth) -> OpenApiRouter<AppState> {
    let usual = ai::router().merge(mcp::router()).fallback(not_found);
    // The guard reads and authenticates the complete body before handing it to a handler.
    let sealed =
        protected(auth, encrypted::router(auth)).layer(DefaultBodyLimit::max(encrypted::MAX_BYTES));
    OpenApiRouter::with_openapi(ApiDoc::openapi())
        .merge(health::router())
        .merge(protected(auth, usual))
        .merge(sealed)
        .merge(auth.router())
}

/// Unknown methods and paths require a sign-in too.
fn protected(auth: &RsAuth, routes: OpenApiRouter<AppState>) -> OpenApiRouter<AppState> {
    let (routes, openapi) = routes.split_for_parts();
    let routes = routes.method_not_allowed_fallback(method_not_allowed);
    let mut routes = OpenApiRouter::with_openapi(openapi).merge(routes.into());
    document_guard(&mut routes);
    routes.layer(from_fn(caller)).layer(auth.guard())
}

/// Advertise the provider's bearer scheme only where its guard is mounted.
fn document_guard(routes: &mut OpenApiRouter<AppState>) {
    let bearer = SecurityRequirement::new(rsauth::SECURITY_SCHEME, Vec::<String>::new());
    for path in routes.get_openapi_mut().paths.paths.values_mut() {
        for operation in [
            &mut path.get,
            &mut path.put,
            &mut path.post,
            &mut path.delete,
            &mut path.options,
            &mut path.head,
            &mut path.patch,
            &mut path.trace,
            &mut path.query,
        ]
        .into_iter()
        .flatten()
        {
            operation.security = Some(vec![bearer.clone()]);
        }
    }
}
