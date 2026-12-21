import type { ChangeDto, RoomDto } from "@chisel/contracts";
import { Icon } from "@web/components/Studio";
import type { RoomCamera } from "@web/routes/home/Compare";
import { decoration } from "@web/routes/home/decor";
import { furnishings, type Treatment } from "@web/routes/home/materials";
import { useEffect, useEffectEvent, useRef, useState } from "react";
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
  room: number,
  treatment?: Treatment
) => void;
const sides = ["north", "east", "south", "west"];
function wall(
  room: RoomDto,
  index: number,
  side: string,
  box: Box,
  height: number,
  finish?: ChangeDto
) {
  const plaster = finish?.color ?? "#f4efe6";
  const horizontal = side === "north" || side === "south";
  const length = horizontal ? room.width : room.depth;
  const edge = horizontal
    ? room.y + (side === "south" ? room.depth - 32 : 32)
    : room.x + (side === "east" ? room.width - 32 : 32);
  const segment = (
    from: number,
    to: number,
    bottom: number,
    top: number,
    color: string,
    treatment?: Treatment
  ) => {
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
      index,
      treatment
    );
  };

  const solid = (from: number, to: number, bottom: number, top: number) => {
    if (bottom >= top) return;
    segment(from, to, bottom, top, plaster, finish?.pattern ? finish : undefined);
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
    tint: string,
    treatment?: Treatment
  ) => {
    const x = horizontal ? along + u : side === "west" ? 64 + v : room.width - 64 - v;
    const y = horizontal ? (side === "north" ? 64 + v : room.depth - 64 - v) : along + u;
    box(
      room.x + x,
      z,
      room.y + y,
      horizontal ? w : d,
      h,
      horizontal ? d : w,
      tint,
      item.room,
      treatment
    );
  };
  if (decoration(item, piece)) return;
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
  } else if (item.kind === "bed") {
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
    piece(0, depth / 2, height / 2, width, depth, height, color);
  }
}
function build(rooms: RoomDto[], changes: ChangeDto[], selected: number, box: Box) {
  rooms.forEach((room, index) => {
    const { x, y, width, depth } = room;
    const items = changes.filter((c) => c.room === index);
    const finish = (side: string) => items.find((c) => c.kind === "finish" && c.side === side);
    const floor = finish("floor");
    const color = room.confidence < 65 ? "#e6b866" : selected === index ? "#e3bd92" : "#e6dac7";
    box(
      x + width / 2,
      -65,
      y + depth / 2,
      width,
      130,
      depth,
      floor?.color ?? color,
      index,
      floor?.pattern ? floor : undefined
    );
    for (const side of sides)
      wall(room, index, side, box, selected >= 0 ? 1750 : 920, finish(side));
    for (const item of items.filter((i) => i.kind !== "finish")) fixture(room, item, box);
  });
}
// Use the same dimensions and wall-relative offsets as the model.
function anchor(room: RoomDto, change: ChangeDto) {
  const horizontal = change.side === "north" || change.side === "south";
  if (change.side === "floor")
    return new THREE.Vector3(
      (room.x + room.width / 2) / 1000,
      0.65,
      (room.y + room.depth / 2) / 1000
    );
  const length = horizontal ? room.width : room.depth;
  const along = change.kind === "finish" ? length / 2 : change.offset + change.width / 2;
  const inset = 64 + change.depth / 2;
  const x = horizontal ? along : change.side === "west" ? inset : room.width - inset;
  const y = !horizontal ? along : change.side === "north" ? inset : room.depth - inset;
  return new THREE.Vector3(
    (room.x + x) / 1000,
    change.kind === "art" ? 1.4 : Math.max(0.65, change.height / 1000),
    (room.y + y) / 1000
  );
}
// Match apps/api/src/helpers/preview.rs::camera. The camera sits behind
// the room center at half the 2.7 m room height plus 100 mm.
function cameraAnchor(room: RoomDto, facing: string) {
  const dx = Number(facing === "west") - Number(facing === "east");
  const dz = Number(facing === "north") - Number(facing === "south");
  return new THREE.Vector3(
    (room.x + room.width * (0.5 + 0.43 * dx)) / 1000,
    1.45,
    (room.y + room.depth * (0.5 + 0.43 * dz)) / 1000
  );
}

