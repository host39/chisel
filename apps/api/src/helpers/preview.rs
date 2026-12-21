//! CPU room preview. The camera, lighting and material grain are deterministic per view.
mod decor;
use crate::helpers::preview::decor::{Shape, decoration, patterned};
use chisel_core::{Change, Design, DomainError, DomainResult, Pattern, Room};
use glam::{Vec3, vec3};
use image::{Rgb, RgbImage};
use std::io::Cursor;

pub const SIDES: [&str; 4] = ["north", "east", "south", "west"];
const HEIGHT: f32 = 2700.0;
pub(crate) const WIDTH: u32 = 960;
pub(crate) const ROWS: u32 = 720;
struct Solid {
    low: Vec3,
    high: Vec3,
    color: Vec3,
    shape: Shape,
    horizontal: bool,
}
struct Scene<'a> {
    room: &'a Room,
    extent: Vec3,
    solids: Vec<Solid>,
    colors: [Vec3; 5],
    patterns: [Option<(Pattern, Vec3)>; 5],
}

fn rgb(hex: &str) -> Vec3 {
    let value = u32::from_str_radix(hex.trim_start_matches('#'), 16).unwrap_or(0xebe6df);
    vec3(
        (value >> 16) as f32,
        ((value >> 8) & 255) as f32,
        (value & 255) as f32,
    )
}
fn camera(extent: Vec3, facing: usize) -> (Vec3, Vec3, Vec3) {
    let forward = [Vec3::NEG_Z, Vec3::X, Vec3::Z, Vec3::NEG_X][facing];
    let right = forward.cross(Vec3::Y);
    let eye = extent * 0.5 - forward * (extent.dot(forward).abs() * 0.43) + Vec3::Y * 100.0;
    (eye, forward, right)
}

impl<'a> Scene<'a> {
    fn new(room: &'a Room, changes: impl Iterator<Item = &'a Change>) -> Self {
        let extent = vec3(room.width as f32, HEIGHT, room.depth as f32);
        let mut scene = Self {
            room,
            extent,
            solids: vec![],
            colors: [rgb("#eee9df"); 5],
            patterns: [None; 5],
        };
        scene.colors[4] = rgb("#cba881");
        for item in changes {
            if item.kind == "finish" {
                let side = SIDES.iter().position(|v| *v == item.side).unwrap_or(4);
                scene.colors[side] = rgb(&item.color);
                scene.patterns[side] = item.pattern.zip(item.accent.as_deref().map(rgb));
            } else {
                scene.fixture(item)
            }
        }
        scene
    }
    fn fixture(&mut self, c: &Change) {
        let (w, h, d) = (c.width as f32, c.height as f32, c.depth as f32);
        let offset = c.offset as f32 + w / 2.0;
        let color = rgb(&c.color);
        let mut solid = |center: Vec3, size: Vec3, color, shape| {
            let along = offset + center.x;
            let away = 64.0 + center.z;
            let (p, s) = match c.side.as_str() {
                "north" => (vec3(along, center.y, away), size),
                "south" => (vec3(along, center.y, self.extent.z - away), size),
                "east" => (
                    vec3(self.extent.x - away, center.y, along),
                    vec3(size.z, size.y, size.x),
                ),
                _ => (vec3(away, center.y, along), vec3(size.z, size.y, size.x)),
            };
            self.solids.push(Solid {
                low: p - s * 0.5,
                high: p + s * 0.5,
                color,
                shape,
                horizontal: matches!(c.side.as_str(), "north" | "south"),
            });
        };
        if decoration(c, &mut solid) {
            return;
        }
        let mut part = |center, size, color| solid(center, size, color, Shape::Box);
        match c.kind.as_str() {
            "sink" => {
                let wood = rgb("#93633f");
                let metal = rgb("#aaaca8");
                part(
                    vec3(0., h * 0.49, d * 0.46),
                    vec3(w * 0.94, h * 0.84, d * 0.91),
                    wood,
                );
                for sign in [-1., 1.] {
                    part(
                        vec3(sign * w * 0.236, h * 0.49, d * 0.93),
                        vec3(w * 0.46, h * 0.82, 22.),
                        wood * 1.1,
                    );
                    part(
                        vec3(sign * 32., h * 0.72, d * 0.93 + 22.),
                        vec3(9., 94., 16.),
                        metal,
                    );
                    part(
                        vec3(sign * w * 0.45, h * 0.96, d * 0.5),
                        vec3(w * 0.1, h * 0.08, d),
                        color,
                    );
                    part(
                        vec3(0., h * 0.96, d * (0.5 + sign * 0.42)),
                        vec3(w * 0.81, h * 0.08, d * 0.16),
                        color,
                    );
                }
                part(vec3(0., h * 0.915, d * 0.5), vec3(w, 15., d), color * 0.77);
                part(vec3(0., h + 80., d * 0.09), vec3(30., 190., 30.), metal);
                part(
                    vec3(0., h + 165., d * 0.24),
                    vec3(30., 35., d * 0.35),
                    metal,
                );
            }
            "sofa" => {
                let frame = color * 0.84;
                part(vec3(0., h * 0.275, d * 0.5), vec3(w, h * 0.31, d), frame);
                part(
                    vec3(0., h * 0.06, d * 0.5),
                    vec3(w * 0.91, h * 0.12, d * 0.86),
                    rgb("#574030"),
                );
                for sign in [-1., 1.] {
                    part(
                        vec3(sign * w * 0.45, h * 0.56, d * 0.5),
                        vec3(w * 0.1, h * 0.36, d),
                        frame,
                    );
                    part(
                        vec3(sign * w * 0.20, h * 0.712, d * 0.12),
                        vec3(w * 0.394, h * 0.576, d * 0.24),
                        color,
                    );
                    part(
                        vec3(sign * w * 0.20, h * 0.49, d * 0.617),
                        vec3(w * 0.394, h * 0.14, d * 0.75),
                        color * 1.08,
                    );
                    part(
                        vec3(sign * w * 0.307, h * 0.74, d * 0.31),
                        vec3(w * 0.163, h * 0.36, d * 0.14),
                        rgb("#f3deb6"),
                    );
                }
            }
            "bed" => {
                part(vec3(0., h * 0.28, d * 0.5), vec3(w, h * 0.56, d), color);
                part(vec3(0., h * 0.5, d * 0.07), vec3(w, h, d * 0.14), color);
                for sign in [-1., 1.] {
                    part(
                        vec3(sign * w * 0.225, h * 0.65, d * 0.26),
                        vec3(w * 0.39, h * 0.25, d * 0.25),
                        rgb("#f7f3e5"),
                    );
                }
            }
            "table" => {
                part(vec3(0., h * 0.95, d * 0.5), vec3(w, h * 0.1, d), color);
                for sign in [-1., 1.] {
                    for end in [0.1, 0.9] {
                        part(
                            vec3(sign * w * 0.4, h * 0.45, d * end),
                            vec3(45., h * 0.9, 45.),
                            color,
                        );
                    }
                }
            }
            _ => part(vec3(0., h / 2., d * 0.5), vec3(w, h, d), color),
        }
    }

