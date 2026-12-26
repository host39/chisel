//! The device cleans photos before encrypting uploads. The API also cleans sample and AI inputs.
use std::io::Cursor;

use chisel_core::{DomainError, DomainResult};
use image::{
    DynamicImage, ImageDecoder, ImageFormat, ImageReader, Limits, codecs::jpeg::JpegEncoder,
};

const MAX_BYTES: usize = 12 * 1024 * 1024;

fn invalid() -> DomainError {
    DomainError::validation("Choose a valid JPEG or PNG of at most 16 megapixels.")
}

/// A decoded, upright JPEG on white without the original's metadata. Refuses anything that is not
/// a JPEG or PNG within the size limits.
pub fn normalize(bytes: &[u8]) -> DomainResult<Vec<u8>> {
    let mut reader = ImageReader::new(Cursor::new(bytes))
        .with_guessed_format()
        .map_err(|_| invalid())?;
    if !matches!(reader.format(), Some(ImageFormat::Png | ImageFormat::Jpeg)) {
        return Err(invalid());
    }
    let mut limits = Limits::default();
    limits.max_image_width = Some(8192);
    limits.max_image_height = Some(8192);
    limits.max_alloc = Some(128 * 1024 * 1024);
    reader.limits(limits);
    let mut decoder = reader.into_decoder().map_err(|_| invalid())?;
    let (width, height) = decoder.dimensions();
    if u64::from(width) * u64::from(height) > 16_000_000 || decoder.total_bytes() > 96 * 1024 * 1024
    {
        return Err(invalid());
    }
    let orientation = decoder.orientation().map_err(|_| invalid())?;
    let mut image = DynamicImage::from_decoder(decoder).map_err(|_| invalid())?;
    image.apply_orientation(orientation);
    // Flatten transparent drawings on white and discard all original metadata.
    let mut pixels = image.into_rgba8();
    for pixel in pixels.pixels_mut() {
        let alpha = u16::from(pixel[3]);
        for channel in &mut pixel.0[..3] {
            *channel = (255 - (255 - u16::from(*channel)) * alpha / 255) as u8;
        }
        pixel[3] = 255;
    }
    let mut output = Vec::new();
    JpegEncoder::new_with_quality(&mut output, 93)
        .encode_image(&DynamicImage::ImageRgba8(pixels).into_rgb8())
        .map_err(|_| invalid())?;
    // Detailed drawings can grow. The database takes no more either.
    if output.len() > MAX_BYTES {
        return Err(invalid());
    }
    Ok(output)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rejects_fake_images() {
        for bytes in [b"<svg/>".as_slice(), b"\xff\xd8\xff", b""] {
            assert!(normalize(bytes).is_err());
        }
    }
    #[test]
    fn converts_transparent_plans_to_opaque_white() {
        let mut png = Cursor::new(Vec::new());
        DynamicImage::new_rgba8(32, 32)
            .write_to(&mut png, ImageFormat::Png)
            .unwrap();
        let clean = normalize(png.get_ref()).unwrap();
        assert_eq!(image::guess_format(&clean).unwrap(), ImageFormat::Jpeg);
        assert_eq!(
            image::load_from_memory(&clean)
                .unwrap()
                .to_rgb8()
                .get_pixel(0, 0)
                .0,
            [255; 3]
        );
    }
}