type Marker = { anchor: THREE.Vector3; element?: HTMLElement | null };
function projectPins(markers: Marker[], camera: THREE.Camera, target: HTMLCanvasElement) {
  const width = target.clientWidth,
    height = target.clientHeight;
  const occupied: { x: number; y: number }[] = [];
  const point = new THREE.Vector3();
  for (const { anchor, element } of markers) {
    if (!element) continue;
    point.copy(anchor).project(camera);
    const x = ((point.x + 1) * width) / 2;
    const y = ((1 - point.y) * height) / 2;
    // Keep the camera exactly at the projection. Fan out colliding item pins
    // by one pin width, leaving crowded items accessible on the mood board.
    const spot = pinSpot(x, y, width, height, occupied);
    element.hidden = !spot;
    if (!spot) continue;
    occupied.push(spot);
    element.style.left = `${spot.x}px`;
    element.style.top = `${spot.y}px`;
  }
}

function pinSpot(
  x: number,
  y: number,
  width: number,
  height: number,
  occupied: { x: number; y: number }[]
) {
  if (x < 15 || x > width - 15 || y < 15 || y > height - 15) return;
  for (const [dx, dy] of [
    [0, 0],
    [34, 0],
    [-34, 0],
    [0, -34],
    [0, 34],
    [25, -25],
    [-25, -25],
    [25, 25],
    [-25, 25],
  ]) {
    const left = x + dx,
      top = y + dy;
    if (left < 15 || left > width - 15 || top < 15 || top > height - 15) continue;
    if (occupied.every((p) => Math.hypot(left - p.x, top - p.y) >= 33)) return { x: left, y: top };
  }
}

type Props = {
  previewCamera?: RoomCamera;
  changes: ChangeDto[];
  rooms: RoomDto[];
  selected: number;
  select: (index: number) => void;
};
export default function Scene({ rooms, changes, selected, select, previewCamera }: Props) {
  const pin = useRef<HTMLButtonElement>(null);
  const facing = previewCamera?.side;
  // Changing Facing while the stage is hidden should preserve the user's orbit.
  // ResizeObserver projects the new eye when the stage reappears.
  const scenePins = useEffectEvent((markers: Marker[]) => {
    const room = rooms[selected];
    if (!room || !facing) return markers;
    return [{ anchor: cameraAnchor(room, facing), element: pin.current }, ...markers];
  });
  const labels = useRef<HTMLDivElement>(null);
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
    const materials = furnishings();
    const model = new THREE.Group();
    scene.add(model);
    build(rooms, changes, selected, (x, y, z, w, h, d, color, room, treatment) => {
      const mesh = materials.mesh(color, rooms[room], { x, y, z, w, h, d }, treatment);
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
    const markers: Marker[] = changes.map((change, index) => ({
      anchor: anchor(rooms[change.room], change),
      element: labels.current?.children[index] as HTMLElement | undefined,
    }));
    const draw = () => {
      renderer.render(scene, camera);
      projectPins(scenePins(markers), camera, target);
    };
    controls.addEventListener("change", draw);
    const resize = () => {
      const width = target.clientWidth,
        height = target.clientHeight;
      if (!width || !height) return;
      const aspect = width / height;
      const w = focus ? focus.width / 1000 + 1 : size.x;
      const d = focus ? focus.depth / 1000 + 1 : size.z;
      const extent = Math.max((w + 0.3 * d) / aspect, (d + 0.3 * w) * 0.8 + size.y * 0.62) * 0.53;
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
      materials.dispose();
      light.shadow.dispose();
      renderer.dispose();
    };
  }, [rooms, changes, selected, select]);
  return failed ? (
    <p role="status">3D is unavailable on this device. Use Plan to inspect each room.</p>
  ) : (
    <>
      <canvas
        ref={canvas}
        aria-label="3D home. Drag to orbit and pinch to zoom."
        className="block h-full w-full"
      />
      {previewCamera && rooms[selected] && (
        <button
          hidden
          ref={pin}
          className="map-pin camera-pin"
          type="button"
          title={`Preview ${rooms[selected].name} facing ${facing}`}
          aria-label={`Preview ${rooms[selected].name} facing ${facing}`}
          onClick={previewCamera.show}
        >
          <Icon name="camera" size={16} />
        </button>
      )}
      <div ref={labels}>
        {changes.map((change, i) => (
          <button
            type="button"
            className="map-pin"
            key={`${change.room}-${change.side}-${change.offset}-${change.kind}`}
            aria-label={`Item ${i + 1}, ${change.kind} in ${rooms[change.room].name}`}
            onClick={() => select(change.room)}
          >
            {i + 1}
          </button>
        ))}
      </div>
    </>
  );
}
