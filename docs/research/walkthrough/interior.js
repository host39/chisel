import { obstacles, walls } from "@study/geometry";
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";

function paintOak(brush, random) {
  for (let row = 0; row < 8; row++) {
    for (let board = -1; board < 2; board++) {
      const x = board * 512 + ((row * 151) % 512);
      brush.fillStyle = `hsl(32 40% ${63 + random() * 11}%)`;
      brush.fillRect(x, row * 64, 512, 64);
      brush.strokeStyle = "#61432670";
      brush.strokeRect(x, row * 64, 512, 64);
      for (let i = 0; i < 85; i++) {
        brush.fillStyle = random() > 0.5 ? "#fff1c724" : "#70280713";
        brush.fillRect(
          x + random() * 384,
          row * 64 + random() * 64,
          random() * 128,
          random() * 1.7
        );
      }
    }
  }
}

function paintArt(brush) {
  brush.fillStyle = "#ede3d2";
  brush.fillRect(0, 0, 512, 512);
  brush.fillStyle = "#b45832";
  brush.beginPath();
  brush.ellipse(340, 200, 112, 112, 0, 0, Math.PI * 2);
  brush.fill();
  brush.fillStyle = "#847961";
  brush.beginPath();
  brush.moveTo(0, 197);
  brush.quadraticCurveTo(180, 172, 510, 490);
  brush.lineTo(0, 512);
  brush.fill();
  brush.fillStyle = "#34463d";
  brush.beginPath();
  brush.moveTo(512, 262);
  brush.quadraticCurveTo(250, 230, 0, 512);
  brush.lineTo(512, 512);
  brush.fill();
}

function paintStone(brush, random) {
  brush.fillStyle = "#bfb7ac";
  brush.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 4; i++)
    for (let j = 0; j < 4; j++) {
      brush.fillStyle = `hsl(35 15% ${80 + random() * 5}%)`;
      brush.fillRect(i * 128 + 1, j * 128 + 1, 126, 126);
    }
  for (let i = 0; i < 14000; i++) {
    brush.fillStyle = random() < 0.5 ? "#36302418" : "#ffffff34";
    brush.fillRect(512 * random(), 512 * random(), 1.7, 1.7);
  }
}

function pattern(paint) {
  const tile = document.createElement("canvas");
  tile.width = tile.height = 512;
  const brush = tile.getContext("2d");
  let seed = 147;
  const random = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  paint(brush, random);
  const texture = new THREE.CanvasTexture(tile);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.anisotropy = 4;
  return texture;
}

const wood = "#875d41";
const trim = "#4d4237";
const brass = "#af7c37";

function jambs({ x, z, width, depth, horizontal }, box, top) {
  for (const sign of [-1, 1]) {
    const offset = (sign * ((horizontal ? width : depth) - 0.06)) / 2;
    box(
      x + (horizontal ? offset : 0),
      top / 2,
      z + (horizontal ? 0 : offset),
      horizontal ? 0.06 : 0.14,
      top,
      horizontal ? 0.14 : 0.06,
      wood
    );
  }
}

function windowView({ x, z, width, depth, horizontal }, scene, soft, base, top) {
  // The exterior is illustrative. Bright sky and tree canopy sit behind each window.
  const pane = new THREE.Mesh(
    new THREE.BoxGeometry(width, top - base, depth),
    new THREE.MeshBasicMaterial({ color: "#e5f1ee" })
  );
  pane.position.set(x + (horizontal ? 0 : 0.1), (base + top) / 2, z - (horizontal ? 0.1 : 0));
  scene.add(pane);
  for (let i = 0; i < 7; i++) {
    const offset = ((horizontal ? width : depth) * (i - 3)) / 8;
    soft(
      x + (horizontal ? offset : 0.06),
      base + 0.1 + Math.sin(i * 1.7) * 0.15,
      z + (horizontal ? -0.06 : offset),
      horizontal ? 0.42 : 0.04,
      0.6,
      horizontal ? 0.04 : 0.42,
      i % 2 ? "#aab88a" : "#7f9967"
    );
  }
}

