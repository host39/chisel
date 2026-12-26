//! Pictures that need no AI: the plain view of a room and the cleaning of uploaded photos.
//!
//! The web app uses these rules through `chisel-wasm`. The API shares them for previews, samples,
//! and images sent to an AI service. This crate does no IO.

pub mod photo;
pub mod preview;
