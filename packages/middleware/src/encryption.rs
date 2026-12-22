//! Which accounts are encrypted, and what the server may store for them.
use std::sync::Arc;

use axum::extract::{Request, State};
use axum::http::{Method, StatusCode};
use axum::middleware::Next;
use axum::response::{IntoResponse, Response};
use chisel_core::{DomainError, DomainResult};
use rsauth::VaultService;
use uuid::Uuid;

use crate::{HttpError, UserId};

/// The vaults of RSAuth, `None` while `AUTH_VAULT` is off or sign-in is bypassed.
#[derive(Clone, Default)]
pub struct Vaults(Option<Arc<VaultService>>);

impl Vaults {
    pub fn new(service: Option<Arc<VaultService>>) -> Self {
        Self(service)
    }

    pub fn service(&self) -> Option<&VaultService> {
        self.0.as_deref()
    }

    /// Refuses a record this account must not store: `kid` is the key it is sealed with, `None`
    /// for plaintext. The device reads its vault again and sends what the account requires.
    pub async fn admit(&self, user: &UserId, kid: Option<&str>) -> Result<(), HttpError> {
        let status = match (self.service(), Uuid::parse_str(&user.0)) {
            (Some(vaults), Ok(id)) => vaults
                .status(id.into())
                .await
                .map_err(|e| DomainError::internal("middleware.vault.status.failed", e))?,
            _ => None,
        };
        rsauth::admit(status.as_ref(), kid).map_err(|refusal| {
            HttpError::status(StatusCode::CONFLICT, &refusal.to_string(), refusal.code())
        })
    }

    /// Whether the account has a vault.
    pub async fn on(&self, user: &UserId) -> DomainResult<bool> {
        match self.admit(user, None).await {
            Ok(()) => Ok(false),
            Err(HttpError::Status { .. }) => Ok(true),
            Err(HttpError::Domain(error)) => Err(error),
        }
    }
}

/// Lets an encrypted account read through the plaintext routes, which it needs to seal what it
/// had before, and refuses every change. Runs behind the guard and [`crate::caller`].
pub async fn plaintext_only(
    State(vaults): State<Vaults>,
    request: Request,
    next: Next,
) -> Response {
    if matches!(*request.method(), Method::GET | Method::HEAD) {
        return next.run(request).await;
    }
    let Some(user) = request.extensions().get::<UserId>() else {
        let error =
            DomainError::internal("middleware.vault.caller-missing", "no caller".to_owned());
        return HttpError::Domain(error).into_response();
    };
    match vaults.admit(user, None).await {
        Ok(()) => next.run(request).await,
        Err(error) => error.into_response(),
    }
}
