import { cameras, connections, move, preset, roomAt } from "@study/geometry";
import { interior } from "@study/interior";
import { createMap } from "@study/map";
import * as THREE from "three";

const element = (id) => document.getElementById(id);
const canvas = document.querySelector("canvas");
const dialog = document.querySelector("dialog");
const locationName = document.querySelector("h1");
const map = createMap(element("map"));
const sceneCamera = new THREE.PerspectiveCamera(67, 1, 0.025, 20);
const { scene, bath } = interior();
const keys = new Set();
let pose = preset("Living");
let walking = true;
let active;
let markers = [];
let look;
let joystick;
let test;

function button(label, action) {
  const node = document.createElement("button");
  node.type = "button";
  node.disabled = Boolean(test);
  node.textContent = label;
  node.onclick = action;
  return node;
}
const entries = Object.keys(cameras);
const jumps = entries.map((name, index) => {
  const jump = button("", () => {
    pose = preset(name);
    draw();
  });
  const label = document.createElement("span");
  label.textContent = name;
  const key = document.createElement("kbd");
  key.textContent = String(index + 1);
  jump.append(key, label);
  element("rooms").append(jump);
  return jump;
});

function roomChanged(name) {
  active = name;
  locationName.textContent = name;
  jumps.forEach((node, index) => {
    node.setAttribute("aria-current", String(entries[index] === name));
  });
  const links = element("links");
  links.replaceChildren("Doors");
  const portals = element("portals");
  portals.replaceChildren();
  markers = connections(name).map(({ door, destination }) => {
    const cross = () => {
      if (test) return;
      pose = { x: destination.x, z: destination.z, yaw: destination.yaw, pitch: -0.17 };
      draw();
    };
    const portal = button(`${destination.name} ↗`, cross);
    links.append(button(destination.name, cross));
    portals.append(portal);
    return { portal, anchor: new THREE.Vector3(door.x, 1.43, door.z) };
  });
}

const point = new THREE.Vector3();
function draw() {
  const room = roomAt(pose);
  if (room !== active) roomChanged(room);
  sceneCamera.position.set(pose.x, 1.6, pose.z);
  sceneCamera.rotation.set(pose.pitch, -pose.yaw, 0, "YXZ");
  renderer.render(scene, sceneCamera);
  map(pose, room);
  for (const { portal, anchor } of markers) {
    point.copy(anchor).project(sceneCamera);
    portal.hidden =
      point.z > 1 || point.z < -1 || Math.abs(point.x) > 0.74 || Math.abs(point.y) > 0.68;
    portal.style.left = `${(1 + point.x) * 50}%`;
    portal.style.top = `${(1 - point.y) * 50}%`;
  }
}

function resize() {
  const { clientWidth: width, clientHeight: height } = canvas;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5, 1450 / width));
  renderer.setSize(width, height, false);
  sceneCamera.aspect = width / height;
  sceneCamera.fov = width < height ? 79 : 67;
  sceneCamera.updateProjectionMatrix();
  draw();
}
function resetInputs() {
  keys.clear();
  joystick = undefined;
  look = undefined;
  element("joystick").firstElementChild.style.transform = "";
}
function mode(enabled) {
  walking = enabled;
  resetInputs();
  if (!enabled) pose = preset(roomAt(pose));
  element("stage").dataset.walking = String(enabled);
  element("walk").setAttribute("aria-pressed", String(enabled));
  element("jump").setAttribute("aria-pressed", String(!enabled));
  element("portals").hidden = !enabled;
  element("links").hidden = !enabled;
  const touch = window.matchMedia("(pointer:coarse),(max-width:760px)").matches;
  element("hint").textContent = enabled
    ? `Drag to look. ${touch ? "Use the joystick" : "Use W A S D"} to move, or tap a door label to cross.`
    : "Select any room to jump directly to its fixed camera.";
  draw();
}
function tint(clay) {
  element("sage").setAttribute("aria-pressed", String(!clay));
  element("clay").setAttribute("aria-pressed", String(clay));
  bath.color.set(clay ? "#b65e44" : "#92a080");
  draw();
}
function sheet(title) {
  resetInputs();
  element("heading").textContent = title;
  element("guide").hidden = title !== "Controls";
  element("result").hidden = title === "Controls";
  dialog.showModal();
}
function snapshot() {
  draw();
  const link = document.createElement("a");
  link.download = `chisel-${active.toLowerCase().replace(" ", "-")}.png`;
  link.href = canvas.toDataURL();
  link.click();
}

function tilt(delta) {
  pose.pitch = THREE.MathUtils.clamp(pose.pitch + delta, -1.15, 1.1);
}
function pointer(target, start, drag, stop) {
  let current;
  target.addEventListener("pointerdown", (event) => {
    if (!walking || test || current !== undefined || event.button !== 0) return;
    target.setPointerCapture(event.pointerId);
    current = event.pointerId;
    start(event);
  });
  target.addEventListener("pointermove", (event) => {
    if (current === event.pointerId && walking && !test) drag(event);
  });
  target.addEventListener("lostpointercapture", (event) => {
    if (current === event.pointerId) {
      stop();
      current = undefined;
    }
  });
}
function steer(event) {
  const pad = element("joystick");
  const rect = pad.getBoundingClientRect();
  const x = event.clientX - (rect.left + rect.width / 2);
  const y = event.clientY - (rect.top + rect.height / 2);
  const scale = Math.max(32, Math.hypot(x, y));
  joystick = { x: x / scale, y: y / scale };
  pad.firstElementChild.style.transform = `translate(${32 * joystick.x}px,${32 * joystick.y}px)`;
}
const moves = ["w", "a", "s", "d", "arrowleft", "arrowright", "arrowup", "arrowdown"];
function keyboard(event) {
  const key = event.key.toLowerCase();
  if (test && key === "escape") {
    finish(false);
    return;
  }
  if (dialog.open || test || event.altKey || event.metaKey || event.ctrlKey) return;
  if (key === "r") {
    pose = preset(active);
    draw();
  }
  if (entries[Number(key) - 1]) jumps[Number(key) - 1].click();
  if (!walking || !moves.includes(key)) return;
  event.preventDefault();
  keys.add(key);
}
function movement(seconds) {
  const held = (key) => Number(keys.has(key));
  pose.yaw += (held("arrowright") - held("arrowleft")) * seconds * 1.9;
  tilt((held("arrowup") - held("arrowdown")) * seconds * 1.5);
  const side = held("d") - held("a") + (joystick?.x ?? 0);
  const ahead = held("w") - held("s") - (joystick?.y ?? 0);
  const step = (seconds * 1.45) / Math.max(1, Math.hypot(side, ahead));
  const sin = Math.sin(pose.yaw),
    cos = Math.cos(pose.yaw);
  move(pose, (cos * side + sin * ahead) * step, (sin * side - cos * ahead) * step);
  draw();
}

