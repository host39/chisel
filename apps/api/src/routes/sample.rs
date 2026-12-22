//! Create a private editable copy of the bundled Bengaluru home.
use axum::{Extension, Json, extract::State, http::StatusCode};
use chisel_contracts::{
    DetailsResponse, ErrorResponse, LayoutDto, ProjectResponse,
    encrypted::{DesignDto, SampleOptionResponse, SampleResponse, ViewImage},
};
use chisel_core::{Change, Design, DomainError, DomainResult, ProjectDetails};
use chisel_database::repositories::SampleOption;
use chisel_middleware::{HttpError, RawBody, UserId};
use chisel_render::photo;
use tokio::sync::OnceCell;
use utoipa_axum::{router::OpenApiRouter, routes};

use crate::{
    config::AppState,
    routes::{designs, projects},
};

const PLAN: &[u8] = include_bytes!("../../../../examples/bengaluru/layout.json");
const IVORY: &[u8] = include_bytes!("../../../../examples/bengaluru/living-a.png");
const SAGE: &[u8] = include_bytes!("../../../../examples/bengaluru/living-b.png");
const BALCONY: &[u8] = include_bytes!("../../../../examples/bengaluru/balcony.png");
const REFERENCE: &[u8] = include_bytes!("../../../../examples/bengaluru/reference.png");
const NAME: &str = "Bengaluru 4 BHK";
const NOTES: &str = "Sample home · Compare the ivory and sage east walls in Living. Saved views face north in Living and Main balcony.";
static JPEG: OnceCell<Vec<u8>> = OnceCell::const_new();

pub fn router() -> OpenApiRouter<AppState> {
    OpenApiRouter::new().routes(routes!(create))
}

fn options() -> DomainResult<[SampleOption; 2]> {
    let layout: LayoutDto = serde_json::from_slice(PLAN)
        .map_err(|e| DomainError::internal("sample.layout.invalid", e))?;
    let base = designs::model(layout, "sample");
    base.layout.validate()?;
    let index = |name: &str| {
        base.layout
            .rooms
            .iter()
            .position(|room| room.name == name)
            .ok_or_else(|| DomainError::internal("sample.room.missing", name.to_owned()))
    };
    let living = index("Living")?;
    let balcony = index("Main balcony")?;
    let paint = |color: &str| Change {
        room: living,
        kind: "finish".into(),
        side: "east".into(),
        color: color.into(),
        pattern: None,
        accent: None,
        width: 0,
        depth: 0,
        height: 0,
        offset: 0,
        reference: None,
        crop: None,
    };
    let ivory = base.edited(paint("#eee9df"))?;
    let sage = ivory.edited(paint("#93a389"))?;
    let views = |photo| [(balcony as i32, BALCONY), (living as i32, photo)];
    Ok([
        SampleOption {
            summary: "Living · Ivory east wall",
            design: ivory,
            north_views: views(IVORY),
        },
        SampleOption {
            summary: "Living · Sage east wall",
            design: sage,
            north_views: views(SAGE),
        },
    ])
}

/// Use the normal upload conversion once for this immutable asset.
async fn reference() -> DomainResult<&'static Vec<u8>> {
    JPEG.get_or_try_init(|| async {
        tokio::task::spawn_blocking(|| photo::normalize(REFERENCE))
            .await
            .map_err(|e| DomainError::internal("sample.photo.failed", e))?
    })
    .await
}

/// The same home for a device that seals it itself.
pub(super) async fn content(
    design: impl Fn(&Design) -> DomainResult<DesignDto>,
    image: impl Fn(&[u8]) -> String,
) -> DomainResult<SampleResponse> {
    let mut saved = vec![];
    for option in options()? {
        saved.push(SampleOptionResponse {
            summary: option.summary.to_owned(),
            design: design(&option.design)?,
            views: Vec::from_iter(option.north_views.map(|(room, content)| ViewImage {
                room,
                side: "north".to_owned(),
                image: image(content),
                provider: SampleOption::PROVIDER.to_owned(),
                requested_model: SampleOption::MODEL.to_owned(),
                served_model: None,
            })),
        });
    }
    Ok(SampleResponse {
        name: NAME.to_owned(),
        context: NOTES.to_owned(),
        options: saved,
        reference: image(reference().await?),
    })
}

