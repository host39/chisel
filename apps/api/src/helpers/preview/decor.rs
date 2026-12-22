//! Analytic proxies. Coordinates are wall-relative millimetres, and each
//! decoration stays inside the same envelope as its interactive counterpart.
use chisel_core::{Change, Pattern};
use glam::{Vec3, vec3};

use crate::helpers::preview::{Solid, rgb};

#[derive(Clone, Copy, PartialEq)]
pub(super) enum Shape {
    Box,
    Cylinder,
    Oval,
    Print,
}

pub(super) fn patterned(pattern: Pattern, x: f32, y: f32) -> bool {
    let (u, v) = (x.rem_euclid(600.) / 600., y.rem_euclid(600.) / 600.);
    match pattern {
        Pattern::Stripes => (u * 3.).fract() >= 0.5,
        Pattern::Tile => (u * 2.).fract().min((v * 2.).fract()) < 0.035,
        Pattern::Checker => (u < 0.5) != (v < 0.5),
        Pattern::Trellis => {
            (u + v - (u + v).round())
                .abs()
                .min((u - v - (u - v).round()).abs())
                < 0.025
        }
    }
}

// A framed landscape. Its tint follows the selected swatch.
fn print(tint: Vec3, x: f32, y: f32) -> Vec3 {
    let margin = x.min(1. - x).min(y.min(1. - y));
    if margin < 0.036 {
        return vec3(75., 48., 34.);
    }
    if margin < 0.047 {
        return vec3(197., 157., 94.);
    }
    if margin < 0.105 {
        return vec3(250., 244., 226.);
    }
    if y > 0.74 - 0.09 * (x * 6. + 1.).sin() {
        return tint * 0.52;
    }
    if y > 0.59 + 0.07 * (x * 8.).sin() {
        return tint;
    }
    let sky = vec3(244., 220., 186.);
    if y > 0.39 + 0.06 * (x * 12. + 2.).sin() {
        return tint.lerp(sky, 0.5);
    }
    if (x - 0.65).powi(2) + (y - 0.29).powi(2) < 0.009 {
        return vec3(206., 100., 58.);
    }
    sky
}

impl Solid {
    /// Solve in unit space then transform the normal back to room space.
    /// The caller has already culled rays missing the bounding box.
    pub(super) fn hit(&self, eye: Vec3, ray: Vec3, enter: Vec3, exit: Vec3) -> Option<(f32, Vec3)> {
        let mut t = enter.max_element();
        let shade = if t == enter.y {
            1.06
        } else if t == enter.x {
            0.78
        } else {
            0.94
        };
        match self.shape {
            Shape::Box => Some((t, self.color * shade)),
            Shape::Print => {
                let size = self.high - self.low;
                let uv = (eye + t * ray - self.low) / size;
                let along = if self.horizontal { uv.x } else { uv.z };
                Some((t, print(self.color, along, 1. - uv.y) * shade))
            }
            Shape::Oval | Shape::Cylinder => {
                let mut inv = 2. / (self.high - self.low);
                if self.shape == Shape::Cylinder {
                    inv.y = 0.
                }
                let origin = (eye - (self.low + self.high) * 0.5) * inv;
                let d = ray * inv;
                let a = d.length_squared();
                let b = origin.dot(d);
                let det = b * b - a * (origin.length_squared() - 1.);
                if det < 0. || a <= 0. {
                    return None;
                }
                let root = det.sqrt();
                t = (-b - root) / a;
                let cap = self.shape == Shape::Cylinder && enter.y > t;
                if cap {
                    t = enter.y
                }
                if t <= 0. || t >= exit.min_element() || t > (-b + root) / a {
                    return None;
                }
                let normal = if cap {
                    Vec3::Y
                } else {
                    ((origin + d * t) * inv).normalize_or_zero()
                };
                let light = normal.dot(vec3(-0.49, 0.82, 0.29)).max(0.);
                Some((t, self.color * (0.78 + 0.32 * light)))
            }
        }
    }
}

