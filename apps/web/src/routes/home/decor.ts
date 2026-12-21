import type { ChangeDto } from "@chisel/contracts";
import type { Treatment } from "@web/routes/home/materials";

type Piece = (
  u: number,
  v: number,
  z: number,
  w: number,
  d: number,
  h: number,
  tint: string,
  shape?: Treatment
) => void;
function tint(color: string, scale: number) {
  const channels = [1, 3, 5].map((i) =>
    Math.min(255, Math.round(Number.parseInt(color.slice(i, i + 2), 16) * scale))
  );
  return `#${channels.map((c) => c.toString(16).padStart(2, "0")).join("")}`;
}

// All coordinates are fractions of the validated wall-relative footprint.
// Keep the shape dimensions in step with the server's decor.rs primitives.
export function decoration(item: ChangeDto, piece: Piece) {
  const { color, width, height, depth } = item;
  const cylinder = (y: number, w: number, h: number, paint: string) =>
    piece(0, depth / 2, height * y, width * w, depth * w, height * h, paint, "cylinder");
  switch (item.kind) {
    case "sofa": {
      const frame = tint(color, 0.84);
      piece(0, depth / 2, height * 0.275, width, depth, height * 0.31, frame);
      piece(0, depth / 2, height * 0.06, width * 0.91, depth * 0.86, height * 0.12, "#574030");
      for (const sign of [-1, 1]) {
        piece(
          sign * width * 0.45,
          depth / 2,
          height * 0.56,
          width * 0.1,
          depth,
          height * 0.36,
          frame
        );
        piece(
          sign * width * 0.2,
          depth * 0.12,
          height * 0.712,
          width * 0.394,
          depth * 0.24,
          height * 0.576,
          color
        );
        piece(
          sign * width * 0.2,
          depth * 0.617,
          height * 0.49,
          width * 0.394,
          depth * 0.75,
          height * 0.14,
          tint(color, 1.08)
        );
        piece(
          sign * width * 0.307,
          depth * 0.31,
          height * 0.74,
          width * 0.163,
          depth * 0.14,
          height * 0.36,
          "#f3deb6"
        );
      }
      break;
    }
    case "art":
      piece(0, depth / 2, 1400, width, depth, height, color, item);
      break;
    case "plant":
      cylinder(0.135, 0.52, 0.27, "#b56c47");
      cylinder(0.26, 0.57, 0.06, "#df9871");
      cylinder(0.29, 0.46, 0.01, "#493326");
      cylinder(0.55, 0.05, 0.54, "#74523b");
      for (const [x, y, z, shade] of [
        [-0.19, 0.47, 0.46, 0.74],
        [0.18, 0.54, 0.58, 0.89],
        [0, 0.6, 0.29, 0.78],
        [-0.2, 0.67, 0.68, 1.08],
        [0.2, 0.74, 0.42, 0.83],
        [-0.06, 0.88, 0.52, 1.12],
      ])
        piece(
          width * x,
          depth * z,
          height * y,
          width * 0.52,
          depth * 0.51,
          height * 0.24,
          tint(color, shade),
          "oval"
        );
      break;
    case "lamp":
      cylinder(0.02, 0.7, 0.04, "#a27d4c");
      cylinder(0.4, 0.07, 0.78, "#a27d4c");
      cylinder(0.85, 0.99, 0.29, color);
      for (const y of [0.705, 0.995]) cylinder(y, 1, 0.01, "#a27d4c");
      break;
    case "vase":
      piece(0, depth / 2, height * 0.38, width, depth, height * 0.76, color, "oval");
      cylinder(0.07, 0.53, 0.14, tint(color, 0.8));
      cylinder(0.82, 0.35, 0.34, color);
      cylinder(0.979, 0.42, 0.038, tint(color, 0.88));
      cylinder(0.999, 0.3, 0.002, tint(color, 0.34));
      break;
    default:
      return false;
  }
  return true;
}
