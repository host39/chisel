//! Check the live RSAuth vault for each request. Never infer enrollment from a client flag.
use crate::{HttpError, UserId};
use axum::http::StatusCode;
use chisel_core::DomainError;
use rsauth::{VaultService, VaultStatus};
use std::sync::Arc;
use uuid::Uuid;

#[derive(Clone)]
pub struct Vaults(Arc<VaultService>);

impl Vaults {
    pub fn new(service: Arc<VaultService>) -> Self {
        Self(service)
    }

    pub fn service(&self) -> &VaultService {
        &self.0
    }

    async fn status(&self, user: &UserId) -> Result<Option<VaultStatus>, HttpError> {
        let id = Uuid::parse_str(&user.0)
            .map_err(|e| DomainError::internal("middleware.vault.caller.invalid", e))?;
        Ok(self
            .service()
            .status(id.into())
            .await
            .map_err(|e| DomainError::internal("middleware.vault.status.failed", e))?)
    }

    /// Check the submitted record key before each write.
    pub async fn admit(&self, user: &UserId, kid: Option<&str>) -> Result<(), HttpError> {
        let status = self.status(user).await?;
        rsauth::admit(status.as_ref(), kid).map_err(|refusal| {
            HttpError::status(StatusCode::CONFLICT, &refusal.to_string(), refusal.code())
        })
    }

    /// Reads can include earlier keys during rotation. Require an active vault even then.
    pub async fn require(&self, user: &UserId) -> Result<(), HttpError> {
        if self.status(user).await?.is_none() {
            return Err(HttpError::status(
                StatusCode::CONFLICT,
                "Set up encryption first.",
                "ENCRYPTION_NOT_SET_UP",
            ));
        }
        Ok(())
    }
}
