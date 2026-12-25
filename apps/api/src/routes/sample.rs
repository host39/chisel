//! Bundled sample to be sealed on the device.
use crate::routes::designs;
use chisel_contracts::{
    LayoutDto,
    encrypted::{DesignDto, SampleOptionResponse, SampleResponse, ViewImage},
};
use chisel_core::{Change, Design, DomainError, DomainResult};
use chisel_render::photo;
use tokio::sync::OnceCell;

/// Embedded examples only. The application validates the layout and names each camera.
struct SampleOption {
    pub summary: &'static str,
    pub design: Design,
    pub north_views: [(i32, &'static [u8]); 2],
}

impl SampleOption {
    /// Named as the maker of the bundled views.
    pub const PROVIDER: &'static str = "Built-in example";
    pub const MODEL: &'static str = "Pre-rendered";
}
const PLAN: &[u8] = include_bytes!("../../../../examples/bengaluru/layout.json");
const IVORY: &[u8] = include_bytes!("../../../../examples/bengaluru/living-a.png");
const SAGE: &[u8] = include_bytes!("../../../../examples/bengaluru/living-b.png");
const BALCONY: &[u8] = include_bytes!("../../../../examples/bengaluru/balcony.png");
const REFERENCE: &[u8] = include_bytes!("../../../../examples/bengaluru/reference.png");
const NAME: &str = "Bengaluru 4 BHK";
const NOTES: &str = "Sample home · Compare the ivory and sage east walls in Living. Saved views face north in Living and Main balcony.";
static JPEG: OnceCell<Vec<u8>> = OnceCell::const_new();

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

#[cfg(test)]
mod tests {
    use super::*;
    use chisel_core::BoxError;
    use image::{ImageFormat, ImageReader};
    use std::io::Cursor;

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
}
