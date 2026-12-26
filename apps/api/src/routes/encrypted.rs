//! Encrypted accounts. The device seals and opens everything, and these routes keep what it sends.
//!
//! A model cannot read sealed content, so for each AI request the device sends the opened photo
//! and design along. Those routes answer from the request alone and store nothing.
use axum::{
    Extension, Json,
    extract::State,
    http::{StatusCode, header},
    response::IntoResponse,
};
use base64::{Engine, engine::general_purpose::STANDARD};
use chisel_contracts::{
    DetailsResponse, ErrorResponse, LayoutDto, ListResponse,
    encrypted::{
        CorrectPlanInput, DesignDto, EditInput, EditResponse, EncryptedResponse, EnvelopeDto,
        PhotographInput, ReadPlanInput, RecordEntry, RecordInput, RecordResponse, RecordsRequest,
        SampleResponse, ViewImage,
    },
};
use chisel_core::{Design, DomainError, DomainResult, Kind, ProjectDetails, SealedRecord};
use chisel_database::repositories::SqlxEncrypted;
use chisel_middleware::{HttpError, JsonBody, PathParams, QueryParams, UserId};
use serde::{Deserialize, Serialize, de::DeserializeOwned};
use utoipa_axum::{router::OpenApiRouter, routes};
use uuid::Uuid;

use crate::{
    config::AppState,
    helpers::photographic::{Reference, RoomView, View},
    routes::{designs, edits::Ask, photographic, photos::clean, plan_review::corrected, sample},
};

/// The body limit of [`router`], for its mount outside the guard: the largest photo as base64, a
/// saved view and the design around them.
pub(super) const MAX_BYTES: usize = 24 * 1024 * 1024;
const MAX_READ: usize = 50;

