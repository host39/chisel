//! Encrypted accounts. The device seals and opens everything, and these routes keep what it sends.
//!
//! A model cannot read sealed content, so for each AI request the device sends the opened photo
//! and design along. Those routes answer from the request alone and store nothing.
use axum::{
    Extension, Json,
    extract::{Request, State},
    http::{StatusCode, header},
    middleware::Next,
    response::{IntoResponse, Response},
};
use base64::{Engine, engine::general_purpose::STANDARD};
use chisel_contracts::{
    DetailsResponse, ErrorResponse, LayoutDto, ListResponse,
    encrypted::{
        ClearInput, CopyDto, CopyEntry, CopyInput, CorrectPlanInput, DesignDto, EditInput,
        EditResponse, EncryptedResponse, EndingInput, EnvelopeDto, HomeCopy, OptionCopy, PhotoCopy,
        PhotographInput, ReadPlanInput, RecordEntry, RecordInput, RecordResponse, RecordsRequest,
        SampleResponse, ViewCopy, ViewImage,
    },
};
use chisel_core::{
    Design, DomainError, DomainResult, Ending, HomePart, Kind, OptionPart, ProjectDetails, Purpose,
    SealedRecord, ViewPart,
};
use chisel_database::repositories::{Account, RoomView, SqlxEncrypted};
use chisel_middleware::{HttpError, JsonBody, PathParams, UserId};
use rsauth::{AuthUser, contracts::DisableVaultRequest};
use serde::{Serialize, de::DeserializeOwned};
use utoipa_axum::{router::OpenApiRouter, routes};
use uuid::Uuid;

use crate::{
    config::AppState,
    helpers::photographic::{Reference, View},
    routes::{designs, edits::Ask, photographic, photos::clean, plan_review::corrected, sample},
};

/// The body limit of [`router`], for its mount outside the guard: the largest photo as base64, a
/// saved view and the design around them.
pub(super) const MAX_BYTES: usize = 24 * 1024 * 1024;
const MAX_READ: usize = 50;

pub fn router() -> OpenApiRouter<AppState> {
    OpenApiRouter::new()
        .routes(routes!(state_of))
        .routes(routes!(read))
        .routes(routes!(put, remove))
        .routes(routes!(file))
        .routes(routes!(export, sealed))
        .routes(routes!(restore))
        .routes(routes!(ending, keep))
        .routes(routes!(disable, check_disable))
        .routes(routes!(clear))
        .routes(routes!(bundled))
        .routes(routes!(read_plan))
        .routes(routes!(correct_plan))
        .routes(routes!(edit))
        .routes(routes!(photograph))
}

fn conflict(message: &str, code: &str) -> HttpError {
    HttpError::status(StatusCode::CONFLICT, message, code)
}

fn changed() -> HttpError {
    conflict("Another device changed this first.", "RECORD_CHANGED")
}

fn uuid(value: &str) -> DomainResult<Uuid> {
    Uuid::parse_str(value).map_err(|_| DomainError::validation("Use a valid identifier."))
}

fn bytes(value: &str) -> DomainResult<Vec<u8>> {
    STANDARD
        .decode(value)
        .map_err(|_| DomainError::validation("Send pictures as base64."))
}

/// Between a contract and the domain type of the same JSON shape.
fn convert<T: Serialize, U: DeserializeOwned>(value: &T) -> DomainResult<U> {
    serde_json::to_value(value)
        .and_then(serde_json::from_value)
        .map_err(|_| DomainError::validation("Check the design."))
}

fn design(value: &DesignDto) -> DomainResult<Design> {
    let design: Design = convert(value)?;
    design.validate()?;
    Ok(design)
}

fn records(state: &AppState, user: &UserId) -> Result<SqlxEncrypted, HttpError> {
    let owner = Uuid::parse_str(&user.0).map_err(|_| {
        conflict(
            "Encryption needs an account. Sign in first.",
            "ENCRYPTION_OFF",
        )
    })?;
    Ok(SqlxEncrypted::new(state.db.clone(), owner))
}

/// Only an encrypted account may ask for work the server forgets.
async fn encrypted(state: &AppState, user: &UserId) -> Result<(), HttpError> {
    if state.vaults.on(user).await? {
        return Ok(());
    }
    Err(conflict(
        "Encryption is turned off for this account.",
        "ENCRYPTION_OFF",
    ))
}

#[utoipa::path(get, path = "/encrypted", tag = "encrypted", responses((status = 200, body = DetailsResponse<EncryptedResponse>), (status = 401, body = ErrorResponse)))]
async fn state_of(
    State(state): State<AppState>,
    Extension(user): Extension<UserId>,
) -> Result<Json<DetailsResponse<EncryptedResponse>>, HttpError> {
    let account = records(&state, &user)?;
    // The ending first: a home that appears after it is not taken for one to seal.
    let ending = account.ending().await?.map(|ending| match ending {
        Ending::Copying => "copying".to_owned(),
        Ending::Copied => "copied".to_owned(),
    });
    let homes = account.homes().await?;
    let records = account.heads().await?;
    Ok(Json(DetailsResponse {
        data: EncryptedResponse {
            records: records
                .into_iter()
                .map(|row| RecordEntry {
                    id: row.id.to_string(),
                    home: row.home.to_string(),
                    kind: row.kind.label().to_owned(),
                    version: row.version,
                    kid: row.kid,
                })
                .collect(),
            homes: homes.iter().map(Uuid::to_string).collect(),
            ending,
        },
    }))
}

