//! WebAssembly bindings for design rules, room renders and photo cleaning on the device.
//! Values cross as JSON strings and pictures as bytes. Functions call `chisel-core` or
//! `chisel-render`.

use chisel_core::{
    CEILING_HEIGHT, DOOR_HEIGHT, Design, DomainError, DomainResult, Layout, ProjectDetails,
    WINDOW_SILL_HEIGHT,
};
use chisel_render::{photo, preview};
use serde::{Deserialize, Serialize, de::DeserializeOwned};
use uuid::Uuid;
use wasm_bindgen::prelude::*;

/// `{"message","code"}`, which `ts/index.ts` turns back into an error.
#[derive(Serialize)]
struct Failure<'a> {
    message: String,
    code: &'a str,
}

fn failed(error: &DomainError) -> JsError {
    let failure = Failure {
        message: error.to_string(),
        code: error.code(),
    };
    JsError::new(&serde_json::to_string(&failure).unwrap_or(failure.message))
}

fn read<T: DeserializeOwned>(json: &str) -> DomainResult<T> {
    serde_json::from_str(json).map_err(|_| DomainError::validation("Check the saved home."))
}

fn write<T: Serialize>(value: &T) -> DomainResult<String> {
    serde_json::to_string(value).map_err(|e| DomainError::internal("wasm.write.failed", e))
}

fn answer<T>(result: DomainResult<T>) -> Result<T, JsError> {
    result.map_err(|error| failed(&error))
}

/// `{name, context}` as they are stored.
#[wasm_bindgen]
pub fn details(name: &str, context: &str) -> Result<String, JsError> {
    answer(ProjectDetails::new(name, context).and_then(|details| {
        write(&serde_json::json!({"name": details.name(), "context": details.context()}))
    }))
}

/// Refuses a design the server would not store.
#[wasm_bindgen]
pub fn check(design: &str) -> Result<(), JsError> {
    answer(read::<Design>(design).and_then(|design| design.validate()))
}

#[wasm_bindgen(js_name = openNotes)]
pub fn open_notes(design: &str) -> Result<usize, JsError> {
    answer(read::<Design>(design).map(|design| design.open_notes()))
}

#[derive(Deserialize)]
struct Decision {
    layout: Option<Layout>,
    answers: Vec<String>,
}

#[derive(Serialize)]
struct Confirmed {
    design: Design,
    summary: &'static str,
}

fn accept(id: &str, parent: Option<&str>, design: &str, decision: &str) -> DomainResult<String> {
    let parse = |value: &str| {
        Uuid::parse_str(value).map_err(|_| DomainError::validation("Check the saved home."))
    };
    let Decision { layout, answers } = read(decision)?;
    let parent = parent.map(parse).transpose()?;
    let (design, summary) =
        read::<Design>(design)?.confirmed(parse(id)?, parent, layout, answers)?;
    write(&Confirmed { design, summary })
}

/// `{design, summary}` of an accepted plan reading. `decision` is `{layout, answers}`.
#[wasm_bindgen]
pub fn confirm(
    id: &str,
    parent: Option<String>,
    design: &str,
    decision: &str,
) -> Result<String, JsError> {
    answer(accept(id, parent.as_deref(), design, decision))
}

/// Default room and opening heights in millimetres.
#[wasm_bindgen(js_name = roomHeights)]
pub fn room_heights() -> Result<String, JsError> {
    answer(write(&serde_json::json!({
        "ceiling": CEILING_HEIGHT,
        "door": DOOR_HEIGHT,
        "sill": WINDOW_SILL_HEIGHT,
    })))
}

/// The plain picture of a room as PNG.
#[wasm_bindgen]
pub fn render(design: &str, room: usize, side: &str) -> Result<Vec<u8>, JsError> {
    answer(read(design).and_then(|design| preview::render(&design, room, side)))
}

#[derive(Serialize)]
struct Mark {
    change: usize,
    pin: [u16; 2],
    outline: Vec<[u16; 2]>,
}

/// Where each change shows in that picture.
#[wasm_bindgen]
pub fn marks(design: &str, room: usize, side: &str) -> Result<String, JsError> {
    answer(read(design).and_then(|design| {
        let marks = preview::marks(&design, room, side)?;
        write(&Vec::from_iter(marks.into_iter().map(|mark| Mark {
            change: mark.change,
            pin: mark.pin,
            outline: mark.outline,
        })))
    }))
}

/// Prepare an upright, opaque JPEG with no metadata before the device encrypts the upload.
#[wasm_bindgen(js_name = cleanPhoto)]
pub fn clean_photo(bytes: &[u8]) -> Result<Vec<u8>, JsError> {
    answer(photo::normalize(bytes))
}