#[utoipa::path(
    post, path="/projects/sample", tag="projects",
    responses((status=201,body=DetailsResponse<ProjectResponse>),(status=400,body=ErrorResponse),(status=401,body=ErrorResponse))
)]
async fn create(
    State(state): State<AppState>,
    Extension(user): Extension<UserId>,
    RawBody(body): RawBody,
) -> Result<(StatusCode, Json<DetailsResponse<ProjectResponse>>), HttpError> {
    if !body.is_empty() {
        return Err(
            DomainError::validation("Send an empty request to create a sample home.").into(),
        );
    }
    let projects = projects::service(state, user)?;
    let details = ProjectDetails::new(NAME, NOTES)?;
    let options = options()?;
    let reference = reference().await?;
    let project = projects
        .0
        .create_sample(details, options, reference)
        .await?;
    Ok((
        StatusCode::CREATED,
        Json(DetailsResponse {
            data: projects::response(project),
        }),
    ))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Cursor;

    use axum::{body::Body, http::Request};
    use chisel_core::{BoxError, DesignRepository, PhotoRepository, ProjectRepository, Purpose};
    use chisel_database::{DbConfig, Env, create_pool, repositories::SqlxProjects};
    use image::{ImageFormat, ImageReader};

    use crate::helpers::testing::{app, config, protected_app, send};

    #[tokio::test]
    async fn requires_authentication_and_takes_no_input() {
        let request = |body| Request::post("/projects/sample").body(body).unwrap();
        let denied = send(protected_app(config()).await, request(Body::empty())).await;
        assert_eq!(denied.status, StatusCode::UNAUTHORIZED);
        let override_owner = request(Body::from(r#"{"owner":"someone-else"}"#));
        assert_eq!(
            send(app(), override_owner).await.status,
            StatusCode::BAD_REQUEST
        );
    }

    #[test]
    fn bundled_plan_and_saved_cameras_agree() -> Result<(), BoxError> {
        let [ivory, sage] = options()?;
        assert_eq!(ivory.design.changes[0].color, "#eee9df");
        assert_eq!(sage.design.changes[0].color, "#93a389");
        for option in [ivory, sage] {
            let rooms = &option.design.layout.rooms;
            assert_eq!(option.design.changes.len(), 1);
            let change = &option.design.changes[0];
            assert_eq!(change.side, "east");
            assert_eq!(rooms[change.room].name, "Living");
            for ((room, bytes), name) in option
                .north_views
                .into_iter()
                .zip(["Main balcony", "Living"])
            {
                assert_eq!(rooms[room as usize].name, name);
                let image = ImageReader::new(Cursor::new(bytes)).with_guessed_format()?;
                assert_eq!(image.format(), Some(ImageFormat::Png));
                image.into_dimensions()?;
            }
        }
        Ok(())
    }

    #[tokio::test]
    #[ignore = "requires isolated migrated Postgres"]
    async fn copy_is_atomic_private_and_independent() -> Result<(), BoxError> {
        let pool = create_pool(&DbConfig::parse(&Env::load())?);
        let local = SqlxProjects::for_caller(pool.clone(), "dev-user")?;
        let other = SqlxProjects::for_caller(pool, "00000000-0000-4000-8000-000000000001")?;
        let details = ProjectDetails::new("Sample rollback check", "")?;
        // A bad photo fails the last insert. The project and options must roll back.
        assert!(
            local
                .create_sample(details.clone(), options()?, &[])
                .await
                .is_err()
        );
        assert!(
            !local
                .list()
                .await?
                .iter()
                .any(|p| p.details().name() == details.name())
        );

        let reference = photo::normalize(REFERENCE)?;
        let first = local
            .create_sample(details.clone(), options()?, &reference)
            .await?
            .id();
        let second = local
            .create_sample(details, options()?, &reference)
            .await?
            .id();
        assert_ne!(first, second);
        let saved = local.designs(first).await?;
        assert_eq!(saved.len(), 2);
        assert_eq!(saved[0].parent, Some(saved[1].id));
        assert_eq!(saved[1].parent, None);
        assert!(other.get(first).await?.is_none());
        assert!(other.designs(first).await?.is_empty());
        for (snapshot, option) in saved.iter().rev().zip(options()?) {
            for (room, png) in option.north_views {
                let view = local
                    .room_view(snapshot.id, room, "north")
                    .await?
                    .ok_or("missing camera")?;
                assert!(view.content == png);
                assert!(other.room_view(snapshot.id, room, "north").await?.is_none());
            }
        }
        let photos = local.photos(first).await?;
        assert_eq!(photos.len(), 1);
        assert_eq!(photos[0].purpose, Purpose::Reference);
        assert!(other.content(first, photos[0].id).await?.is_none());
        assert!(local.delete(first).await?);
        assert_eq!(local.designs(second).await?.len(), 2);
        assert!(local.delete(second).await?);
        Ok(())
    }
}
