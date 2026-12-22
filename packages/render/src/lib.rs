//! Pictures that need no AI: the plain view of a room and the cleaning of uploaded photos.
//!
//! The API uses this crate for ordinary accounts. `chisel-wasm` compiles it for the web app, which
//! does the same work on the device when the account is encrypted. It does no IO.

pub mod photo;
pub mod preview;
