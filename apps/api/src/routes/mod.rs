//! Route modules. Each exposes `router()` with its OpenAPI-documented handlers; mount it here.

pub mod ai;
pub mod designs;
#[cfg(feature = "docs")]
pub mod docs;
pub mod edits;
pub mod health;
pub mod mcp;
pub mod photographic;
pub mod photos;
pub mod plan_review;
pub mod preview;
pub mod projects;
mod sample;

use axum::Extension;
use axum::middleware::from_fn;
use chisel_contracts::ErrorResponse;
use chisel_middleware::{UserId, caller, method_not_allowed, not_found};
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
pub(crate) fn router(auth: Option<&RsAuth>) -> OpenApiRouter<AppState> {
    // All application routes, including the fallback, go behind the same guard.
    let (routes, openapi) = ai::router()
        .merge(projects::router())
        .merge(sample::router())
        .merge(photos::router())
        .merge(photographic::router())
        .merge(plan_review::router())
        .merge(mcp::router())
        .merge(preview::router())
        .merge(designs::router())
        .merge(edits::router())
        .split_for_parts();
    let routes = routes
        .method_not_allowed_fallback(method_not_allowed)
        .fallback(not_found);
    let mut protected = OpenApiRouter::with_openapi(openapi).merge(routes.into());
    let application = match auth {
        Some(provider) => {
            document_guard(&mut protected);
            protected
                .layer(from_fn(caller))
                .layer(provider.guard())
                .merge(provider.router())
        }
        None => protected.layer(Extension(UserId("dev-user".to_owned()))),
    };

    OpenApiRouter::with_openapi(ApiDoc::openapi())
        .merge(health::router())
        .merge(application)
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
