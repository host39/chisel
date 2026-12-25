//! Translate the caller from the RSAuth guard into Chisel's handler extension.

use axum::extract::Request;
use axum::middleware::Next;
use axum::response::Response;
use rsauth::AuthUser;

/// The authenticated account UUID.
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

/// The guard checked the complete request before the model call. Check again before releasing
/// its private result, since a session can end while the provider is working.
pub async fn current_session(
    axum::extract::State(auth): axum::extract::State<std::sync::Arc<rsauth::AuthService>>,
    user: AuthUser,
    request: Request,
    next: Next,
) -> Result<Response, crate::HttpError> {
    let unauthorized = || {
        crate::HttpError::status(
            axum::http::StatusCode::UNAUTHORIZED,
            "Sign in again.",
            "UNAUTHORIZED",
        )
    };
    let header = request
        .headers()
        .get(axum::http::header::AUTHORIZATION)
        .cloned()
        .ok_or_else(unauthorized)?;
    let token = header
        .to_str()
        .ok()
        .and_then(rsauth::bearer)
        .ok_or_else(unauthorized)?;
    let result = next.run(request).await;
    if result.status().is_success() {
        let current = auth.verify(token).await.map_err(|_| unauthorized())?;
        if current.require_sign_in().is_err() || current.user_id != user.user_id {
            return Err(unauthorized());
        }
    }
    Ok(result)
}
