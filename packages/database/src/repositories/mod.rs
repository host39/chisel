//! `sqlx` implementations of the repository traits (ports) defined in `chisel-core`.
//!
//! Add one module per aggregate, for example `widgets/sqlx_widget_repository.rs` exposing
//! `SqlxWidgetRepository`, and re-export it here. Map driver errors with
//! `DomainError::internal("database.<area>.<operation>.failed", error)`.
mod projects;
pub use crate::repositories::projects::SqlxProjects;
mod designs;
mod encrypted;
pub use crate::repositories::encrypted::{Account, SqlxEncrypted};
mod photos;
mod sample;
pub use crate::repositories::sample::SampleOption;
mod views;
pub use crate::repositories::views::RoomView;
