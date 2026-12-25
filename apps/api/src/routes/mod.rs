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
pub mod projects;
mod sample;

use axum::Extension;
use axum::extract::DefaultBodyLimit;
use axum::middleware::{from_fn, from_fn_with_state};
use chisel_contracts::ErrorResponse;
use chisel_middleware::{UserId, Vaults, caller, method_not_allowed, not_found, plaintext_only};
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
pub(crate) fn router(auth: Option<&RsAuth>, vaults: Vaults) -> OpenApiRouter<AppState> {
    let plaintext = from_fn_with_state(vaults, plaintext_only);
    let usual = projects::router()
        .merge(sample::router())
        .merge(photographic::router())
        .merge(plan_review::router())
        .merge(preview::router())
        .merge(designs::router())
        .merge(edits::router())
        .layer(plaintext.clone())
        .merge(ai::router())
        .merge(mcp::router())
        .fallback(not_found);
    // The guard reads the body, so a larger limit goes outside it.
    let photos = protected(auth, photos::router().layer(plaintext))
        .layer(DefaultBodyLimit::max(photos::MAX_BYTES));
    let sealed =
        protected(auth, encrypted::router()).layer(DefaultBodyLimit::max(encrypted::MAX_BYTES));
    let provider = auth.map_or_else(OpenApiRouter::new, |auth| {
        auth.router().layer(from_fn(encrypted::disable_here))
    });

    OpenApiRouter::with_openapi(ApiDoc::openapi())
        .merge(health::router())
        .merge(protected(auth, usual))
        .merge(photos)
        .merge(sealed)
        .merge(provider)
}

/// `routes` behind the guard of `auth`, or open to `dev-user` without it. Unknown methods and
/// paths need a sign-in too.
fn protected(auth: Option<&RsAuth>, routes: OpenApiRouter<AppState>) -> OpenApiRouter<AppState> {
    let (routes, openapi) = routes.split_for_parts();
    let routes = routes.method_not_allowed_fallback(method_not_allowed);
    let mut routes = OpenApiRouter::with_openapi(openapi).merge(routes.into());
    let Some(auth) = auth else {
        return routes.layer(Extension(UserId("dev-user".to_owned())));
    };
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
