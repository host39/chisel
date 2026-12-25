//! Transport contracts: request and response DTOs shared by the API and the web app.
//!
//! - The API serializes these types and documents them in OpenAPI (`utoipa::ToSchema`).
//! - `cargo test -p chisel-contracts` exports TypeScript bindings to `ts/generated/`, which the
//!   Zod schemas in `ts/index.ts` must satisfy. Run `make contracts` after changing a type.
//!
//! JSON fields are camelCase on the wire. This crate must not depend on core, database, or
//! HTTP framework crates.

pub mod ai;
pub mod envelopes;
pub mod error;
pub mod health;

pub use crate::ai::{AiCapabilities, Recipient};
pub use crate::envelopes::{DetailsResponse, ListResponse};
pub use crate::error::ErrorResponse;
pub use crate::health::{HealthResponse, ReadyResponse, RootResponse};
pub mod project;
pub use crate::project::PhotoResponse;
pub use crate::project::{ProjectCreate, ProjectInput, ProjectResponse, ProjectUpdate};
pub mod design;
pub use crate::design::{CameraDto, LayoutDto, MarkResponse, OpeningDto, OptionResponse, RoomDto};
pub use crate::design::{ChangeDto, EditRequest};
pub use crate::design::{PlanCorrection, PlanDecision, PlanReviewDto};
pub use crate::project::{ProjectCoverResponse, RoomOutline, SavedCameraDto};
pub mod encrypted;