    fn finish(&self, side: usize, u: f32, v: f32) -> Vec3 {
        if let Some((pattern, accent)) = self.patterns[side]
            && patterned(pattern, u, v)
        {
            return accent;
        }
        self.colors[side]
    }

    fn surface(&self, p: Vec3, axis: usize) -> Vec3 {
        let edge = p.min(self.extent - p);
        let ao = |distance: f32| 0.75 + 0.25 * (distance / 300.).clamp(0., 1.).sqrt();
        if axis == 1 {
            if p.y > HEIGHT / 2. {
                return rgb("#f8f6f0") * ao(edge.x.min(edge.z));
            }
            if self.patterns[4].is_some() {
                return self.finish(4, p.x, p.z) * ao(edge.x.min(edge.z));
            }
            let plank = (p.x / 165.).floor();
            let grain =
                (p.x * 0.32 + (p.z * 0.008).sin() * 2.).sin() * 0.026 + (plank * 51.).sin() * 0.05;
            let seam = if p.x.rem_euclid(165.) < 2. || (p.z + plank * 487.).rem_euclid(1500.) < 2. {
                0.72
            } else {
                1.
            };
            return self.colors[4] * ao(edge.x.min(edge.z)) * (1. + grain) * seam;
        }
        let (side, u, corners) = if axis == 0 {
            (if p.x < self.extent.x / 2. { 3 } else { 1 }, p.z, edge.z)
        } else {
            (if p.z < self.extent.z / 2. { 0 } else { 2 }, p.x, edge.x)
        };
        for o in &self.room.openings {
            if o.side != SIDES[side]
                || u < o.offset as f32
                || u > (o.offset + o.width) as f32
                || p.y > 2100.
            {
                continue;
            }
            if o.kind == "window" {
                if p.y < 900. {
                    continue;
                }
                let x = u - o.offset as f32;
                let border = x.min(o.width as f32 - x).min(p.y - 900.).min(2100. - p.y);
                if border < 36. || (x - o.width as f32 / 2.).abs() < 14. {
                    return rgb("#84694b");
                }
                return rgb("#cee8f8").lerp(rgb("#f6faf1"), (2100. - p.y) / 1200.);
            }
            return if p.y < 100. {
                self.colors[4]
            } else {
                rgb("#928571") * (0.7 + 0.3 * p.y / 2100.)
            };
        }
        let shade = [1.0, 0.85, 0.87, 0.94][side];
        let tint = if p.y < 72. {
            rgb("#faf7f0")
        } else {
            self.finish(side, u, p.y)
        };
        tint * shade * ao(corners) * ao(edge.y) * (0.86 + 0.16 * p.y / HEIGHT)
    }

