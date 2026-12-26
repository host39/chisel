//! CPU room preview. The camera, lighting and material grain are deterministic per view.
mod decor;
use crate::preview::decor::{Shape, decoration, patterned};
use chisel_core::{
    CEILING_HEIGHT, Change, DOOR_HEIGHT, Design, DomainError, DomainResult, Pattern, Room,
    WINDOW_SILL_HEIGHT,
};
use glam::{Vec3, vec3};
use image::{Rgb, RgbImage};
use std::io::Cursor;

pub const SIDES: [&str; 4] = ["north", "east", "south", "west"];
const HEIGHT: f32 = CEILING_HEIGHT as f32;
const OPENING_TOP: f32 = DOOR_HEIGHT as f32;
const SILL: f32 = WINDOW_SILL_HEIGHT as f32;
pub const WIDTH: u32 = 960;
pub const ROWS: u32 = 720;
struct Solid {
    low: Vec3,
    high: Vec3,
    color: Vec3,
    shape: Shape,
    horizontal: bool,
    change: usize,
}
struct Scene<'a> {
    room: &'a Room,
    extent: Vec3,
    solids: Vec<Solid>,
    colors: [Vec3; 5],
    patterns: [Option<(Pattern, Vec3)>; 5],
    finishes: [Option<usize>; 5],
}

/// Where one change shows in a picture. Points are thousandths of its size.
pub struct Mark {
    pub change: usize,
    pub pin: [u16; 2],
    pub outline: Vec<[u16; 2]>,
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
    fn new(room: &'a Room, changes: impl Iterator<Item = (usize, &'a Change)>) -> Self {
        let extent = vec3(room.width as f32, HEIGHT, room.depth as f32);
        let mut scene = Self {
            room,
            extent,
            solids: vec![],
            colors: [rgb("#eee9df"); 5],
            patterns: [None; 5],
            finishes: [None; 5],
        };
        scene.colors[4] = rgb("#cba881");
        for (index, item) in changes {
            if item.kind == "finish" {
                let side = SIDES.iter().position(|v| *v == item.side).unwrap_or(4);
                scene.colors[side] = rgb(&item.color);
                scene.finishes[side] = Some(index);
                scene.patterns[side] = item.pattern.zip(item.accent.as_deref().map(rgb));
            } else {
                scene.fixture(index, item)
            }
        }
        scene
    }
    fn fixture(&mut self, change: usize, c: &Change) {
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
                change,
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
        let side = self.face(p, axis);
        let (u, corners) = if axis == 0 {
            (p.z, edge.z)
        } else {
            (p.x, edge.x)
        };
        for o in &self.room.openings {
            if o.side != SIDES[side]
                || u < o.offset as f32
                || u > (o.offset + o.width) as f32
                || p.y > OPENING_TOP
            {
                continue;
            }
            if o.kind == "window" {
                if p.y < SILL {
                    continue;
                }
                let x = u - o.offset as f32;
                let border = x
                    .min(o.width as f32 - x)
                    .min(p.y - SILL)
                    .min(OPENING_TOP - p.y);
                if border < 36. || (x - o.width as f32 / 2.).abs() < 14. {
                    return rgb("#84694b");
                }
                return rgb("#cee8f8")
                    .lerp(rgb("#f6faf1"), (OPENING_TOP - p.y) / (OPENING_TOP - SILL));
            }
            return if p.y < 100. {
                self.colors[4]
            } else {
                rgb("#928571") * (0.7 + 0.3 * p.y / OPENING_TOP)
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

    /// The color along a ray and the change it belongs to.
    fn trace(&self, eye: Vec3, ray: Vec3) -> (Vec3, Option<usize>) {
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
                hit = Some((tint, Some(block.change)));
            }
        }
        if let Some(found) = hit {
            return found;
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
        (color, self.finishes[self.face(p, axis)])
    }

    /// The wall or floor under a point: north, east, south, west, then floor.
    fn face(&self, p: Vec3, axis: usize) -> usize {
        match axis {
            0 if p.x < self.extent.x / 2. => 3,
            0 => 1,
            // The ceiling keeps its own finish and never carries a change.
            1 => 4,
            _ if p.z < self.extent.z / 2. => 0,
            _ => 2,
        }
    }
}

fn staged<'a>(design: &'a Design, index: usize, side: &str) -> DomainResult<(Scene<'a>, usize)> {
    let room = design
        .layout
        .rooms
        .get(index)
        .ok_or_else(|| DomainError::validation("Choose an existing room."))?;
    let facing = SIDES
        .iter()
        .position(|v| *v == side)
        .ok_or_else(|| DomainError::validation("Choose a wall to face."))?;
    let changes = design
        .changes
        .iter()
        .enumerate()
        .filter(|(_, c)| c.room == index);
    Ok((Scene::new(room, changes), facing))
}

