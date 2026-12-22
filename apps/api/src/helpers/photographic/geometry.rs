//! All edits use exactly the same camera as the plain preview. Only pixels
//! inside the deterministic change mask may inherit a generated value.
use std::io::Cursor;

use chisel_core::DomainResult;
use chisel_render::preview::{ROWS, WIDTH};
use image::{
    DynamicImage, GrayImage, ImageDecoder, ImageFormat, ImageReader, Limits, Luma, Rgb, RgbImage,
    Rgba, RgbaImage,
    imageops::{FilterType, crop_imm, replace, resize},
};

use crate::helpers::photographic::rejected;

const CANVAS: u32 = 1024;
const X: u32 = (CANVAS - WIDTH) / 2;
const Y: u32 = (CANVAS - ROWS) / 2;

pub(super) fn decode(bytes: &[u8]) -> DomainResult<RgbImage> {
    let mut reader = ImageReader::new(Cursor::new(bytes))
        .with_guessed_format()
        .map_err(|_| rejected())?;
    if !matches!(reader.format(), Some(ImageFormat::Png | ImageFormat::Jpeg)) {
        return Err(rejected());
    }
    let mut limits = Limits::default();
    limits.max_image_width = Some(3072);
    limits.max_image_height = Some(3072);
    limits.max_alloc = Some(64 * 1024 * 1024);
    reader.limits(limits);
    let decoder = reader.into_decoder().map_err(|_| rejected())?;
    let (w, h) = decoder.dimensions();
    if u64::from(w) * u64::from(h) > 4_194_304
        || w < 480
        || h < 360
        || decoder.total_bytes() > 32 * 1024 * 1024
    {
        return Err(rejected());
    }
    let image = DynamicImage::from_decoder(decoder).map_err(|_| rejected())?;
    if image.color().has_alpha() && image.to_rgba8().pixels().any(|pixel| pixel[3] != 255) {
        return Err(rejected());
    }
    Ok(image.into_rgb8())
}

pub(super) fn normalize(bytes: &[u8], square: bool) -> DomainResult<RgbImage> {
    let pixels = decode(bytes)?;
    let (w, h) = pixels.dimensions();
    if square {
        if (w, h) != (CANVAS, CANVAS) {
            return Err(rejected());
        }
        return Ok(crop_imm(&pixels, X, Y, WIDTH, ROWS).to_image());
    }
    if (w, h) == (WIDTH, ROWS) {
        return Ok(pixels);
    }
    if (3 * w).abs_diff(4 * h) > h / 25 {
        return Err(rejected());
    }
    Ok(resize(&pixels, WIDTH, ROWS, FilterType::Triangle))
}

pub(super) fn png(image: DynamicImage) -> DomainResult<Vec<u8>> {
    let mut buf = Cursor::new(Vec::new());
    image
        .write_to(&mut buf, ImageFormat::Png)
        .map_err(|_| rejected())?;
    Ok(buf.into_inner())
}

pub(super) fn frame(image: &RgbImage, square: bool) -> DomainResult<Vec<u8>> {
    if !square {
        return png(image.clone().into());
    }
    let mut canvas = RgbImage::new(CANVAS, CANVAS);
    replace(&mut canvas, image, i64::from(X), i64::from(Y));
    png(canvas.into())
}

pub(super) fn difference(a: &RgbImage, b: &RgbImage) -> GrayImage {
    GrayImage::from_fn(WIDTH, ROWS, |x, y| {
        Luma([if a[(x, y)] == b[(x, y)] { 0 } else { 255 }])
    })
}

pub(super) fn matte(mask: &GrayImage, square: bool) -> DomainResult<Vec<u8>> {
    if !square {
        return png(mask.clone().into());
    }
    // An OpenAI edit mask uses transparent pixels for the editable region.
    let mut canvas = RgbaImage::from_pixel(CANVAS, CANVAS, Rgba([0, 0, 0, 255]));
    for (x, y, pixel) in mask.enumerate_pixels() {
        canvas[(X + x, Y + y)][3] = 255 - pixel[0];
    }
    png(canvas.into())
}

fn contrast(a: Rgb<u8>, b: Rgb<u8>) -> u8 {
    a[0].abs_diff(b[0])
        .max(a[1].abs_diff(b[1]))
        .max(a[2].abs_diff(b[2]))
}

