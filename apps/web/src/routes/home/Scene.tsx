import type { ChangeDto, RoomDto } from "@chisel/contracts";
import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";

type Box = (
  x: number,
  y: number,
  z: number,
  width: number,
  height: number,
  depth: number,
  color: string,
  room: number
) => void;
const sides = ["north", "east", "south", "west"];
function wall(
  room: RoomDto,
  index: number,
  side: string,
  box: Box,
  height: number,
  plaster: string
) {
  const horizontal = side === "north" || side === "south";
  const length = horizontal ? room.width : room.depth;
  const edge = horizontal
    ? room.y + (side === "south" ? room.depth - 32 : 32)
    : room.x + (side === "east" ? room.width - 32 : 32);
  const segment = (from: number, to: number, bottom: number, top: number, color: string) => {
    if (from >= to || bottom >= top) return;
    const along = (from + to) / 2;
    box(
      horizontal ? room.x + along : edge,
      (top + bottom) / 2,
      horizontal ? edge : room.y + along,
      horizontal ? to - from : 64,
      top - bottom,
      horizontal ? 64 : to - from,
      color,
      index
    );
  };

  const solid = (from: number, to: number, bottom: number, top: number) => {
    if (bottom >= top) return;
    segment(from, to, bottom, top, plaster);
    segment(from, to, top, top + 12, "#4c4845");
  };
  let start = 0;
  const marks = room.openings.filter((o) => o.side === side).sort((a, b) => a.offset - b.offset);
  for (const mark of marks) {
    const end = mark.offset + mark.width;
    solid(start, mark.offset, 0, height);
    if (mark.kind === "window") {
      solid(mark.offset, end, 0, Math.min(720, height));
      segment(mark.offset, end, 720, Math.min(height, 2100), "#b1d5df");
    }
    solid(mark.offset, end, 2100, height);
    start = end;
  }
  solid(start, length, 0, height);
}