#[utoipa::path(post, path = "/encrypted/read", tag = "encrypted", request_body = RecordsRequest, responses((status = 200, body = ListResponse<RecordResponse>), (status = 400, body = ErrorResponse)))]
async fn read(
    State(state): State<AppState>,
    Extension(user): Extension<UserId>,
    JsonBody(input): JsonBody<RecordsRequest>,
) -> Result<Json<ListResponse<RecordResponse>>, HttpError> {
    if input.ids.len() > MAX_READ {
        return Err(DomainError::validation("Read up to 50 records at once.").into());
    }
    let ids = input
        .ids
        .iter()
        .map(|id| uuid(id))
        .collect::<DomainResult<Vec<_>>>()?;
    let rows = records(&state, &user)?.read(&ids).await?;
    Ok(Json(ListResponse {
        total: rows.len() as u64,
        items: rows
            .into_iter()
            .map(|row| RecordResponse {
                id: row.id.to_string(),
                version: row.version,
                envelope: EnvelopeDto {
                    kid: row.kid,
                    sealed: row.sealed,
                },
            })
            .collect(),
    }))
}

#[utoipa::path(put, path = "/encrypted/records/{id}", tag = "encrypted", params(("id" = String, Path)), request_body = RecordInput, responses((status = 204), (status = 400, body = ErrorResponse), (status = 409, body = ErrorResponse)))]
async fn put(
    State(state): State<AppState>,
    Extension(user): Extension<UserId>,
    PathParams(id): PathParams<String>,
    JsonBody(input): JsonBody<RecordInput>,
) -> Result<StatusCode, HttpError> {
    let record = SealedRecord::new(
        uuid(&id)?,
        uuid(&input.home)?,
        Kind::parse(&input.kind)?,
        input.envelope.kid,
        input.envelope.sealed,
        input.file.as_deref().map(bytes).transpose()?,
    )?;
    let mut account = records(&state, &user)?.lock().await?;
    state.vaults.admit(&user, Some(record.kid())).await?;
    if account.ending().await?.is_some() {
        return Err(frozen());
    }
    let saved = if let Some(previous) = input.replaces {
        let previous_id = uuid(&previous.id)?;
        if record.kind() != Kind::Photo
            || input.version != 0
            || previous_id == record.id()
            || previous.version < 1
        {
            return Err(
                DomainError::validation("Replace an existing photo with a new one.").into(),
            );
        }
        account
            .replace_photo(&record, previous_id, previous.version)
            .await?
    } else {
        account.put(&record, input.version).await?
    };
    if !saved {
        return Err(changed());
    }
    account.commit().await?;
    Ok(StatusCode::NO_CONTENT)
}

fn frozen() -> HttpError {
    conflict(
        "Encryption is being turned off. Finish that first.",
        "ENCRYPTION_ENDING",
    )
}

#[utoipa::path(delete, path = "/encrypted/records/{id}", tag = "encrypted", params(("id" = String, Path)), responses((status = 204), (status = 409, body = ErrorResponse)))]
async fn remove(
    State(state): State<AppState>,
    Extension(user): Extension<UserId>,
    PathParams(id): PathParams<String>,
) -> Result<StatusCode, HttpError> {
    let id = uuid(&id)?;
    let mut account = records(&state, &user)?.lock().await?;
    encrypted(&state, &user).await?;
    if account.ending().await?.is_some() {
        return Err(frozen());
    }
    account.delete(id).await?;
    account.commit().await?;
    Ok(StatusCode::NO_CONTENT)
}

#[utoipa::path(get, path = "/encrypted/records/{id}/file", tag = "encrypted", params(("id" = String, Path)), responses((status = 200, body = Vec<u8>, content_type = "application/octet-stream"), (status = 404, body = ErrorResponse)))]
async fn file(
    State(state): State<AppState>,
    Extension(user): Extension<UserId>,
    PathParams(id): PathParams<String>,
) -> Result<impl IntoResponse, HttpError> {
    let content = records(&state, &user)?
        .file(uuid(&id)?)
        .await?
        .ok_or_else(|| DomainError::not_found("Picture", id))?;
    Ok((
        [
            (header::CONTENT_TYPE, "application/octet-stream"),
            (header::CACHE_CONTROL, "private, no-store"),
        ],
        content,
    ))
}

fn entry(id: Uuid, part: HomePart) -> DomainResult<CopyEntry> {
    let copy = match part {
        HomePart::Home {
            details,
            archived,
            updated,
        } => CopyDto::Home(HomeCopy {
            name: details.name().to_owned(),
            context: details.context().to_owned(),
            archived,
            updated,
        }),
        HomePart::Option(option) => CopyDto::Option(OptionCopy {
            parent: option.parent.map(|id| id.to_string()),
            design: convert(&option.design)?,
            author: option.author,
            summary: option.summary,
            request: option.request,
            created: option.created,
            pending: option.pending,
            kept: option.kept,
        }),
        HomePart::Photo { purpose, created } => CopyDto::Photo(PhotoCopy {
            purpose: purpose.label().to_owned(),
            created,
        }),
        HomePart::View(view) => CopyDto::View(ViewCopy {
            option: view.option.to_string(),
            room: view.room,
            side: view.side,
            provider: view.provider,
            requested_model: view.requested_model,
            served_model: view.served_model,
            created: view.created,
        }),
    };
    Ok(CopyEntry {
        id: id.to_string(),
        copy,
    })
}

fn part(copy: CopyDto) -> DomainResult<HomePart> {
    Ok(match copy {
        CopyDto::Home(home) => HomePart::Home {
            details: ProjectDetails::new(&home.name, &home.context)?,
            archived: home.archived,
            updated: home.updated,
        },
        CopyDto::Option(option) => HomePart::Option(Box::new(OptionPart {
            parent: option.parent.as_deref().map(uuid).transpose()?,
            design: convert(&option.design)?,
            author: option.author,
            summary: option.summary,
            request: option.request,
            created: option.created,
            pending: option.pending,
            kept: option.kept,
        })),
        CopyDto::Photo(photo) => HomePart::Photo {
            purpose: Purpose::parse(&photo.purpose)?,
            created: photo.created,
        },
        CopyDto::View(view) => HomePart::View(ViewPart {
            option: uuid(&view.option)?,
            room: view.room,
            side: view.side,
            provider: view.provider,
            requested_model: view.requested_model,
            served_model: view.served_model,
            created: view.created,
        }),
    })
}

