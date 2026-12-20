//! Translate the caller from the RSAuth guard into Chisel's handler extension.

use axum::extract::Request;
use axum::middleware::Next;
use axum::response::Response;
use rsauth::AuthUser;

/// The authenticated account UUID, or `dev-user` in local bypass mode.
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct UserId(pub String);

/// The outer guard verifies the bearer session and handles rejection responses.
/// Requiring the extractor also fails closed if this layer is mounted without a guard.
pub async fn caller(user: AuthUser, mut request: Request, next: Next) -> Response {
    request
        .extensions_mut()
        .insert(UserId(user.user_id.as_uuid().to_string()));
    next.run(request).await
}