pub fn router(auth: &rsauth::RsAuth) -> OpenApiRouter<AppState> {
    let model = OpenApiRouter::new()
        .routes(routes!(read_plan))
        .routes(routes!(correct_plan))
        .routes(routes!(edit))
        .routes(routes!(photograph))
        .layer(axum::middleware::from_fn_with_state(
            auth.service().clone(),
            chisel_middleware::auth::current_session,
        ));
    OpenApiRouter::new()
        .routes(routes!(state_of))
        .routes(routes!(read))
        .routes(routes!(put, remove))
        .routes(routes!(file))
        .routes(routes!(bundled))
        .merge(model)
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

/// Catch accidental plaintext uploads without opening anyone's vault. RSAuth ADR-023 specifies
/// base64url records and the RSF1 file header. Only an unlocked device can authenticate contents.
fn check_format(record: &SealedRecord) -> DomainResult<()> {
    use rsauth::vault::{Kid, RECORD_PADDING, sealed_size};
    let encoded = rsauth::base64url::decode(record.sealed());
    if Kid::parse(record.kid()).is_err()
        || !encoded.is_some_and(|body| body.len() > RECORD_PADDING)
        || record
            .file()
            .is_some_and(|file| !file.starts_with(b"RSF1") || (file.len() as u64) < sealed_size(1))
    {
        return Err(DomainError::validation(
            "Use a sealed record and encrypted picture.",
        ));
    }
    Ok(())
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
    let owner = uuid(&user.0)?;
    Ok(SqlxEncrypted::new(state.db.clone(), owner))
}

#[utoipa::path(get, path = "/encrypted", tag = "encrypted", responses((status = 200, body = DetailsResponse<EncryptedResponse>), (status = 401, body = ErrorResponse)))]
async fn state_of(
    State(state): State<AppState>,
    Extension(user): Extension<UserId>,
) -> Result<Json<DetailsResponse<EncryptedResponse>>, HttpError> {
    state.vaults.require(&user).await?;
    let account = records(&state, &user)?;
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
    state.vaults.require(&user).await?;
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
    check_format(&record)?;
    state.vaults.admit(&user, Some(record.kid())).await?;
    let mut account = records(&state, &user)?.lock().await?;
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

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct DeleteExpectation {
    version: Option<i32>,
    kid: Option<String>,
}

#[utoipa::path(delete, path = "/encrypted/records/{id}", tag = "encrypted", params(("id" = String, Path), ("version" = Option<i32>, Query, description = "Version required for damaged-record cleanup"), ("kid" = Option<String>, Query, description = "Key ID required with version")), responses((status = 204), (status = 409, body = ErrorResponse)))]
async fn remove(
    State(state): State<AppState>,
    Extension(user): Extension<UserId>,
    PathParams(id): PathParams<String>,
    QueryParams(expected): QueryParams<DeleteExpectation>,
) -> Result<StatusCode, HttpError> {
    let id = uuid(&id)?;
    let only = match (expected.version, expected.kid.as_deref()) {
        (None, None) => None,
        (Some(version), Some(kid)) if version > 0 && rsauth::vault::Kid::parse(kid).is_ok() => {
            Some((version, kid))
        }
        _ => return Err(DomainError::validation("Check the record version and key.").into()),
    };
    state.vaults.require(&user).await?;
    let mut account = records(&state, &user)?.lock().await?;
    if !account.delete(id, only).await? {
        return Err(changed());
    }
    account.commit().await?;
    Ok(StatusCode::NO_CONTENT)
}

#[utoipa::path(get, path = "/encrypted/records/{id}/file", tag = "encrypted", params(("id" = String, Path)), responses((status = 200, body = Vec<u8>, content_type = "application/octet-stream"), (status = 404, body = ErrorResponse)))]
async fn file(
    State(state): State<AppState>,
    Extension(user): Extension<UserId>,
    PathParams(id): PathParams<String>,
) -> Result<impl IntoResponse, HttpError> {
    state.vaults.require(&user).await?;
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

/// The bundled example home, for the device to seal.
#[utoipa::path(get, path = "/encrypted/sample", tag = "encrypted", responses((status = 200, body = DetailsResponse<SampleResponse>), (status = 401, body = ErrorResponse)))]
async fn bundled(
    State(state): State<AppState>,
    Extension(user): Extension<UserId>,
) -> Result<Json<DetailsResponse<SampleResponse>>, HttpError> {
    state.vaults.require(&user).await?;
    let data = sample::content(convert, |image| STANDARD.encode(image)).await?;
    Ok(Json(DetailsResponse { data }))
}

#[utoipa::path(post, path = "/encrypted/ai/read-plan", tag = "encrypted", request_body = ReadPlanInput, responses((status = 200, body = DetailsResponse<LayoutDto>), (status = 409, body = ErrorResponse), (status = 422, body = ErrorResponse)))]
async fn read_plan(
    State(state): State<AppState>,
    Extension(user): Extension<UserId>,
    JsonBody(input): JsonBody<ReadPlanInput>,
) -> Result<Json<DetailsResponse<LayoutDto>>, HttpError> {
    state.vaults.require(&user).await?;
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
    state.vaults.require(&user).await?;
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
    state.vaults.require(&user).await?;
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
    state.vaults.require(&user).await?;
    let next = design(&input.design)?;
    let room = photographic::validate(next.layout.rooms.len(), input.room, &input.side)?;
    next.require_reviewed()?;
    let previous = match input.previous {
        Some(previous) => Some((
            design(&previous.design)?,
            RoomView {
                provider: previous.provider,
                requested_model: previous.requested_model,
                served_model: previous.served_model,
                content: bytes(&previous.image)?,
            },
        )),
        None => None,
    };
    // Only the last change can supply a reference image for this photograph.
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

    use axum::{Router, http::Request, routing::post};
    use chisel_contracts::Recipient;
    use chisel_core::BoxError;
    use chisel_database::{DbConfig, DbPool, Env, create_pool};
    use image::{ImageFormat, RgbImage};
    use rsauth::vault::{Identity, Keys, OsRandom, RecoveryKey, new_id};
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
            let file = matches!(kind, "photo" | "view").then(|| {
                STANDARD.encode(
                    self.keys
                        .seal_file(&mut OsRandom, "chisel/file/v1", id, &photo())
                        .unwrap(),
                )
            });
            json!({"home":home,"kind":kind,"version":version,"envelope":envelope,"file":file})
        }
    }

    async fn encrypt(app: Router, token: String, user: &str) -> Device {
        let identity = Identity::generate(&mut OsRandom, user).unwrap();
        let keys = Keys::generate(&mut OsRandom);
        let recovery = RecoveryKey::generate(&mut OsRandom);
        let slot = keys
            .recovery(&mut OsRandom, &new_id(&mut OsRandom), "Paper", &recovery)
            .unwrap();
        let vault = keys
            .create(&mut OsRandom, &identity, vec![slot], None, 1)
            .unwrap();
        let reply = call(&app, &token, "POST", "/auth/vault", json!(vault)).await;
        assert_eq!(reply.status, StatusCode::CREATED, "{}", reply.body);
        Device { app, token, keys }
    }

    fn photo() -> Vec<u8> {
        let mut bytes = Cursor::new(vec![]);
        RgbImage::from_pixel(40, 30, image::Rgb([90, 140, 60]))
            .write_to(&mut bytes, ImageFormat::Jpeg)
            .unwrap();
        bytes.into_inner()
    }

    #[test]
    fn only_accepts_the_sealed_picture_format() {
        let keys = Keys::generate(&mut OsRandom);
        let id = "00000000-0000-4000-8000-000000000002";
        let home = "00000000-0000-4000-8000-000000000001";
        let value = json!({"name":"Garden"});
        let envelope = keys
            .seal_value(&mut OsRandom, LABEL, "photo", id, &value)
            .unwrap();
        let image = photo();
        let sealed = keys
            .seal_file(&mut OsRandom, "chisel/file/v1", id, &image)
            .unwrap();
        let check = |data: String, file: Vec<u8>| {
            let record = SealedRecord::new(
                uuid(id).unwrap(),
                uuid(home).unwrap(),
                Kind::Photo,
                envelope.kid.clone(),
                data,
                Some(file),
            )
            .unwrap();
            check_format(&record)
        };
        assert!(check(envelope.sealed.clone(), sealed.clone()).is_ok());
        assert!(check(value.to_string(), sealed).is_err());
        assert!(check(envelope.sealed, image).is_err());
    }

    /// The complete application storage, including any encrypted images.
    async fn dump(pool: &DbPool) -> Result<String, BoxError> {
        Ok(sqlx::query_scalar(
            "SELECT coalesce(string_agg(t::text,' '),'') FROM encrypted_records t",
        )
        .fetch_one(pool)
        .await?)
    }

    #[tokio::test]
    async fn only_authenticated_vault_routes_are_available() {
        let app = protected_app(config()).await;
        for path in ["/encrypted", "/encrypted/sample", "/encrypted/ai/edit"] {
            let reply = call(&app, "", "GET", path, Value::Null).await;
            assert_eq!(reply.status, StatusCode::UNAUTHORIZED, "{path}");
        }
        let token = crate::helpers::testing::register(&app).await;
        let reply = call(&app, &token, "GET", "/encrypted", Value::Null).await;
        assert_eq!(reply.status, StatusCode::CONFLICT);
        assert_eq!(reply.body["code"], "ENCRYPTION_NOT_SET_UP");
        for path in [
            "/projects",
            "/encrypted/ending",
            "/encrypted/restore",
            "/encrypted/clear",
        ] {
            let reply = call(&app, &token, "GET", path, Value::Null).await;
            assert_eq!(reply.status, StatusCode::NOT_FOUND, "{path}");
        }
    }

    #[tokio::test]
    #[ignore = "requires isolated migrated Postgres"]
    async fn sealed_homes_are_private_versioned_and_removed_with_the_vault() -> Result<(), BoxError>
    {
        let mut conf = config();
        conf.db = DbConfig::parse(&Env::load())?;
        let pool = create_pool(&conf.db);
        let (app, token, user) = stored_account(conf.clone()).await?;
        let device = encrypt(app, token, &user).await;
        let (app, token, other) = stored_account(conf).await?;
        let second = encrypt(app, token, &other).await;
        let home = "00000000-0000-4000-8000-000000000001";
        let image = "00000000-0000-4000-8000-000000000002";
        let path = format!("/encrypted/records/{home}");
        let picture = format!("/encrypted/records/{image}");
        let save = |version| {
            device.record(
                home,
                "home",
                home,
                version,
                &json!({"name":"Quiet garden", "archived":version>0}),
            )
        };
        let mut old = save(0);
        old["envelope"]["kid"] = json!(second.keys.kid().to_string());
        let reply = device.expect("PUT", &path, old, StatusCode::CONFLICT).await;
        assert_eq!(reply["code"], "ENCRYPTION_KEY_REPLACED");
        device
            .expect("PUT", &path, save(0), StatusCode::NO_CONTENT)
            .await;
        device
            .expect("PUT", &path, save(1), StatusCode::NO_CONTENT)
            .await;
        device
            .expect("PUT", &path, save(1), StatusCode::CONFLICT)
            .await;
        let body = device.record(home, "photo", image, 0, &json!({"notes":"Quiet garden"}));
        device
            .expect("PUT", &picture, body, StatusCode::NO_CONTENT)
            .await;
        let newer = device.record(home, "photo", image, 1, &json!({"notes":"Quiet garden"}));
        device
            .expect("PUT", &picture, newer, StatusCode::NO_CONTENT)
            .await;
        let kid = device.keys.kid();
        for stale_or_parent in [
            format!("{picture}?version=1&kid={kid}"),
            format!("{path}?version=2&kid={kid}"),
        ] {
            let reply = device
                .expect(
                    "DELETE",
                    &stale_or_parent,
                    Value::Null,
                    StatusCode::CONFLICT,
                )
                .await;
            assert_eq!(reply["code"], "RECORD_CHANGED");
        }
        let request = json!({"ids":[home,image]});
        let read = device
            .expect("POST", "/encrypted/read", request.clone(), StatusCode::OK)
            .await;
        assert_eq!(read["total"], 2);
        let other_read = second
            .expect("POST", "/encrypted/read", request, StatusCode::OK)
            .await;
        assert_eq!(other_read["total"], 0);
        let stored = SqlxEncrypted::new(pool.clone(), Uuid::parse_str(&user)?);
        let ids = [Uuid::parse_str(home)?, Uuid::parse_str(image)?];
        assert_eq!(stored.job_heads(None, true, 10).await?.len(), 1);
        assert_eq!(stored.job_heads(Some(ids[0]), false, 1).await?.len(), 1);
        assert!(stored.job_heads(Some(ids[1]), false, 10).await?.is_empty());
        let total = stored
            .read(&ids)
            .await?
            .iter()
            .map(|row| row.sealed.len() as i64)
            .sum::<i64>();
        assert_eq!(stored.job_read(&ids, total).await?.len(), 2);
        assert!(stored.job_read(&ids, total - 1).await.is_err());
        let file = stored.file(ids[1]).await?.unwrap();
        assert_ne!(file, photo());
        assert_eq!(
            *device.keys.open_file("chisel/file/v1", image, &file)?,
            photo()
        );
        assert!(!dump(&pool).await?.contains("Quiet garden"));
        device
            .expect(
                "DELETE",
                &format!("{picture}?version=2&kid={kid}"),
                Value::Null,
                StatusCode::NO_CONTENT,
            )
            .await;
        assert!(stored.file(ids[1]).await?.is_none());
        let body = device.record(home, "photo", image, 0, &json!({"notes":"Quiet garden"}));
        device
            .expect("PUT", &picture, body, StatusCode::NO_CONTENT)
            .await;
        // Test the database cascade independently of the provider's start-over UI.
        sqlx::query("DELETE FROM auth.vaults WHERE user_id=$1")
            .bind(Uuid::parse_str(&user)?)
            .execute(&pool)
            .await?;
        assert!(stored.heads().await?.is_empty());
        Ok(())
    }

    #[tokio::test]
    #[ignore = "requires isolated migrated Postgres"]
    async fn a_large_picture_is_sealed_unless_the_session_ends_first() -> Result<(), BoxError> {
        let mut conf = config();
        conf.db = DbConfig::parse(&Env::load())?;
        let (app, token, user) = stored_account(conf.clone()).await?;
        let device = encrypt(app.clone(), token, &user).await;
        let [home, photo, late] = [1, 2, 3].map(|n| format!("00000000-0000-4000-9000-{n:012}"));
        let body = device.record(&home, "home", &home, 0, &json!({}));
        let path = format!("/encrypted/records/{home}");
        device
            .expect("PUT", &path, body, StatusCode::NO_CONTENT)
            .await;
        let mut body = device.record(&home, "photo", &photo, 0, &json!({}));
        body["file"] = json!(STANDARD.encode(device.keys.seal_file(
            &mut OsRandom,
            "chisel/file/v1",
            &photo,
            &vec![7; 3 * 1024 * 1024]
        )?));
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

    fn mock_photo(content: &[Value]) -> Value {
        let decode = |i: usize| {
            let url = content[i]["image_url"]["url"].as_str().unwrap();
            let bytes = STANDARD
                .decode(url.strip_prefix("data:image/png;base64,").unwrap())
                .unwrap();
            image::load_from_memory(&bytes).unwrap().into_rgb8()
        };
        let mut frame = if content.len() == 2 {
            decode(1)
        } else {
            // Previous photograph, guide, selected crop and mask.
            assert_eq!(content.len(), 5);
            assert_eq!(decode(3).dimensions(), (20, 15));
            assert_eq!(decode(4).dimensions(), (960, 720));
            decode(2)
        };
        for pixel in frame.pixels_mut() {
            pixel[0] = pixel[0].saturating_sub(12)
        }
        let mut bytes = Cursor::new(Vec::new());
        frame.write_to(&mut bytes, ImageFormat::Png).unwrap();
        let data = STANDARD.encode(bytes.into_inner());
        json!({"model":"served","choices":[{"message":{"images":[{"image_url":{"url":format!("data:image/png;base64,{data}")}}]}}]})
    }

    #[tokio::test]
    #[ignore = "requires isolated migrated Postgres"]
    async fn sign_out_while_the_model_works_discards_its_reply() -> Result<(), BoxError> {
        // The mock provider releases its answer only after the user has signed out.
        let listener = TcpListener::bind("127.0.0.1:0").await?;
        let mut conf = config();
        conf.db = DbConfig::parse(&Env::load())?;
        conf.ai.vision = Some(Connection {
            protocol: Protocol::OpenaiChat,
            api_key: None,
            recipient: Recipient {
                provider: "mock".into(),
                model: "test".into(),
            },
            endpoint: format!("http://{}/chat", listener.local_addr()?).parse()?,
        });
        let (app, token, user) = stored_account(conf).await?;
        let device = encrypt(app.clone(), token.clone(), &user).await;
        let router = Router::new().route("/chat",post(move || {
            let app=app.clone();
            let token=token.clone();
            async move {
                let logout = call(&app,&token,"POST","/auth/logout",Value::Null).await;
                assert_eq!(logout.status, StatusCode::NO_CONTENT);
                let layout=json!({"estimated":false,"questions":[],"rooms":[{"name":"Private room","x":0,"y":0,"width":4000,"depth":3400,"confidence":95,"openings":[]}]});
                Json(json!({"choices":[{"message":{"content":layout.to_string()}}]}))
            }
        }));
        let task = tokio::spawn(async move { axum::serve(listener, router).await.unwrap() });
        let response = device
            .expect(
                "POST",
                "/encrypted/ai/read-plan",
                json!({"photo":STANDARD.encode(photo())}),
                StatusCode::UNAUTHORIZED,
            )
            .await;
        assert!(!response.to_string().contains("Private room"));
        task.abort();
        Ok(())
    }

    #[tokio::test]
    #[ignore = "requires isolated migrated Postgres"]
    async fn ai_requests_leave_nothing_in_the_database() -> Result<(), BoxError> {
        check_ai_requests(Protocol::AnthropicMessages).await
    }

    #[tokio::test]
    #[ignore = "requires isolated migrated Postgres"]
    async fn openai_chat_reads_a_plan_and_edits_a_room() -> Result<(), BoxError> {
        check_ai_requests(Protocol::OpenaiChat).await
    }

    async fn check_ai_requests(protocol: Protocol) -> Result<(), BoxError> {
        let listener = TcpListener::bind("127.0.0.1:0").await?;
        let endpoint = format!("http://{}/chat", listener.local_addr()?);
        let router = Router::new().route(
            "/chat",
            post(move |Json(request): Json<Value>| async move {
                if request["modalities"].is_array() {
                    let content=request["messages"][0]["content"].as_array().unwrap();
                    assert!(!content[0]["text"].as_str().unwrap().contains("Hidden"));
                    return Ok(Json(mock_photo(content)));
                }
                let text = request["messages"][0]["content"][0]["text"].as_str().unwrap();
                if protocol == Protocol::OpenaiChat {
                    // Current Chat Completions models refuse the deprecated field, even alongside the new one.
                    if request.get("max_tokens").is_some() || request["max_completion_tokens"] != 8192 {
                        return Err(StatusCode::BAD_REQUEST);
                    }
                } else {
                    assert_eq!(request["max_tokens"],8192);
                    // Together these two successful model calls exceed the ordinary 30s deadline.
                    if text.contains("Identify the requested object") || text.contains("You are Chisel") {
                        tokio::time::sleep(std::time::Duration::from_secs(16)).await;
                    }
                }
                let answer = if text.contains("Identify the requested object") {
                    json!({"crop":[0,0,500,500],"description":"Hidden vase"})
                } else if text.contains("You are Chisel") {
                    assert!(text.contains("Hidden notes") && text.contains("Hidden study"));
                    json!({"kind":"vase","side":"north","color":"#aabbcc","width":200,"depth":200,"height":300,"offset":500})
                } else {
                    json!({"estimated":false,"questions":[],"rooms":[{"name":"Hidden study","x":0,"y":0,"width":4000,"depth":3400,"confidence":95,"openings":[]}]})
                };
                let reply = if protocol == Protocol::OpenaiChat {
                    json!({"choices":[{"message":{"role":"assistant","content":answer.to_string()}}]})
                } else {
                    json!({"content":[{"type":"thinking","thinking":"internal draft"},{"type":"text","text":answer.to_string()}]})
                };
                Ok(Json(reply))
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
        conf.ai.image = Some(connection.clone());
        let connection = Connection {
            protocol,
            ..connection
        };
        conf.ai.chat = Some(connection.clone());
        conf.ai.vision = Some(connection);
        let pool = create_pool(&conf.db);
        let (app, token, user) = stored_account(conf).await?;
        let device = encrypt(app, token, &user).await;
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
        let previous =
            check_generated_photo(&device, &design, &edit["data"]["design"], &image).await;
        task.abort();
        check_reused_photo(&device, &previous).await;

        let text = dump(&pool).await?;
        let state = device
            .expect("GET", "/encrypted", Value::Null, StatusCode::OK)
            .await;
        assert_eq!(state["data"], json!({"records":[]}));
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

    async fn check_generated_photo(
        device: &Device,
        design: &Value,
        edited: &Value,
        image: &str,
    ) -> Value {
        let photograph =
            json!({"design":edited,"room":0,"side":"north","previous":null,"reference":null});
        let missing = device
            .send("POST", "/encrypted/ai/photograph", photograph)
            .await;
        assert_eq!(missing.status, StatusCode::BAD_REQUEST);
        assert!(!missing.body.to_string().contains("Hidden"));
        let initial = device
            .expect(
                "POST",
                "/encrypted/ai/photograph",
                json!({
                    "design":design,"room":0,"side":"north","previous":null,"reference":null
                }),
                StatusCode::OK,
            )
            .await;
        let previous = json!({
            "design":design,"image":initial["data"]["image"],
            "provider":"Earlier service","requestedModel":"old-request","servedModel":"old-result"
        });
        let variation = device
            .expect(
                "POST",
                "/encrypted/ai/photograph",
                json!({
                    "design":edited,"room":0,"side":"north",
                    "previous":previous,"reference":image
                }),
                StatusCode::OK,
            )
            .await;
        assert!(initial["data"]["image"] != variation["data"]["image"]);
        assert_eq!(variation["data"]["provider"], "mock");
        assert_eq!(variation["data"]["requestedModel"], "test");
        assert_eq!(variation["data"]["servedModel"], "served");
        previous
    }

    async fn check_reused_photo(device: &Device, previous: &Value) {
        // A south wall finish is outside the north camera. The provider is now offline.
        let mut painted = previous["design"].clone();
        painted["changes"] = json!([{
            "room":0,"kind":"finish","side":"south","color":"#224466",
            "width":0,"depth":0,"height":0,"offset":0
        }]);
        let reused = device
            .expect(
                "POST",
                "/encrypted/ai/photograph",
                json!({"design":painted,"room":0,"side":"north","previous":previous}),
                StatusCode::OK,
            )
            .await;
        let view = &reused["data"];
        assert!(view["image"] == previous["image"]);
        for field in ["provider", "requestedModel", "servedModel"] {
            assert_eq!(view[field], previous[field]);
        }
    }
}