/// A home that is still in plaintext, for the device to seal. Its pictures come from the routes
/// of an ordinary home.
#[utoipa::path(get, path = "/encrypted/plain/{home}", tag = "encrypted", params(("home" = String, Path)), responses((status = 200, body = ListResponse<CopyEntry>), (status = 404, body = ErrorResponse)))]
async fn export(
    State(state): State<AppState>,
    Extension(user): Extension<UserId>,
    PathParams(home): PathParams<String>,
) -> Result<Json<ListResponse<CopyEntry>>, HttpError> {
    let parts = records(&state, &user)?.export(uuid(&home)?).await?;
    let items = parts
        .into_iter()
        .map(|(id, part)| entry(id, part))
        .collect::<DomainResult<Vec<_>>>()?;
    Ok(Json(ListResponse {
        total: items.len() as u64,
        items,
    }))
}

/// Deletes the plaintext of a home that is sealed completely.
#[utoipa::path(delete, path = "/encrypted/plain/{home}", tag = "encrypted", params(("home" = String, Path)), responses((status = 204), (status = 409, body = ErrorResponse)))]
async fn sealed(
    State(state): State<AppState>,
    Extension(user): Extension<UserId>,
    PathParams(home): PathParams<String>,
) -> Result<StatusCode, HttpError> {
    let home = uuid(&home)?;
    let mut account = records(&state, &user)?.lock().await?;
    encrypted(&state, &user).await?;
    if account.ending().await?.is_some() {
        return Err(frozen());
    }
    if !account.sealed(home).await? {
        return Err(conflict(
            "Part of this home is not encrypted yet.",
            "ENCRYPTION_INCOMPLETE",
        ));
    }
    account.commit().await?;
    Ok(StatusCode::NO_CONTENT)
}

/// Writes one part of a home back while encryption is being turned off.
#[utoipa::path(put, path = "/encrypted/plain/{home}/{id}", tag = "encrypted", params(("home" = String, Path), ("id" = String, Path)), request_body = CopyInput, responses((status = 204), (status = 400, body = ErrorResponse), (status = 409, body = ErrorResponse)))]
async fn restore(
    State(state): State<AppState>,
    Extension(user): Extension<UserId>,
    PathParams((home, id)): PathParams<(String, String)>,
    JsonBody(input): JsonBody<CopyInput>,
) -> Result<StatusCode, HttpError> {
    let (home, id) = (uuid(&home)?, uuid(&id)?);
    let file = input.file.as_deref().map(bytes).transpose()?;
    let part = part(input.copy)?;
    part.validate(file.as_deref())?;
    let mut account = records(&state, &user)?.lock().await?;
    encrypted(&state, &user).await?;
    if account.ending().await?.is_none() {
        return Err(conflict(
            "Encryption is not being turned off.",
            "ENCRYPTION_REQUIRED",
        ));
    }
    if !account.restore(home, id, part, file).await? {
        return Err(DomainError::validation("Check the home that is written back.").into());
    }
    account.commit().await?;
    Ok(StatusCode::NO_CONTENT)
}

/// Starts turning encryption off, and with `copied` ends the writing back.
#[utoipa::path(put, path = "/encrypted/ending", tag = "encrypted", request_body = EndingInput, responses((status = 204), (status = 409, body = ErrorResponse)))]
async fn ending(
    State(state): State<AppState>,
    Extension(user): Extension<UserId>,
    JsonBody(input): JsonBody<EndingInput>,
) -> Result<StatusCode, HttpError> {
    let mut account = records(&state, &user)?.lock().await?;
    encrypted(&state, &user).await?;
    let done = if input.copied {
        account.finish_copies().await?
    } else {
        account.begin_ending().await?
    };
    if !done {
        return Err(conflict(
            "Some homes are not converted yet. Continue that first.",
            "ENCRYPTION_INCOMPLETE",
        ));
    }
    account.commit().await?;
    Ok(StatusCode::NO_CONTENT)
}

/// Keeps encryption on and deletes the plaintext copies made so far.
#[utoipa::path(delete, path = "/encrypted/ending", tag = "encrypted", responses((status = 204), (status = 409, body = ErrorResponse)))]
async fn keep(
    State(state): State<AppState>,
    Extension(user): Extension<UserId>,
) -> Result<StatusCode, HttpError> {
    let mut account = records(&state, &user)?.lock().await?;
    encrypted(&state, &user).await?;
    account.cancel_ending().await?;
    account.commit().await?;
    Ok(StatusCode::NO_CONTENT)
}

/// Refuses until every home is back in plaintext.
async fn written_back(
    state: &AppState,
    user: &UserId,
    account: &mut Account,
) -> Result<(), HttpError> {
    encrypted(state, user).await?;
    if account.ending().await? != Some(Ending::Copied) {
        return Err(conflict(
            "Some homes are not converted yet. Continue that first.",
            "ENCRYPTION_INCOMPLETE",
        ));
    }
    Ok(())
}

