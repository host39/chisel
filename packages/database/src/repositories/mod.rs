//! Account-scoped storage for encrypted records.
mod encrypted;
pub use crate::repositories::encrypted::{Account, SqlxEncrypted};