function wall(part, scene, box, soft) {
  const { x, z, width, depth, kind, horizontal } = part;
  const fill = (y, height, color, extra = 0) =>
    box(x, y, z, width + (horizontal ? 0 : extra), height, depth + (horizontal ? extra : 0), color);
  if (kind === "wall") {
    fill(1.35, 2.7, "#f4ecdf");
    fill(0.05, 0.1, "#d4c6b3", 0.015);
    return;
  }
  const window = kind === "window";
  const top = window ? 2.36 : 2.17;
  const base = window ? (x < 2 ? 1.19 : 0.76) : 0;
  fill((top + 2.7) / 2, 2.7 - top, "#f4ecdf");
  fill(top, 0.065, wood, 0.04);
  jambs(part, box, top);
  if (window) {
    fill(base / 2, base, "#f4ecdf");
    fill(base, 0.055, "#e4d6c6", 0.1);
    box(x, (base + top) / 2, z, 0.05, top - base, 0.05, trim);
    fill(top - 0.36, 0.035, trim, -0.04);
    windowView(part, scene, soft, base, top);
  } else if (z === 5.7) {
    fill(1.08, 2.16, wood, -0.04);
    box(4.86, 1, 5.62, 0.12, 0.04, 0.05, brass);
  }
}

export function interior() {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0xe5eff2);
  const shapes = {
    pad: new RoundedBoxGeometry(1, 1, 1, 2, 0.19),
    box: new THREE.BoxGeometry(),
    round: new THREE.CylinderGeometry(0.5, 0.5, 1, 24),
    soft: new THREE.SphereGeometry(0.5, 18, 12),
  };
  const groups = { pad: [], box: [], soft: [], round: [] };
  const add =
    (kind) =>
    (x, y, z, w, h, d, color, yaw = 0, tilt = 0) => {
      groups[kind].push({ x, y, z, w, h, d, color, yaw, tilt });
    };
  const pad = add("pad"),
    box = add("box"),
    soft = add("soft"),
    round = add("round");
  function solid(x, y, z, w, h, d, color) {
    box(x, y, z, w, h, d, color);
    obstacles.push({ x, z, width: w, depth: d });
  }
  function plane(x, y, z, width, height, material, yaw = 0, horizontal = false) {
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, height), material);
    mesh.position.set(x, y, z);
    mesh.rotation.set(horizontal ? -Math.PI / 2 : 0, yaw, 0);
    scene.add(mesh);
    return mesh;
  }
  const linen = "#eee2cf",
    leaf = "#4f7042";
  const oak = pattern(paintOak),
    stone = pattern(paintStone);
  oak.repeat.set(3.2, 3.8);
  stone.repeat.set(2, 2);
  plane(3.6, 0, 2.9, 7, 5.6, new THREE.MeshLambertMaterial({ map: oak }), 0, true);
  plane(1.4, 0.004, 1.55, 2.6, 2.9, new THREE.MeshLambertMaterial({ map: stone }), 0, true);
  box(3.6, 2.75, 2.9, 7, 0.1, 5.6, "#fff8e9");
  const bath = new THREE.MeshLambertMaterial({ color: "#92a080" });
  plane(2.648, 1.35, 1.55, 2.8, 2.69, bath, -Math.PI / 2);
  for (const part of walls) wall(part, scene, box, soft);
  function plant(x, y, z, size) {
    round(x, y + size * 0.18, z, size * 0.42, size * 0.36, size * 0.42, "#b96a48");
    for (let i = 0; i < 10; i++) {
      const a = i * 2.4;
      soft(
        x + Math.sin(a) * size * 0.16,
        y + size * (0.6 + 0.1 * Math.sin(i)),
        z + Math.cos(a) * size * 0.16,
        size * 0.16,
        size * 0.67,
        size * 0.11,
        i % 2 ? leaf : "#739052",
        i,
        -0.7
      );
    }
  }
  function art(x, y, z, w, h, yaw = 0) {
    box(x, y, z, w + 0.06, h + 0.06, 0.03, trim, yaw);
    plane(
      x + Math.sin(yaw) * 0.02,
      y,
      z + Math.cos(yaw) * 0.02,
      w,
      h,
      new THREE.MeshBasicMaterial({ map: pattern(paintArt) }),
      yaw
    );
  }

  // Living room, oriented toward the east window.
  box(5.58, 0.015, 4.42, 2.7, 0.025, 1.92, "#d5bb94");
  for (let i = 0; i < 7; i++) box(5.58, 0.03, 3.62 + i * 0.26, 2.64, 0.006, 0.012, "#ae8b63");
  solid(5.46, 0.24, 3.59, 2.29, 0.34, 0.82, "#96846b");
  box(5.46, 0.55, 3.27, 2.29, 0.72, 0.19, "#a99479");
  for (let i = 0; i < 3; i++) {
    pad(4.81 + i * 0.65, 0.47, 3.66, 0.643, 0.15, 0.65, "#cabba7");
    pad(4.81 + i * 0.65, 0.77, 3.45, 0.644, 0.62, 0.31, "#c6b6a1");
  }
  for (const sign of [-1, 1]) {
    box(5.46 + sign * 1.06, 0.53, 3.59, 0.18, 0.35, 0.82, "#a89882");
    pad(
      5.46 + sign * 0.71,
      0.76,
      3.66,
      0.46,
      0.54,
      0.25,
      sign > 0 ? "#9c5037" : "#63715f",
      0,
      0.45 * sign
    );
  }
  art(5.46, 1.73, 3.08, 1.25, 0.84);
  round(5.53, 0.39, 4.67, 0.88, 0.075, 0.88, wood);
  round(5.53, 0.21, 4.67, 0.34, 0.41, 0.34, trim);
  obstacles.push({ x: 5.53, z: 4.67, width: 0.77, depth: 0.77 });
  box(5.38, 0.45, 4.61, 0.26, 0.04, 0.18, linen, 0.3);
  plant(5.69, 0.43, 4.68, 0.3);
  plant(6.75, 0, 3.41, 1.45);
  solid(6.01, 0.31, 5.4, 1.53, 0.54, 0.39, wood);

  // Bedroom, with the headboard against the east wall.
  solid(6.0, 0.22, 1.55, 2, 0.34, 1.57, wood);
  box(6.95, 0.64, 1.55, 0.13, 1.22, 1.85, "#7f563a");
  pad(5.95, 0.48, 1.55, 1.97, 0.23, 1.57, "#e6daca");
  pad(5.68, 0.6, 1.55, 1.51, 0.14, 1.62, linen);
  pad(5.29, 0.69, 1.55, 0.43, 0.075, 1.65, "#ad5d41");
  for (const sign of [-1, 1]) {
    pad(6.65, 0.71, 1.55 + sign * 0.39, 0.56, 0.27, 0.68, "#fff5df");
    solid(6.72, 0.24, 1.55 + sign * 1.13, 0.53, 0.45, 0.39, wood);
    round(6.72, 0.59, 1.55 + sign * 1.13, 0.035, 0.28, 0.035, brass);
    round(6.72, 0.78, 1.55 + sign * 1.13, 0.27, 0.23, 0.27, linen);
  }
  art(7.025, 1.84, 1.55, 0.82, 0.77, -Math.PI / 2);
  solid(3.03, 1.18, 0.97, 0.55, 2.36, 1.6, "#a29176");
  for (let i = 0; i < 3; i++) box(3.32, 1.18, 0.45 + i * 0.52, 0.04, 2.29, 0.51, "#c9b393");

  // Kitchen counters and cabinetry.
  solid(0.46, 0.43, 4.35, 0.61, 0.86, 2.59, wood);
  solid(1.69, 0.43, 5.34, 1.86, 0.86, 0.61, wood);
  box(0.46, 0.89, 4.35, 0.66, 0.07, 2.6, "#eee2cb");
  box(1.69, 0.89, 5.34, 1.86, 0.07, 0.66, "#eee2cb");
  for (let i = 0; i < 4; i++) {
    box(0.774, 0.45, 3.32 + i * 0.536, 0.035, 0.76, 0.53, "#74816a");
    box(0.797, 0.73, 3.32 + i * 0.536, 0.02, 0.026, 0.18, brass);
    box(0.38, 1.95, 3.32 + i * 0.536, 0.42, 0.8, 0.531, "#c99867");
  }
  for (let i = 0; i < 3; i++) {
    box(1.08 + i * 0.61, 0.45, 5.02, 0.599, 0.76, 0.03, "#74816a");
    box(1.08 + i * 0.61, 0.73, 4.99, 0.18, 0.026, 0.02, brass);
    box(1.07 + i * 0.61, 1.56, 5.51, 0.61, 0.045, 0.27, wood);
    round(1.07 + i * 0.61, 1.69, 5.49, 0.15, 0.22, 0.15, "#789187");
    round(1.07 + i * 0.61, 1.82, 5.49, 0.16, 0.04, 0.16, wood);
  }
  box(0.48, 0.934, 4.21, 0.48, 0.02, 0.73, "#3d3c36");
  round(0.52, 1.01, 4.3, 0.25, 0.16, 0.25, "#b4784e");
  round(0.52, 1.1, 4.3, 0.26, 0.02, 0.26, trim);
  round(0.52, 1.13, 4.3, 0.065, 0.04, 0.065, wood);
  box(0.52, 1.04, 4.09, 0.05, 0.03, 0.25, trim);
  box(1.47, 0.928, 5.31, 0.63, 0.01, 0.42, "#727571");
  box(1.47, 0.935, 5.31, 0.55, 0.01, 0.35, "#53514c");
  round(1.47, 1.07, 5.58, 0.03, 0.3, 0.03, brass);
  box(1.47, 1.21, 5.46, 0.03, 0.03, 0.25, brass);
  round(1.47, 1.18, 5.34, 0.03, 0.08, 0.03, brass);
  plant(0.62, 0.93, 5.32, 0.48);

  // Guest bath. The source basin measures 576 × 454 mm, with a 518 × 292 mm bowl.
  solid(1.4, 0.46, 0.51, 1.53, 0.67, 0.67, wood);
  box(1.4, 0.81, 0.51, 1.6, 0.06, 0.69, "#e2d7c7");
  for (let i = 0; i < 3; i++) {
    box(0.9 + i * 0.5, 0.45, 0.855, 0.49, 0.59, 0.03, "#b4845a");
    box(0.9 + i * 0.5, 0.68, 0.886, 0.19, 0.025, 0.02, brass);
  }
  round(1.4, 0.844, 0.52, 0.576, 0.018, 0.454, "#ffffff");
  round(1.4, 0.854, 0.52, 0.518, 0.005, 0.292, "#bcbdb7");
  round(1.4, 0.957, 0.26, 0.028, 0.23, 0.028, brass);
  box(1.4, 1.07, 0.35, 0.029, 0.035, 0.19, brass);
  round(1.4, 1.04, 0.444, 0.029, 0.064, 0.029, brass);
  plant(0.86, 0.84, 0.42, 0.38);
  box(2.6, 1.42, 1.35, 0.06, 0.035, 0.84, brass);
  box(2.56, 1.1, 1.35, 0.04, 0.63, 0.54, linen);
  solid(0.44, 0.35, 1.94, 0.48, 0.63, 0.76, "#efebe4");
  soft(0.67, 0.4, 1.94, 0.66, 0.23, 0.49, "#fffdf5");
  obstacles.push({ x: 0.67, z: 1.94, width: 0.66, depth: 0.49 });

  // Soft contact at the floor without a per-frame shadow pass.
  const tile = document.createElement("canvas");
  tile.width = tile.height = 128;
  const brush = tile.getContext("2d");
  const shade = brush.createRadialGradient(64, 64, 0, 64, 64, 64);
  shade.addColorStop(0, "#311b0d99");
  shade.addColorStop(0.57, "#311b0d60");
  shade.addColorStop(1, "#311b0d00");
  brush.fillStyle = shade;
  brush.fillRect(0, 0, 128, 128);
  const contact = new THREE.MeshBasicMaterial({
    map: new THREE.CanvasTexture(tile),
    transparent: true,
    depthWrite: false,
  });
  for (const object of obstacles.filter((part) => !part.kind)) {
    plane(object.x, 0.034, object.z, object.width * 1.52, object.depth * 1.53, contact, 0, true);
  }

  const material = new THREE.MeshLambertMaterial();
  const helper = new THREE.Object3D();
  for (const [kind, instances] of Object.entries(groups)) {
    const mesh = new THREE.InstancedMesh(shapes[kind], material, instances.length);
    instances.forEach(({ x, y, z, w, h, d, color, yaw, tilt }, index) => {
      helper.position.set(x, y, z);
      helper.scale.set(w, h, d);
      helper.rotation.set(0, yaw, tilt);
      helper.updateMatrix();
      mesh.setMatrixAt(index, helper.matrix);
      mesh.setColorAt(index, new THREE.Color(color));
    });
    scene.add(mesh);
  }
  scene.add(new THREE.HemisphereLight(0xfffaf3, 0xf6e8df, 1.94));
  const light = new THREE.DirectionalLight(0xffeed9, 1.9);
  light.position.set(-5, 9, 3);
  scene.add(light);
  return { scene, bath };
}