/// Whether [`disable`] would be accepted. The device asks before it signs the end of its key,
/// which it cannot take back.
#[utoipa::path(get, path = "/encrypted/disable", tag = "encrypted", responses((status = 204), (status = 403, body = ErrorResponse), (status = 409, body = ErrorResponse)))]
async fn check_disable(
    State(state): State<AppState>,
    Extension(user): Extension<UserId>,
    caller: AuthUser,
) -> Result<Response, HttpError> {
    let mut account = records(&state, &user)?.lock().await?;
    written_back(&state, &user, &mut account).await?;
    if let Some(vaults) = state.vaults.service()
        && let Err(error) = vaults.check_disable(&caller).await
    {
        return Ok(rsauth::HttpError::from(error).into_response());
    }
    Ok(StatusCode::NO_CONTENT.into_response())
}

/// Deletes the vault once every home is back in plaintext, and the sealed records after it.
#[utoipa::path(post, path = "/encrypted/disable", tag = "encrypted", request_body = DisableVaultRequest, responses((status = 204), (status = 403, body = ErrorResponse), (status = 409, body = ErrorResponse)))]
async fn disable(
    State(state): State<AppState>,
    Extension(user): Extension<UserId>,
    caller: AuthUser,
    JsonBody(input): JsonBody<DisableVaultRequest>,
) -> Result<Response, HttpError> {
    let mut account = records(&state, &user)?.lock().await?;
    written_back(&state, &user, &mut account).await?;
    if let Some(vaults) = state.vaults.service()
        && let Err(error) = vaults
            .disable(&caller, input.epoch, &input.proof, &input.retired_seal)
            .await
    {
        return Ok(rsauth::HttpError::from(error).into_response());
    }
    account.clear().await?;
    account.commit().await?;
    Ok(StatusCode::NO_CONTENT.into_response())
}

/// RSAuth's own route deletes the vault without looking at the homes, which would leave them
/// sealed for good. Chisel takes [`disable`] instead.
pub(super) async fn disable_here(request: Request, next: Next) -> Response {
    if request.uri().path().trim_end_matches('/') == "/auth/vault/disable" {
        return conflict(
            "Turn encryption off in Settings, so every home is written back first.",
            "ENCRYPTION_INCOMPLETE",
        )
        .into_response();
    }
    next.run(request).await
}

/// Deletes sealed records left behind after the vault went.
#[utoipa::path(post, path = "/encrypted/clear", tag = "encrypted", request_body = ClearInput, responses((status = 204), (status = 409, body = ErrorResponse)))]
async fn clear(
    State(state): State<AppState>,
    Extension(user): Extension<UserId>,
    JsonBody(input): JsonBody<ClearInput>,
) -> Result<StatusCode, HttpError> {
    let mut account = records(&state, &user)?.lock().await?;
    state.vaults.admit(&user, None).await?;
    if !input.forget && account.ending().await? != Some(Ending::Copied) {
        return Err(conflict(
            "Some encrypted homes were never written back.",
            "ENCRYPTION_INCOMPLETE",
        ));
    }
    account.clear().await?;
    account.commit().await?;
    Ok(StatusCode::NO_CONTENT)
}

/// The bundled example home, for the device to seal.
#[utoipa::path(get, path = "/encrypted/sample", tag = "encrypted", responses((status = 200, body = DetailsResponse<SampleResponse>), (status = 401, body = ErrorResponse)))]
async fn bundled() -> Result<Json<DetailsResponse<SampleResponse>>, HttpError> {
    let data = sample::content(convert, |image| STANDARD.encode(image)).await?;
    Ok(Json(DetailsResponse { data }))
}

#[utoipa::path(post, path = "/encrypted/ai/read-plan", tag = "encrypted", request_body = ReadPlanInput, responses((status = 200, body = DetailsResponse<LayoutDto>), (status = 409, body = ErrorResponse), (status = 422, body = ErrorResponse)))]
async fn read_plan(
    State(state): State<AppState>,
    Extension(user): Extension<UserId>,
    JsonBody(input): JsonBody<ReadPlanInput>,
) -> Result<Json<DetailsResponse<LayoutDto>>, HttpError> {
    encrypted(&state, &user).await?;
    let photo = clean(bytes(&input.photo)?).await?;
    let data = designs::read_layout(&state.config.ai, &photo).await?;
    Ok(Json(DetailsResponse { data }))
}

#[utoipa::path(post, path = "/encrypted/ai/correct-plan", tag = "encrypted", request_body = CorrectPlanInput, responses((status = 200, body = DetailsResponse<LayoutDto>), (status = 409, body = ErrorResponse), (status = 422, body = ErrorResponse)))]
async fn correct_plan(
    State(state): State<AppState>,
    Extension(user): Extension<UserId>,
    JsonBody(input): JsonBody<CorrectPlanInput>,
) -> Result<Json<DetailsResponse<LayoutDto>>, HttpError> {
    encrypted(&state, &user).await?;
    let plan = designs::model(input.layout, "vector");
    plan.layout.validate()?;
    if input.answers.is_empty() {
        return Err(DomainError::validation("Answer a question or describe a correction.").into());
    }
    let review = plan.evidence(Uuid::nil(), None, input.answers)?;
    let photo = match input.photo {
        Some(photo) => Some(clean(bytes(&photo)?).await?),
        None => None,
    };
    let data = corrected(
        &state.config.ai,
        &input.role,
        &plan.layout,
        &review.answers,
        photo,
    )
    .await?;
    Ok(Json(DetailsResponse { data }))
}