function fixture(room: RoomDto, item: ChangeDto, box: Box) {
  const { side, width, depth, offset, height, color } = item;
  const horizontal = side === "north" || side === "south";
  const along = offset + width / 2;
  const piece = (
    u: number,
    v: number,
    z: number,
    w: number,
    d: number,
    h: number,
    tint: string
  ) => {
    const x = horizontal ? along + u : side === "west" ? 64 + v : room.width - 64 - v;
    const y = horizontal ? (side === "north" ? 64 + v : room.depth - 64 - v) : along + u;
    box(room.x + x, z, room.y + y, horizontal ? w : d, h, horizontal ? d : w, tint, item.room);
  };
  if (item.kind === "sink") {
    piece(0, depth / 2, height * 0.42, width * 0.94, depth * 0.94, height * 0.84, "#976d48");
    piece(0, depth / 2, height * 0.88, width, depth, height * 0.08, color);
    piece(0, depth * 0.55, height * 0.93, width * 0.8, depth * 0.62, 10, "#b7b6ac");
    for (const sign of [-1, 1]) {
      piece(
        sign * width * 0.45,
        depth / 2,
        height * 0.96,
        width * 0.1,
        depth,
        height * 0.08,
        color
      );
      piece(
        0,
        depth * (0.5 + sign * 0.44),
        height * 0.96,
        width * 0.81,
        depth * 0.12,
        height * 0.08,
        color
      );
    }
    piece(0, depth * 0.1, height + 90, 26, 26, 210, "#9f9990");
    piece(0, depth * 0.23, height + 185, 26, depth * 0.28, 24, "#9f9990");
  } else if (item.kind === "sofa" || item.kind === "bed") {
    piece(0, depth / 2, height * 0.28, width, depth, height * 0.56, color);
    piece(0, depth * 0.07, height * 0.5, width, depth * 0.14, height, color);
    for (const sign of [-1, 1])
      piece(
        sign * width * 0.225,
        depth * 0.26,
        height * 0.65,
        width * 0.39,
        depth * 0.25,
        height * 0.18,
        "#faf6e9"
      );
  } else if (item.kind === "table") {
    piece(0, depth / 2, height * 0.95, width, depth, height * 0.1, color);
    for (const sign of [-1, 1]) {
      piece(sign * width * 0.4, depth * 0.1, height * 0.45, 45, 45, height * 0.9, color);
      piece(sign * width * 0.4, depth * 0.9, height * 0.45, 45, 45, height * 0.9, color);
    }
  } else {
    piece(0, depth / 2, item.kind === "art" ? 1400 : height / 2, width, depth, height, color);
  }
}
function build(rooms: RoomDto[], changes: ChangeDto[], selected: number, box: Box) {
  rooms.forEach((room, index) => {
    const { x, y, width, depth } = room;
    const items = changes.filter((c) => c.room === index);
    const finish = (side: string) =>
      items.find((c) => c.kind === "finish" && c.side === side)?.color;
    const color = room.confidence < 65 ? "#e6b866" : selected === index ? "#e3bd92" : "#e6dac7";
    box(x + width / 2, -65, y + depth / 2, width, 130, depth, finish("floor") ?? color, index);
    for (const side of sides)
      wall(room, index, side, box, selected >= 0 ? 1750 : 920, finish(side) ?? "#f4efe6");
    for (const item of items.filter((i) => i.kind !== "finish")) fixture(room, item, box);
  });
}
type Props = {
  changes: ChangeDto[];
  rooms: RoomDto[];
  selected: number;
  select: (index: number) => void;
};
export default function Scene({ rooms, changes, selected, select }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const target = canvas.current;
    if (!target) return;
    const context = target.getContext("webgl2", { alpha: true, antialias: true });
    if (!context) {
      setFailed(true);
      return;
    }
    const renderer = new THREE.WebGLRenderer({
      canvas: target,
      context,
      alpha: true,
      antialias: true,
    });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    const scene = new THREE.Scene();
    const geometry = new THREE.BoxGeometry(1, 1, 1);
    const palette = new Map<string, THREE.MeshStandardMaterial>();
    const model = new THREE.Group();
    scene.add(model);
    build(rooms, changes, selected, (x, y, z, w, h, d, color, room) => {
      let material = palette.get(color);
      if (!material) {
        material = new THREE.MeshStandardMaterial({ color, roughness: 0.8 });
        palette.set(color, material);
      }
      const mesh = new THREE.Mesh(geometry, material);
      mesh.position.set(x / 1000, y / 1000, z / 1000);
      mesh.scale.set(w / 1000, h / 1000, d / 1000);
      mesh.userData.room = room;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      model.add(mesh);
    });
    const bounds = new THREE.Box3().setFromObject(model);
    const size = bounds.getSize(new THREE.Vector3());
    const center = bounds.getCenter(new THREE.Vector3());
    const radius = Math.max(2, size.length());
    const light = new THREE.DirectionalLight(0xfff3e4, 2.1);
    light.position.copy(center).add(new THREE.Vector3(-radius, 2 * radius, radius / 2));
    light.target.position.copy(center);
    Object.assign(light.shadow.camera, {
      left: -radius,
      right: radius,
      top: radius,
      bottom: -radius,
      near: 0.1,
      far: radius * 5,
    });
    light.shadow.camera.updateProjectionMatrix();
    light.shadow.mapSize.set(1024, 1024);
    light.shadow.normalBias = 0.018;
    light.castShadow = true;
    scene.add(light, light.target, new THREE.HemisphereLight(0xfff8f2, 0xe4d8c6, 1.8));
    const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.01, radius * 10);
    const focus = rooms[selected];
    if (focus)
      center.set((focus.x + focus.width / 2) / 1000, 0.5, (focus.y + focus.depth / 2) / 1000);
    camera.position.copy(center).add(new THREE.Vector3(-0.3, 1.35, 1).multiplyScalar(radius));
    const controls = new OrbitControls(camera, target);
    controls.target.copy(center);
    controls.maxPolarAngle = Math.PI * 0.46;
    controls.minZoom = 0.45;
    controls.maxZoom = 7;
    controls.update();
    const draw = () => renderer.render(scene, camera);
    controls.addEventListener("change", draw);
    const resize = () => {
      const width = target.clientWidth,
        height = target.clientHeight;
      if (!width || !height) return;
      const aspect = width / height;
      const w = focus ? focus.width / 1000 + 1 : size.x;
      const d = focus ? focus.depth / 1000 + 1 : size.z;
      const extent = Math.max((w + 0.32 * d) / aspect, d + 0.28 * w + size.y) * 0.55;
      Object.assign(camera, {
        left: -extent * aspect,
        right: extent * aspect,
        top: extent,
        bottom: -extent,
      });
      camera.updateProjectionMatrix();
      renderer.setSize(width, height, false);
      draw();
    };
    const observer = new ResizeObserver(resize);
    observer.observe(target);
    resize();
    let start = [0, 0];
    const down = (event: PointerEvent) => {
      start = [event.clientX, event.clientY];
    };
    const pick = (event: PointerEvent) => {
      if (Math.hypot(event.clientX - start[0], event.clientY - start[1]) > 5) return;
      const rect = target.getBoundingClientRect();
      const ray = new THREE.Raycaster();
      ray.setFromCamera(
        new THREE.Vector2(
          ((event.clientX - rect.left) * 2) / rect.width - 1,
          1 - ((event.clientY - rect.top) * 2) / rect.height
        ),
        camera
      );
      const hit = ray.intersectObjects(model.children, false)[0];
      if (hit) select(hit.object.userData.room);
    };
    target.addEventListener("pointerdown", down);
    target.addEventListener("pointerup", pick);
    return () => {
      target.removeEventListener("pointerdown", down);
      target.removeEventListener("pointerup", pick);
      observer.disconnect();
      controls.removeEventListener("change", draw);
      controls.dispose();
      geometry.dispose();
      for (const material of palette.values()) material.dispose();
      light.shadow.dispose();
      renderer.dispose();
    };
  }, [rooms, changes, selected, select]);
  return failed ? (
    <p role="status">3D is unavailable on this device. Use Plan to inspect each room.</p>
  ) : (
    <canvas
      ref={canvas}
      aria-label="3D home. Drag to orbit and pinch to zoom."
      className="block h-[50svh] min-h-72 w-full"
    />
  );
}