pub(super) fn decoration(c: &Change, mut piece: impl FnMut(Vec3, Vec3, Vec3, Shape)) -> bool {
    let bounds = vec3(c.width as f32, c.height as f32, c.depth as f32);
    let color = rgb(&c.color);
    let mut add =
        |shape, center: Vec3, size: Vec3, tint| piece(center * bounds, size * bounds, tint, shape);
    match c.kind.as_str() {
        "art" => piece(vec3(0., 1400., bounds.z * 0.5), bounds, color, Shape::Print),
        "plant" => {
            let wood = rgb("#74523b");
            add(
                Shape::Cylinder,
                vec3(0., 0.135, 0.5),
                vec3(0.52, 0.27, 0.52),
                rgb("#b56c47"),
            );
            add(
                Shape::Cylinder,
                vec3(0., 0.26, 0.5),
                vec3(0.57, 0.06, 0.57),
                rgb("#df9871"),
            );
            add(
                Shape::Cylinder,
                vec3(0., 0.29, 0.5),
                vec3(0.46, 0.01, 0.46),
                rgb("#493326"),
            );
            add(
                Shape::Cylinder,
                vec3(0., 0.55, 0.5),
                vec3(0.05, 0.54, 0.05),
                wood,
            );
            for (x, y, z, shade) in [
                (-0.19, 0.47, 0.46, 0.74),
                (0.18, 0.54, 0.58, 0.89),
                (0., 0.60, 0.29, 0.78),
                (-0.20, 0.67, 0.68, 1.08),
                (0.20, 0.74, 0.42, 0.83),
                (-0.06, 0.88, 0.52, 1.12),
            ] {
                add(
                    Shape::Oval,
                    vec3(x, y, z),
                    vec3(0.52, 0.24, 0.51),
                    color * shade,
                )
            }
        }
        "lamp" => {
            let brass = rgb("#a27d4c");
            add(
                Shape::Cylinder,
                vec3(0., 0.02, 0.5),
                vec3(0.70, 0.04, 0.70),
                brass,
            );
            add(
                Shape::Cylinder,
                vec3(0., 0.4, 0.5),
                vec3(0.07, 0.78, 0.07),
                brass,
            );
            add(
                Shape::Cylinder,
                vec3(0., 0.85, 0.5),
                vec3(0.99, 0.29, 0.99),
                color,
            );
            for y in [0.705, 0.995] {
                add(Shape::Cylinder, vec3(0., y, 0.5), vec3(1., 0.01, 1.), brass);
            }
        }
        "vase" => {
            add(Shape::Oval, vec3(0., 0.38, 0.5), vec3(1., 0.76, 1.), color);
            add(
                Shape::Cylinder,
                vec3(0., 0.07, 0.5),
                vec3(0.53, 0.14, 0.53),
                color * 0.8,
            );
            add(
                Shape::Cylinder,
                vec3(0., 0.82, 0.5),
                vec3(0.35, 0.34, 0.35),
                color,
            );
            add(
                Shape::Cylinder,
                vec3(0., 0.979, 0.5),
                vec3(0.42, 0.038, 0.42),
                color * 0.88,
            );
            add(
                Shape::Cylinder,
                vec3(0., 0.999, 0.5),
                vec3(0.30, 0.002, 0.30),
                color * 0.34,
            );
        }
        _ => return false,
    }
    true
}

#[cfg(test)]
mod tests {
    use super::*;
    use chisel_core::{Opening, Room};
    use serde_json::json;

    use crate::helpers::preview::Scene;

    #[test]
    fn repeat_in_room_units_preserves_openings_and_other_surfaces() {
        let room = Room {
            x: 0,
            y: 0,
            width: 4000,
            depth: 3000,
            name: "Studio".into(),
            confidence: 90,
            openings: vec![Opening {
                side: "north".into(),
                offset: 800,
                width: 900,
                kind: "window".into(),
            }],
        };
        let old: Change =
            serde_json::from_value(json!({"kind":"finish","side":"north","color":"#f2e8da"}))
                .unwrap();
        assert!(old.pattern.is_none() && old.accent.is_none());
        let original = Scene::new(&room, [(0, &old)].into_iter());
        let base = rgb("#f2e8da");
        let accent = rgb("#735d49");
        for (pattern, x, y) in [
            (Pattern::Stripes, 150., 50.),
            (Pattern::Tile, 1., 50.),
            (Pattern::Checker, 350., 50.),
            (Pattern::Trellis, 50., 50.),
        ] {
            let change = Change {
                pattern: Some(pattern),
                accent: Some("#735d49".into()),
                ..old.clone()
            };
            let scene = Scene::new(&room, [(0, &change)].into_iter());
            assert_eq!(scene.finish(0, x, y), accent);
            assert_eq!(scene.finish(0, x + 600., y + 600.), accent);
            assert_eq!(scene.finish(0, 20., 70.), base);
            for (p, axis) in [
                (vec3(1000., 1500., 0.), 2),
                (vec3(1000., 0., 300.), 1),
                (vec3(4000., 900., 250.), 0),
            ] {
                assert_eq!(original.surface(p, axis), scene.surface(p, axis));
            }
        }
        let unknown = json!({"kind":"finish","side":"north","color":"#f2e8da","pattern":"unknown"});
        assert!(serde_json::from_value::<Change>(unknown).is_err());
    }

    #[test]
    fn decorations_have_bounded_geometry_and_are_distinct() {
        let room = Room {
            x: 0,
            y: 0,
            width: 4000,
            depth: 3000,
            name: "Studio".into(),
            confidence: 90,
            openings: vec![],
        };
        for (kind, parts) in [
            ("art", 1),
            ("plant", 10),
            ("lamp", 5),
            ("vase", 5),
            ("sofa", 10),
        ] {
            let item:Change=serde_json::from_value(json!({"kind":kind,"side":"north","color":"#a37448","offset":1200,"width":600,"height":1200,"depth":400})).unwrap();
            let scene = Scene::new(&room, [(0, &item)].into_iter());
            assert_eq!(scene.solids.len(), parts);
            for part in &scene.solids {
                assert!(part.low.x >= 1199.99 && part.high.x <= 1800.01);
                assert!(part.low.z >= 63.99 && part.high.z <= 464.01);
                assert!(
                    part.low.y >= -0.01
                        && part.high.y <= if kind == "art" { 2000.01 } else { 1200.01 }
                );
            }
            if kind == "art" {
                assert!(scene.solids[0].shape == Shape::Print);
                assert_ne!(print(Vec3::ONE, 0.65, 0.29), print(Vec3::ONE, 0.4, 0.85));
            }
        }
    }
}