// Follow a fixed path through all three interior doors. Use elapsed time so a
// slower renderer doesn't accidentally measure a shorter walk.
const route = [
  cameras.Living.slice(0, 2),
  [3.6, 4.3],
  [3.6, 2.4],
  [3.6, 4.3],
  [1.75, 4.3],
  [1.75, 1.38],
];
const segments = route.slice(1).map(([x, z], i) => {
  const [a, b] = route[i];
  return { a, b, dx: x - a, dz: z - b, duration: Math.hypot(x - a, z - b) / 1.45 };
});
function run() {
  if (test) {
    finish(false);
    return;
  }
  test = { pose, walking, times: [], start: undefined, visits: new Set() };
  pose = preset("Living");
  mode(true);
  element("measure").textContent = "Stop Test";
  element("stage").dataset.running = "true";
  for (const node of document.querySelectorAll("button")) node.disabled = node.id !== "measure";
  element("notice").hidden = false;
  element("notice").textContent = "Measuring movement…";
}
function sample(now) {
  test.start ??= now;
  test.times.push(now);
  let progress = (now - test.start) / 1000;
  let previous = cameras.Living[2];
  for (const { a, b, dx, dz, duration } of segments) {
    const target = Math.atan2(dx, -dz);
    if (progress > duration) {
      progress -= duration;
      previous = target;
      continue;
    }
    const fraction = progress / duration;
    move(pose, a + dx * fraction - pose.x, b + dz * fraction - pose.z);
    const turn = target - previous;
    pose.yaw = previous + Math.atan2(Math.sin(turn), Math.cos(turn)) * Math.min(1, progress / 0.36);
    draw();
    test.visits.add(active);
    return;
  }
  finish(true);
}
function finish(complete) {
  const { times, visits, pose: original, walking: previous } = test;
  test = undefined;
  element("stage").dataset.running = "false";
  for (const node of document.querySelectorAll("button")) node.disabled = false;
  element("measure").textContent = "Run Frame Test";
  element("notice").hidden = true;
  pose = original;
  mode(previous);
  if (!complete) return;
  const intervals = times
    .slice(1)
    .map((value, index) => value - times[index])
    .sort((a, b) => a - b);
  const seconds = (times.at(-1) - times[0]) / 1000;
  const stats = document.createElement("p");
  const limits = document.createElement("p");
  stats.textContent = `${(intervals.length / seconds).toFixed(1)} fps · ${intervals.length} intervals in ${seconds.toFixed(2)} s · 95th percentile ${intervals[Math.ceil(intervals.length * 0.95) - 1].toFixed(1)} ms.`;
  limits.textContent = `${visits.size} of 4 rooms visited. Drawing buffer ${canvas.width} × ${canvas.height}. This measures browser animation callbacks. Actual display performance and room-finding time need separate testing.`;
  element("result").replaceChildren(stats, limits);
  sheet("Frame Test");
}

function start() {
  element("walk").onclick = () => mode(true);
  element("jump").onclick = () => mode(false);
  element("sage").onclick = () => tint(false);
  element("clay").onclick = () => tint(true);
  element("photo").onclick = snapshot;
  element("help").onclick = () => sheet("Controls");
  element("close").onclick = () => dialog.close();
  element("measure").onclick = run;
  pointer(
    canvas,
    (event) => {
      look = event;
    },
    (event) => {
      if (!look) return;
      pose.yaw -= (event.clientX - look.clientX) * 0.006;
      tilt((event.clientY - look.clientY) * 0.005);
      look = event;
      draw();
    },
    () => {
      look = undefined;
    }
  );
  pointer(element("joystick"), steer, steer, () => {
    joystick = undefined;
    element("joystick").firstElementChild.style.transform = "";
  });
  window.addEventListener("keydown", keyboard);
  window.addEventListener("keyup", (event) => keys.delete(event.key.toLowerCase()));
  window.addEventListener("blur", () => {
    resetInputs();
    if (test) finish(false);
  });
  new ResizeObserver(resize).observe(canvas);
  mode(true);
  resize();
  let last = performance.now();
  function frame(now) {
    if (test) sample(now);
    else if (keys.size || joystick) movement(Math.min(0.1, (now - last) / 1000));
    last = now;
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}

const context = canvas.getContext("webgl2", { antialias: false });
const renderer = context ? new THREE.WebGLRenderer({ canvas, context, antialias: false }) : null;
if (renderer) start();
else {
  element("unavailable").hidden = false;
  for (const node of document.querySelectorAll("button")) node.disabled = true;
}