    fn trace(&self, eye: Vec3, ray: Vec3) -> Vec3 {
        let inv = ray.recip();
        let far = (-eye * inv).max((self.extent - eye) * inv);
        let mut nearest = far.min_element();
        let mut hit = None;
        for block in &self.solids {
            let a = (block.low - eye) * inv;
            let b = (block.high - eye) * inv;
            let enter = a.min(b);
            let distance = enter.max_element();
            let exit = b.max(a);
            if distance > 0.
                && distance < nearest
                && distance < exit.min_element()
                && let Some((t, tint)) = block.hit(eye, ray, enter, exit)
                && t < nearest
            {
                nearest = t;
                hit = Some(tint);
            }
        }
        if let Some(color) = hit {
            return color;
        }
        let p = eye + nearest * ray;
        let axis = if nearest == far.y {
            1
        } else if nearest == far.x {
            0
        } else {
            2
        };
        let mut color = self.surface(p, axis);
        if axis == 1 && p.y < 1. {
            for block in &self.solids {
                let delta = (block.low - p).max(p - block.high).max(Vec3::ZERO);
                let distance = delta.x + delta.z + block.low.y * 0.25;
                if distance < 160. {
                    color *= 0.76 + distance * 0.0015;
                    break;
                }
            }
        }
        color
    }
}

pub(crate) fn raster(design: &Design, index: usize, side: &str) -> DomainResult<RgbImage> {
    let room = design
        .layout
        .rooms
        .get(index)
        .ok_or_else(|| DomainError::validation("Choose an existing room."))?;
    let facing = SIDES
        .iter()
        .position(|v| *v == side)
        .ok_or_else(|| DomainError::validation("Choose a wall to face."))?;
    let scene = Scene::new(room, design.changes.iter().filter(|c| c.room == index));
    let (eye, forward, right) = camera(scene.extent, facing);
    let picture = RgbImage::from_fn(WIDTH, ROWS, |x, y| {
        let dx = (x as f32 + 0.5 - WIDTH as f32 * 0.5) / 510.;
        let dy = (ROWS as f32 * 0.5 - y as f32 - 0.5) / 510. - 0.15;
        let color = scene.trace(eye, forward + right * dx + Vec3::Y * dy);
        Rgb(color.to_array().map(|value| value.round() as u8))
    });
    Ok(picture)
}

pub fn render(design: &Design, index: usize, side: &str) -> DomainResult<Vec<u8>> {
    let picture = raster(design, index, side)?;
    let mut out = Cursor::new(Vec::new());
    picture
        .write_to(&mut out, image::ImageFormat::Png)
        .map_err(|e| DomainError::internal("preview.encode.failed", e))?;
    Ok(out.into_inner())
}

#[cfg(test)]
mod tests {
    use super::*;
    use chisel_core::Layout;
    #[test]
    fn wall_repaints_leave_other_surfaces_alone() {
        let room = Room {
            name: "Bedroom".into(),
            width: 3000,
            depth: 3200,
            x: 0,
            y: 0,
            confidence: 100,
            openings: vec![],
        };
        let design = Design {
            review: None,
            layout: Layout {
                rooms: vec![room],
                estimated: false,
                questions: vec![],
            },
            source: "vector".into(),
            changes: vec![],
        };
        let edit = Change {
            pattern: None,
            accent: None,
            kind: "finish".into(),
            side: "east".into(),
            room: 0,
            color: "#af7044".into(),
            width: 0,
            depth: 0,
            height: 0,
            offset: 0,
            crop: None,
            reference: None,
        };
        let changed = design.edited(edit).unwrap();
        let room = &design.layout.rooms[0];
        let original = Scene::new(room, design.changes.iter());
        let next = Scene::new(room, changed.changes.iter());
        let (eye, forward, right) = camera(original.extent, 0);
        for ray in [
            forward,
            forward - right,
            forward + Vec3::Y,
            forward - Vec3::Y,
        ] {
            assert_eq!(original.trace(eye, ray), next.trace(eye, ray));
        }
        assert_ne!(
            original.trace(eye, forward + right),
            next.trace(eye, forward + right)
        );
        assert!(render(&design, 0, "unknown").is_err());
    }
}
