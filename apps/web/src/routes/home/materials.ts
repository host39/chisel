import type { ChangeDto, RoomDto } from "@chisel/contracts";
import * as THREE from "three";

type Surface = Omit<ChangeDto, "pattern"> & { pattern?: string | null };
export type Treatment = Surface | "cylinder" | "oval";
type Dimensions = { x: number; y: number; z: number; w: number; h: number; d: number };

// Match the server's 600 mm repeat and room-relative origin. A window or
// doorway splits wall geometry, but must never restart the pattern.
function accentAt(pattern: string, u: number, v: number) {
  switch (pattern) {
    case "stripes":
      return (u * 3) % 1 >= 0.5;
    case "tile":
      return Math.min((u * 2) % 1, (v * 2) % 1) < 0.035;
    case "checker":
      return u < 0.5 !== v < 0.5;
    case "trellis":
      return (
        Math.min(Math.abs(u + v - Math.round(u + v)), Math.abs(u - v - Math.round(u - v))) < 0.025
      );
    case "hatch":
      return ((u + v) * 4) % 1 >= 0.82;
    default:
      return false;
  }
}

function landscape(tint: THREE.Color) {
  const cream = new THREE.Color(0xf4dcba);
  const dark = tint.clone().multiplyScalar(0.52);
  const mist = tint.clone().lerp(cream.clone().convertLinearToSRGB(), 0.5);
  const toHex = (color: THREE.Color) => color.getHex(THREE.LinearSRGBColorSpace);
  const [ink, far, near] = [tint, mist, dark].map(toHex);
  return (x: number, y: number) => {
    const margin = Math.min(x, 1 - x, y, 1 - y);
    if (margin < 0.036) return 0x4b3022;
    if (margin < 0.047) return 0xc59d5e;
    if (margin < 0.105) return 0xfaf4e2;
    if (y > 0.74 - 0.09 * Math.sin(x * 6 + 1)) return near;
    if (y > 0.59 + 0.07 * Math.sin(x * 8)) return ink;
    if (y > 0.39 + 0.06 * Math.sin(x * 12 + 2)) return far;
    if ((x - 0.65) ** 2 + (y - 0.29) ** 2 < 0.009) return 0xce643a;
    return 0xf4dcba;
  };
}

function texture(item: Surface) {
  const size = 192;
  const pixels = new Uint8Array(size * size * 4);
  const artwork = item.kind === "art";
  const print = landscape(new THREE.Color(item.color).convertLinearToSRGB());
  const base = Number.parseInt(item.color.slice(1), 16);
  const second = Number.parseInt((item.accent ?? item.color).slice(1), 16);
  for (let i = 0; i < size * size; i++) {
    const u = ((i % size) + 0.5) / size;
    const v = (Math.floor(i / size) + 0.5) / size;
    const rgb = artwork ? print(u, 1 - v) : accentAt(item.pattern ?? "", u, v) ? second : base;
    pixels[i * 4] = (rgb >> 16) & 255;
    pixels[i * 4 + 1] = (rgb >> 8) & 255;
    pixels[i * 4 + 2] = rgb & 255;
    pixels[i * 4 + 3] = 255;
  }
  const map = new THREE.DataTexture(pixels, size, size);
  if (!artwork) map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  map.magFilter = THREE.LinearFilter;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.generateMipmaps = true;
  map.needsUpdate = true;
  return map;
}

function project(item: Surface, room: RoomDto, { x, y, z, w, h, d }: Dimensions) {
  const geometry = new THREE.BoxGeometry(1, 1, 1);
  const { position, uv } = geometry.attributes;
  const floor = item.side === "floor";
  const alongX = floor || item.side === "north" || item.side === "south";
  for (let i = 0; i < position.count; i++) {
    const a = position.getX(i),
      b = position.getY(i),
      c = position.getZ(i);
    if (item.kind === "art") {
      uv.setXY(i, 0.5 + (alongX ? a : c), 0.5 + b);
    } else {
      const u = alongX ? x - room.x + a * w : z - room.y + c * d;
      const v = floor ? z - room.y + c * d : y + b * h;
      uv.setXY(i, u / 600, v / 600);
    }
  }
  return geometry;
}

export function furnishings() {
  const shapes = {
    box: new THREE.BoxGeometry(1, 1, 1),
    oval: new THREE.SphereGeometry(0.5, 24, 16),
    cylinder: new THREE.CylinderGeometry(0.5, 0.5, 1, 32),
  };
  const sections: THREE.BufferGeometry[] = [];
  const palette = new Map<string, THREE.MeshStandardMaterial>();
  function mesh(color: string, room: RoomDto, bounds: Dimensions, treatment?: Treatment) {
    const item = typeof treatment === "object" ? treatment : undefined;
    const key = [item?.kind, item?.pattern, color, item?.accent].join("/");
    let material = palette.get(key);
    if (!material) {
      material = new THREE.MeshStandardMaterial(
        item ? { map: texture(item), roughness: 0.8 } : { color, roughness: 0.8 }
      );
      palette.set(key, material);
    }
    const surface = item
      ? project(item, room, bounds)
      : shapes[typeof treatment === "string" ? treatment : "box"];
    if (item) sections.push(surface);
    return new THREE.Mesh(surface, material);
  }
  function dispose() {
    for (const shape of [...Object.values(shapes), ...sections]) shape.dispose();
    for (const material of palette.values()) {
      material.map?.dispose();
      material.dispose();
    }
  }
  return { mesh, dispose };
}