#[utoipa::path(post, path = "/encrypted/ai/edit", tag = "encrypted", request_body = EditInput, responses((status = 200, body = DetailsResponse<EditResponse>), (status = 409, body = ErrorResponse), (status = 422, body = ErrorResponse)))]
async fn edit(
    State(state): State<AppState>,
    Extension(user): Extension<UserId>,
    JsonBody(input): JsonBody<EditInput>,
) -> Result<Json<DetailsResponse<EditResponse>>, HttpError> {
    encrypted(&state, &user).await?;
    // The length limits of project notes.
    let details = ProjectDetails::new("Home", &input.context)?;
    let design = design(&input.design)?;
    let reference = match input.reference {
        Some(reference) => {
            let id = uuid(&reference.id)?.to_string();
            Some((id, clean(bytes(&reference.photo)?).await?))
        }
        None => None,
    };
    let (summary, next) = Ask {
        context: details.context(),
        design: &design,
        room: input.room,
        instruction: &input.instruction,
        reference,
    }
    .suggest(&state.config.ai)
    .await?;
    Ok(Json(DetailsResponse {
        data: EditResponse {
            summary,
            design: convert(&next)?,
        },
    }))
}

#[utoipa::path(post, path = "/encrypted/ai/photograph", tag = "encrypted", request_body = PhotographInput, responses((status = 200, body = DetailsResponse<ViewImage>), (status = 409, body = ErrorResponse), (status = 422, body = ErrorResponse), (status = 429, body = ErrorResponse)))]
async fn photograph(
    State(state): State<AppState>,
    Extension(user): Extension<UserId>,
    JsonBody(input): JsonBody<PhotographInput>,
) -> Result<Json<DetailsResponse<ViewImage>>, HttpError> {
    encrypted(&state, &user).await?;
    let next = design(&input.design)?;
    let room = photographic::validate(next.layout.rooms.len(), input.room, &input.side)?;
    next.require_reviewed()?;
    let previous = match input.previous {
        Some(previous) => Some((
            design(&previous.design)?,
            RoomView {
                provider: String::new(),
                requested_model: String::new(),
                served_model: None,
                content: bytes(&previous.image)?,
            },
        )),
        None => None,
    };
    // Only the last change can bring a reference, as for an ordinary home.
    let change = next.changes.last().filter(|c| c.room == input.room);
    let reference = match (change.and_then(|c| c.reference.as_ref()), input.reference) {
        (Some(_), Some(photo)) => Some(Reference {
            jpeg: clean(bytes(&photo)?).await?,
            crop: change
                .and_then(|c| c.crop)
                .ok_or_else(|| DomainError::validation("A valid object crop is required."))?,
        }),
        (None, None) => None,
        _ => {
            return Err(
                DomainError::validation("Send the reference photo of the last change.").into(),
            );
        }
    };
    let view = View {
        design: next,
        room: input.room,
        side: input.side.clone(),
        previous,
        reference,
    };
    let made = photographic::generate(&state.config.ai, view).await?;
    Ok(Json(DetailsResponse {
        data: ViewImage {
            room,
            side: input.side,
            image: STANDARD.encode(&made.content),
            provider: made.provider,
            requested_model: made.requested_model,
            served_model: made.served_model,
        },
    }))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Cursor;

    use axum::{Router, routing::post};
    use chisel_contracts::Recipient;
    use chisel_core::{BoxError, DesignRepository, PhotoRepository, ProjectService};
    use chisel_database::{DbConfig, DbPool, Env, create_pool, repositories::SqlxProjects};
    use image::{ImageFormat, RgbImage};
    use rsauth::vault::{Header, Keys, OsRandom, RecoveryKey, new_id};
    use serde_json::{Value, json};
    use tokio::net::TcpListener;

    use crate::{
        config::ai::{Connection, Protocol},
        helpers::testing::{
            TestResponse, call, config, protected_app, sign_out_during, stored_account,
        },
    };

    const LABEL: &str = "chisel/record/v1";

    /// One account and the only key to it.
    struct Device {
        app: Router,
        token: String,
        keys: Keys,
        header: Header,
    }

    impl Device {
        async fn send(&self, method: &str, path: &str, body: Value) -> TestResponse {
            call(&self.app, &self.token, method, path, body).await
        }

        async fn expect(&self, method: &str, path: &str, body: Value, status: StatusCode) -> Value {
            let reply = self.send(method, path, body).await;
            assert_eq!(reply.status, status, "{method} {path} {}", reply.body);
            reply.body
        }

        fn record(&self, home: &str, kind: &str, id: &str, version: i32, value: &Value) -> Value {
            let envelope = self
                .keys
                .seal_value(&mut OsRandom, LABEL, kind, id, value)
                .unwrap();
            let file = matches!(kind, "photo" | "view").then(|| STANDARD.encode([1, 2, 3]));
            json!({"home":home,"kind":kind,"version":version,"envelope":envelope,"file":file})
        }

        /// Seals every part of a plaintext home, as the web app does.
        async fn seal(&self, home: &str) {
            let path = format!("/encrypted/plain/{home}");
            let parts = self.expect("GET", &path, Value::Null, StatusCode::OK).await;
            for part in parts["items"].as_array().unwrap() {
                let id = part["id"].as_str().unwrap();
                let kind = part["copy"]["kind"].as_str().unwrap();
                let body = self.record(home, kind, id, 0, &part["copy"]["value"]);
                let path = format!("/encrypted/records/{id}");
                self.expect("PUT", &path, body, StatusCode::NO_CONTENT)
                    .await;
            }
        }
    }

    async fn encrypt(app: Router, token: String) -> Device {
        let keys = Keys::generate(&mut OsRandom);
        let recovery = RecoveryKey::generate(&mut OsRandom);
        let slot = keys
            .recovery(&mut OsRandom, &new_id(&mut OsRandom), "Paper", &recovery)
            .unwrap();
        let vault = keys.create(vec![slot], 1).unwrap();
        let reply = call(&app, &token, "POST", "/auth/vault", json!(vault)).await;
        assert_eq!(reply.status, StatusCode::CREATED, "{}", reply.body);
        Device {
            app,
            token,
            keys,
            header: vault.header(),
        }
    }

    fn photo() -> Vec<u8> {
        let mut bytes = Cursor::new(vec![]);
        RgbImage::from_pixel(40, 30, image::Rgb([90, 140, 60]))
            .write_to(&mut bytes, ImageFormat::Jpeg)
            .unwrap();
        bytes.into_inner()
    }

    fn plan() -> Design {
        serde_json::from_value(json!({"source":"vector","layout":{"estimated":false,"questions":[],
            "rooms":[{"name":"Secret study","x":0,"y":0,"width":4000,"depth":3400,"confidence":95,"openings":[]}]}}))
        .unwrap()
    }

    /// Every table of the app as text, the way a dump would show it.
    async fn dump(pool: &DbPool) -> Result<String, BoxError> {
        let text = sqlx::query_scalar::<_, String>(
            "SELECT concat(
                (SELECT string_agg(t::text,' ') FROM projects t),
                (SELECT string_agg(t::text,' ') FROM design_options t),
                (SELECT string_agg(t::text,' ') FROM photos t),
                (SELECT string_agg(t::text,' ') FROM room_views t),
                (SELECT string_agg(t::text,' ') FROM encrypted_records t),
                (SELECT string_agg(t::text,' ') FROM encryption_endings t))",
        );
        Ok(text.fetch_one(pool).await?)
    }

    #[tokio::test]
    async fn needs_an_encrypted_account() {
        let signed_out = protected_app(config()).await;
        for (method, path) in [
            ("GET", "/encrypted"),
            ("PUT", "/encrypted/ending"),
            ("POST", "/encrypted/ai/edit"),
            (
                "DELETE",
                "/encrypted/plain/00000000-0000-4000-8000-000000000001",
            ),
        ] {
            let reply = call(&signed_out, "", method, path, Value::Null).await;
            assert_eq!(reply.status, StatusCode::UNAUTHORIZED, "{path}");
        }
        let local = crate::helpers::testing::app();
        let reply = call(
            &local,
            "",
            "POST",
            "/encrypted/ai/read-plan",
            json!({"photo":""}),
        )
        .await;
        assert_eq!(reply.status, StatusCode::CONFLICT);
        assert_eq!(reply.body["code"], "ENCRYPTION_OFF");
    }

    #[tokio::test]
    #[ignore = "requires isolated migrated Postgres"]
    async fn an_account_turns_encryption_on_and_off_without_losing_anything() -> Result<(), BoxError>
    {
        let mut conf = config();
        conf.db = DbConfig::parse(&Env::load())?;
        let pool = create_pool(&conf.db);
        let (app, token, user) = stored_account(conf).await?;
        let projects = ProjectService(SqlxProjects::for_caller(pool.clone(), &user)?);
        let home = projects.create(None, "Secret home", "Secret notes").await?;
        let id = home.id().to_string();
        let first = projects
            .0
            .save_design(home.id(), None, "Secret plan", &plan())
            .await?;
        projects
            .0
            .propose(home.id(), first.id, "Draft", &plan(), Some("Secret wish"))
            .await?;
        projects.0.keep(home.id(), &first.id.to_string()).await?;
        let picture = projects.attach(&id, Purpose::Plan, photo()).await?;
        let view = RoomView {
            provider: "mock".into(),
            requested_model: "image".into(),
            served_model: None,
            content: vec![7; 40],
        };
        projects
            .0
            .save_room_view(first.id, 0, "north", view)
            .await?;
        let before = format!("/encrypted/plain/{id}");

        // An ordinary account stores plaintext and nothing sealed.
        let sealed_early = json!({"home":id,"kind":"home","version":0,"envelope":{"kid":"x","sealed":"AAAA"},"file":null});
        let early = call(
            &app,
            &token,
            "PUT",
            &format!("/encrypted/records/{id}"),
            sealed_early,
        )
        .await;
        assert_eq!(early.body["code"], "ENCRYPTION_OFF");
        let original = call(&app, &token, "GET", &before, Value::Null).await.body;
        assert_eq!(original["total"], 5);

        let device = encrypt(app.clone(), token.clone()).await;
        // From here on plaintext is refused, while it can still be read for sealing.
        for (method, path, body) in [
            (
                "POST",
                "/projects".to_owned(),
                json!({"name":"New","context":""}),
            ),
            (
                "PUT",
                format!("/projects/{id}"),
                json!({"name":"New","context":""}),
            ),
            ("DELETE", format!("/projects/{id}"), Value::Null),
            ("POST", "/projects/sample".to_owned(), Value::Null),
            (
                "POST",
                format!("/projects/{id}/read-plan/{}", picture.id),
                Value::Null,
            ),
            (
                "PUT",
                format!("{before}/{id}"),
                json!({"copy":original["items"][0]["copy"],"file":null}),
            ),
        ] {
            let refused = device
                .expect(method, &path, body, StatusCode::CONFLICT)
                .await;
            assert_eq!(refused["code"], "ENCRYPTION_REQUIRED", "{path}");
        }
        let tool = json!({"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"list_homes","arguments":{}}});
        let tool = device.expect("POST", "/mcp", tool, StatusCode::OK).await;
        assert_eq!(tool["result"]["isError"], true);

        // The plaintext stays until every part is sealed.
        let foreign = Keys::generate(&mut OsRandom);
        let mut wrong = device.record(&id, "home", &id, 0, &json!({}));
        wrong["envelope"]["kid"] = json!(foreign.kid().to_string());
        let path = format!("/encrypted/records/{id}");
        let refused = device
            .expect("PUT", &path, wrong, StatusCode::CONFLICT)
            .await;
        assert_eq!(refused["code"], "ENCRYPTION_KEY_REPLACED");
        let record = device.record(&id, "home", &id, 0, &json!({}));
        device
            .expect("PUT", &path, record.clone(), StatusCode::NO_CONTENT)
            .await;
        let incomplete = device
            .expect("DELETE", &before, Value::Null, StatusCode::CONFLICT)
            .await;
        assert_eq!(incomplete["code"], "ENCRYPTION_INCOMPLETE");
        let early = device
            .expect(
                "PUT",
                "/encrypted/ending",
                json!({"copied":false}),
                StatusCode::CONFLICT,
            )
            .await;
        assert_eq!(early["code"], "ENCRYPTION_INCOMPLETE");
        // A record moved on by another device is not overwritten, and only then replaced.
        let stale = device
            .expect("PUT", &path, record, StatusCode::CONFLICT)
            .await;
        assert_eq!(stale["code"], "RECORD_CHANGED");
        device
            .expect("DELETE", &path, Value::Null, StatusCode::NO_CONTENT)
            .await;
        device.seal(&id).await;
        device
            .expect("DELETE", &before, Value::Null, StatusCode::NO_CONTENT)
            .await;

        let text = dump(&pool).await?;
        assert!(text.contains(&id));
        for private in [
            "Secret home",
            "Secret notes",
            "Secret plan",
            "Secret study",
            "Secret wish",
        ] {
            assert!(!text.contains(private), "{private}");
        }

        // Another account sees none of it.
        let mut conf = config();
        conf.db = DbConfig::parse(&Env::load())?;
        let (other_app, other_token, _) = stored_account(conf).await?;
        let other = encrypt(other_app, other_token).await;
        let theirs = other
            .expect("GET", "/encrypted", Value::Null, StatusCode::OK)
            .await;
        assert_eq!(theirs["data"]["records"], json!([]));
        let read = other
            .expect(
                "POST",
                "/encrypted/read",
                json!({"ids":[id]}),
                StatusCode::OK,
            )
            .await;
        assert_eq!(read["total"], 0);
        let file = format!("/encrypted/records/{}/file", picture.id);
        other
            .expect("GET", &file, Value::Null, StatusCode::NOT_FOUND)
            .await;
        // Nor can it add to this home.
        let record = other.record(
            &id,
            "option",
            "00000000-0000-4000-8000-000000000009",
            0,
            &json!({}),
        );
        other
            .expect(
                "PUT",
                "/encrypted/records/00000000-0000-4000-8000-000000000009",
                record,
                StatusCode::CONFLICT,
            )
            .await;

        // Turning off: the device is told to wait before it signs, and neither route deletes the
        // vault before every home is back.
        let early = device
            .expect(
                "GET",
                "/encrypted/disable",
                Value::Null,
                StatusCode::CONFLICT,
            )
            .await;
        assert_eq!(early["code"], "ENCRYPTION_INCOMPLETE");
        let off = json!(device.keys.disable(&device.header, None)?);
        for path in ["/auth/vault/disable", "/encrypted/disable"] {
            let refused = device
                .expect("POST", path, off.clone(), StatusCode::CONFLICT)
                .await;
            assert_eq!(refused["code"], "ENCRYPTION_INCOMPLETE", "{path}");
        }
        let start = json!({"copied":false});
        device
            .expect(
                "PUT",
                "/encrypted/ending",
                start.clone(),
                StatusCode::NO_CONTENT,
            )
            .await;
        // Sealed records no longer change, and a second attempt continues.
        let refused = device
            .expect("DELETE", &path, Value::Null, StatusCode::CONFLICT)
            .await;
        assert_eq!(refused["code"], "ENCRYPTION_ENDING");
        let write_back = async |device: &Device, count: usize| {
            for part in original["items"].as_array().unwrap().iter().take(count) {
                let kind = part["copy"]["kind"].as_str().unwrap();
                let picture = match kind {
                    "photo" => Some(STANDARD.encode(photo())),
                    "view" => Some(STANDARD.encode([7; 40])),
                    _ => None,
                };
                let path = format!("{before}/{}", part["id"].as_str().unwrap());
                let body = json!({"copy":part["copy"],"file":picture});
                device
                    .expect("PUT", &path, body, StatusCode::NO_CONTENT)
                    .await;
            }
        };
        write_back(&device, 3).await;
        device
            .expect(
                "PUT",
                "/encrypted/ending",
                json!({"copied":true}),
                StatusCode::CONFLICT,
            )
            .await;
        // Changing one's mind deletes the copies.
        device
            .expect(
                "DELETE",
                "/encrypted/ending",
                Value::Null,
                StatusCode::NO_CONTENT,
            )
            .await;
        let state = device
            .expect("GET", "/encrypted", Value::Null, StatusCode::OK)
            .await;
        assert_eq!(state["data"]["homes"], json!([]));
        assert_eq!(state["data"]["ending"], Value::Null);
        assert_eq!(state["data"]["records"].as_array().unwrap().len(), 5);

        device
            .expect(
                "PUT",
                "/encrypted/ending",
                start.clone(),
                StatusCode::NO_CONTENT,
            )
            .await;
        write_back(&device, 2).await;
        device
            .expect("PUT", "/encrypted/ending", start, StatusCode::NO_CONTENT)
            .await;
        write_back(&device, 5).await;
        device
            .expect(
                "PUT",
                "/encrypted/ending",
                json!({"copied":true}),
                StatusCode::NO_CONTENT,
            )
            .await;
        device
            .expect(
                "GET",
                "/encrypted/disable",
                Value::Null,
                StatusCode::NO_CONTENT,
            )
            .await;
        device
            .expect("POST", "/encrypted/disable", off, StatusCode::NO_CONTENT)
            .await;
        let after = device
            .expect("GET", &before, Value::Null, StatusCode::OK)
            .await;
        assert_eq!(after, original);
        assert_eq!(
            projects.0.content(home.id(), picture.id).await?,
            Some(photo())
        );
        assert!(projects.0.designs(home.id()).await?.iter().any(|o| o.kept));
        let state = device
            .expect("GET", "/encrypted", Value::Null, StatusCode::OK)
            .await;
        assert_eq!(state["data"]["records"], json!([]));
        projects.delete(&id).await?;
        Ok(())
    }

    #[tokio::test]
    #[ignore = "requires isolated migrated Postgres"]
    async fn a_large_picture_is_sealed_unless_the_session_ends_first() -> Result<(), BoxError> {
        let mut conf = config();
        conf.db = DbConfig::parse(&Env::load())?;
        let (app, token, user) = stored_account(conf.clone()).await?;
        let device = encrypt(app.clone(), token).await;
        let [home, photo, late] = [1, 2, 3].map(|n| format!("00000000-0000-4000-9000-{n:012}"));
        let body = device.record(&home, "home", &home, 0, &json!({}));
        let path = format!("/encrypted/records/{home}");
        device
            .expect("PUT", &path, body, StatusCode::NO_CONTENT)
            .await;
        let mut body = device.record(&home, "photo", &photo, 0, &json!({}));
        body["file"] = json!(STANDARD.encode(vec![7; 3 * 1024 * 1024]));
        let path = format!("/encrypted/records/{photo}");
        device
            .expect("PUT", &path, body, StatusCode::NO_CONTENT)
            .await;

        let body = device.record(&home, "photo", &late, 0, &json!({}));
        let held = Request::put(format!("/encrypted/records/{late}"))
            .header("Authorization", format!("Bearer {}", device.token))
            .header("Content-Type", "application/json")
            .body(body.to_string().into())?;
        sign_out_during(&app, held).await;
        let records = SqlxEncrypted::new(create_pool(&conf.db), Uuid::parse_str(&user)?);
        assert_eq!(records.heads().await?.len(), 2);
        Ok(())
    }

    #[tokio::test]
    #[ignore = "requires isolated migrated Postgres"]
    async fn ai_requests_leave_nothing_in_the_database() -> Result<(), BoxError> {
        let listener = TcpListener::bind("127.0.0.1:0").await?;
        let endpoint = format!("http://{}/chat", listener.local_addr()?);
        let router = Router::new().route(
            "/chat",
            post(|Json(request): Json<Value>| async move {
                let text = request["messages"][0]["content"][0]["text"].as_str().unwrap();
                let answer = if text.contains("Identify the requested object") {
                    json!({"crop":[0,0,500,500],"description":"Hidden vase"})
                } else if text.contains("You are Chisel") {
                    assert!(text.contains("Hidden notes") && text.contains("Hidden study"));
                    json!({"kind":"vase","side":"north","color":"#aabbcc","width":200,"depth":200,"height":300,"offset":500})
                } else {
                    json!({"estimated":false,"questions":[],"rooms":[{"name":"Hidden study","x":0,"y":0,"width":4000,"depth":3400,"confidence":95,"openings":[]}]})
                };
                Json(json!({"choices":[{"message":{"content":answer.to_string()}}]}))
            }),
        );
        let task = tokio::spawn(async move { axum::serve(listener, router).await.unwrap() });
        let mut conf = config();
        conf.db = DbConfig::parse(&Env::load())?;
        let connection = Connection {
            protocol: Protocol::OpenaiChat,
            api_key: None,
            recipient: Recipient {
                provider: "mock".into(),
                model: "test".into(),
            },
            endpoint: endpoint.parse()?,
        };
        conf.ai.chat = Some(connection.clone());
        conf.ai.vision = Some(connection);
        let pool = create_pool(&conf.db);
        let (app, token, _) = stored_account(conf).await?;
        let device = encrypt(app, token).await;
        let image = STANDARD.encode(photo());
        let layout = device
            .expect(
                "POST",
                "/encrypted/ai/read-plan",
                json!({"photo":image}),
                StatusCode::OK,
            )
            .await;
        assert_eq!(layout["data"]["rooms"][0]["name"], "Hidden study");
        let correction =
            json!({"role":"chat","layout":layout["data"],"answers":["Hidden answer"],"photo":null});
        device
            .expect(
                "POST",
                "/encrypted/ai/correct-plan",
                correction,
                StatusCode::OK,
            )
            .await;
        let design = json!({"source":"vision","layout":layout["data"],"changes":[]});
        let reference = "00000000-0000-4000-8000-000000000007";
        let request = json!({"context":"Hidden notes","design":design,"room":0,"instruction":"Put the vase here",
            "reference":{"id":reference,"photo":image}});
        let edit = device
            .expect("POST", "/encrypted/ai/edit", request, StatusCode::OK)
            .await;
        let change = &edit["data"]["design"]["changes"][0];
        assert_eq!(change["reference"], reference);
        assert_eq!(change["crop"], json!([0, 0, 500, 500]));
        let photograph = json!({"design":edit["data"]["design"],"room":0,"side":"north","previous":null,"reference":null});
        let missing = device
            .send("POST", "/encrypted/ai/photograph", photograph)
            .await;
        assert_eq!(missing.status, StatusCode::BAD_REQUEST);
        task.abort();

        let text = dump(&pool).await?;
        let state = device
            .expect("GET", "/encrypted", Value::Null, StatusCode::OK)
            .await;
        assert_eq!(
            state["data"],
            json!({"records":[],"homes":[],"ending":null})
        );
        for private in [
            "Hidden study",
            "Hidden answer",
            "Hidden vase",
            "Put the vase here",
        ] {
            assert!(!text.contains(private), "{private}");
        }
        Ok(())
    }
}