fn pixel(right: Vec3, forward: Vec3, x: u32, y: u32) -> Vec3 {
    let dx = (x as f32 + 0.5 - WIDTH as f32 * 0.5) / 510.;
    let dy = (ROWS as f32 * 0.5 - y as f32 - 0.5) / 510. - 0.15;
    forward + right * dx + Vec3::Y * dy
}

pub fn raster(design: &Design, index: usize, side: &str) -> DomainResult<RgbImage> {
    let (scene, facing) = staged(design, index, side)?;
    let (eye, forward, right) = camera(scene.extent, facing);
    Ok(RgbImage::from_fn(WIDTH, ROWS, |x, y| {
        let (color, _) = scene.trace(eye, pixel(right, forward, x, y));
        Rgb(color.to_array().map(|value| value.round() as u8))
    }))
}

/// Find the changes a camera sees, behind whatever stands in front of them.
pub fn marks(design: &Design, index: usize, side: &str) -> DomainResult<Vec<Mark>> {
    const STEP: usize = 6;
    let (scene, facing) = staged(design, index, side)?;
    let (eye, forward, right) = camera(scene.extent, facing);
    let mut seen: Vec<Vec<[i32; 2]>> = vec![Vec::new(); design.changes.len()];
    for y in (0..ROWS).step_by(STEP) {
        for x in (0..WIDTH).step_by(STEP) {
            if let (_, Some(change)) = scene.trace(eye, pixel(right, forward, x, y)) {
                seen[change].push([x as i32, y as i32]);
            }
        }
    }
    let scale = |[x, y]: [i32; 2]| {
        [
            (x * 1000 / WIDTH as i32) as u16,
            (y * 1000 / ROWS as i32) as u16,
        ]
    };
    Ok(seen
        .into_iter()
        .enumerate()
        .filter(|(_, points)| points.len() > 12)
        .filter_map(|(change, points)| {
            let count = points.len() as i32;
            let middle = [0, 1].map(|axis| points.iter().map(|p| p[axis]).sum::<i32>() / count);
            let pin = *points
                .iter()
                .min_by_key(|p| (p[0] - middle[0]).pow(2) + (p[1] - middle[1]).pow(2))?;
            Some(Mark {
                change,
                pin: scale(pin),
                outline: hull(points).into_iter().map(scale).collect(),
            })
        })
        .collect())
}

/// Andrew's monotone chain.
fn hull(mut points: Vec<[i32; 2]>) -> Vec<[i32; 2]> {
    points.sort_unstable();
    let mut outline: Vec<[i32; 2]> = Vec::new();
    for _ in 0..2 {
        let start = outline.len();
        for &point in &points {
            while let [.., a, b] = outline[start..]
                && (b[0] - a[0]) * (point[1] - a[1]) <= (b[1] - a[1]) * (point[0] - a[0])
            {
                outline.pop();
            }
            outline.push(point);
        }
        outline.pop();
        points.reverse();
    }
    outline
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
        let original = Scene::new(room, design.changes.iter().enumerate());
        let next = Scene::new(room, changed.changes.iter().enumerate());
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
        let [mark] = &marks(&changed, 0, "north").unwrap()[..] else {
            panic!("the east wall shows once");
        };
        assert_eq!(mark.change, 0);
        assert!(mark.pin[0] > 700, "the east wall is on the right");
        assert!(mark.outline.iter().all(|&[x, _]| x > 700));
        assert!(marks(&changed, 0, "west").unwrap().is_empty());
        assert!(marks(&design, 0, "north").unwrap().is_empty());
    }
}