/// Check edge orientation and position along both axes. Disregard single
/// pixel floor seams by sampling across each boundary at two distances.
fn aligned(guide: &RgbImage, generated: &RgbImage, mask: Option<&GrayImage>) -> bool {
    let mut edges = 0;
    let mut matched = 0;
    let mut local = 0;
    let mut near = 0;
    let mut strong = 0;
    let mut samples = 0;
    for (dx, dy) in [(1, 0), (0, 1)] {
        for y in (6..ROWS - 6).step_by(2) {
            for x in (6..WIDTH - 6).step_by(2) {
                let a = (x - dx, y - dy);
                let b = (x + dx, y + dy);
                let c = (x - 2 * dx, y - 2 * dy);
                let d = (x + 2 * dx, y + 2 * dy);
                samples += 1;
                strong += usize::from(contrast(generated[a], generated[b]) >= 28);
                if contrast(guide[a], guide[b]) < 22 || contrast(guide[c], guide[d]) < 22 {
                    continue;
                }
                let found = (0..=8).any(|s| {
                    let u = x + dx * s - 4 * dx;
                    let v = y + dy * s - 4 * dy;
                    contrast(generated[(u - dx, v - dy)], generated[(u + dx, v + dy)]) >= 16
                });
                edges += 1;
                matched += usize::from(found);
                if mask.is_some_and(|m| m[c][0] != 0 || m[d][0] != 0) {
                    local += 1;
                    near += usize::from(found);
                }
            }
        }
    }
    // Fail closed on insufficient structure, obvious shifts or dense noise.
    edges >= 80
        && matched * 100 >= edges * 60
        && strong * 5 < samples
        && (local < 24 || near * 2 >= local)
}

pub(super) fn checked(
    guide: &RgbImage,
    mut result: RgbImage,
    previous: Option<(&RgbImage, &GrayImage)>,
) -> DomainResult<Vec<u8>> {
    if !aligned(guide, &result, previous.map(|(_, mask)| mask)) {
        return Err(rejected());
    }
    let mut area = 0;
    let mut changed = 0;
    for (x, y, pixel) in result.enumerate_pixels_mut() {
        let mut baseline = guide[(x, y)];
        if let Some((parent, mask)) = previous {
            baseline = parent[(x, y)];
            if mask[(x, y)][0] == 0 {
                *pixel = baseline;
                continue;
            }
            // One-pixel feather directed inward. Exterior pixels remain exact.
            if [
                (x.saturating_sub(1), y),
                (x + 1, y),
                (x, y.saturating_sub(1)),
                (x, y + 1),
            ]
            .iter()
            .any(|&(u, v)| u < WIDTH && v < ROWS && mask[(u, v)][0] == 0)
            {
                for i in 0..3 {
                    pixel[i] = u8::midpoint(pixel[i], baseline[i])
                }
            }
        }
        area += 1;
        changed += usize::from(contrast(baseline, *pixel) > 5);
    }
    if area < 32 || changed * 20 < area {
        return Err(rejected());
    }
    png(result.into())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn scene(front: [u8; 3], offset: u32) -> RgbImage {
        RgbImage::from_fn(WIDTH, ROWS, |x, y| {
            if (200 + offset..730 + offset).contains(&x) && (100..610).contains(&y) {
                Rgb(front)
            } else {
                Rgb([150, 130, 120])
            }
        })
    }

    #[test]
    fn shifted_blank_noop_and_oversized_results_fail_closed() {
        let guide = scene([220, 200, 190], 0);
        assert!(checked(&guide, scene([220, 210, 210], 30), None).is_err());
        assert!(checked(&guide, RgbImage::new(WIDTH, ROWS), None).is_err());
        assert!(checked(&guide, guide.clone(), None).is_err());
        assert!(normalize(&png(RgbImage::new(700, 700).into()).unwrap(), false).is_err());
        assert!(decode(&png(RgbImage::new(3500, 100).into()).unwrap()).is_err());
    }

    #[test]
    fn local_output_keeps_exterior_exact_even_when_provider_changes_every_pixel() {
        let parent = scene([220, 200, 190], 0);
        let guide = scene([50, 55, 60], 0);
        let mask = difference(&guide, &parent);
        let mut output = scene([70, 60, 55], 0);
        for pixel in output.pixels_mut() {
            pixel[0] += 15
        }
        let result = checked(&guide, output, Some((&parent, &mask))).unwrap();
        let image = decode(&result).unwrap();
        assert_eq!(image[(300, 300)], Rgb([85, 60, 55]));
        assert_eq!(image[(200, 300)], Rgb([152, 130, 122]));
        for (x, y, pixel) in mask.enumerate_pixels() {
            if pixel[0] == 0 {
                assert_eq!(image[(x, y)], parent[(x, y)])
            }
        }
        let masked = image::load_from_memory(&matte(&mask, true).unwrap())
            .unwrap()
            .into_rgba8();
        assert_eq!(masked[(X + 300, Y + 300)][3], 0);
        assert_eq!(masked[(X + 10, Y + 10)][3], 255);
        assert_eq!(masked[(0, 0)][3], 255);
        assert_eq!(
            normalize(&frame(&guide, true).unwrap(), true).unwrap(),
            guide
        );
    }
}
