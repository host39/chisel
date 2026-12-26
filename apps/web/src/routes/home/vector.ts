import type { LayoutDto, OpeningDto, RoomDto } from "@chisel/contracts";

import { geometry, type Stroke } from "@web/routes/home/svgGeometry";

type Label = { x: number; y: number; name: string };

// A marked opening may bridge a deliberate break between wall segments.
function merge(parts: Stroke[]) {
  const sorted = parts
    .slice()
    .sort(
      (a, b) => Number(a.horizontal) - Number(b.horizontal) || a.axis - b.axis || a.start - b.start
    );
  const result: Stroke[] = [];
  for (const part of sorted) {
    const last = result.at(-1);
    if (
      last &&
      last.horizontal === part.horizontal &&
      last.axis === part.axis &&
      last.end >= part.start
    ) {
      last.end = Math.max(last.end, part.end);
    } else result.push({ ...part });
  }
  return result;
}

function axes(walls: Stroke[], horizontal: boolean) {
  const values = [
    ...new Set(walls.filter((w) => w.horizontal === horizontal).map((w) => w.axis)),
  ].sort((a, b) => a - b);
  if (values.length < 2 || values.length > 32)
    throw new Error("Use a single-level drawing with continuous wall lines.");
  return values;
}
function boxes(walls: Stroke[]) {
  const xs = axes(walls, false),
    ys = axes(walls, true);
  const spans = (horizontal: boolean, axis: number, a: number, b: number) =>
    walls.some((w) => w.horizontal === horizontal && w.axis === axis && w.start <= a && w.end >= b);
  const result = [];
  for (const [i, x] of xs.entries()) {
    for (const [j, y] of ys.entries()) {
      const right = xs.slice(i + 1).find((axis) => spans(false, axis, y, ys[j + 1]));
      const bottom = ys.slice(j + 1).find((axis) => spans(true, axis, x, xs[i + 1]));
      if (right === undefined || bottom === undefined) continue;
      if (!spans(false, x, y, bottom) || !spans(false, right, y, bottom)) continue;
      if (!spans(true, y, x, right) || !spans(true, bottom, x, right)) continue;
      result.push({ x, y, right, bottom });
    }
  }
  return result;
}
type Box = { x: number; y: number; right: number; bottom: number };
type Axis = (coordinate: number) => number;
function openings(room: Box, marks: Stroke[], xAt: Axis, yAt: Axis) {
  const result: OpeningDto[] = [];
  for (const mark of marks) {
    const low = mark.horizontal ? room.x : room.y;
    const high = mark.horizontal ? room.right : room.bottom;
    if (mark.start < low || mark.end > high) continue;
    const side = wallSide(room, mark);
    if (!side) continue;
    // A shared endpoint must round to the same millimetre as the wall or opening beside it.
    const at = mark.horizontal ? xAt : yAt;
    const start = at(mark.start);
    result.push({ side, kind: mark.kind, offset: start - at(low), width: at(mark.end) - start });
  }
  return result;
}
function wallSide(room: Box, mark: Stroke) {
  if (mark.horizontal) {
    if (mark.axis === room.y) return "north";
    if (mark.axis === room.bottom) return "south";
  } else {
    if (mark.axis === room.x) return "west";
    if (mark.axis === room.right) return "east";
  }
}
function dimension(text: string) {
  const metric = text.match(/^(\d+(?:\.\d+)?)\s*(mm|m)?\s*[x×]\s*(\d+(?:\.\d+)?)\s*(mm|m)$/i);
  if (metric) {
    const mm = (n: string, unit: string) => Number(n) * (unit.toLowerCase() === "m" ? 1000 : 1);
    return [mm(metric[1], metric[2] || metric[4]), mm(metric[3], metric[4])];
  }
  const feet = text.match(/^(\d+)['′]\s*(\d{1,2})?["″]?\s*[x×]\s*(\d+)['′]\s*(\d{1,2})?["″]?$/i);
  if (feet)
    return [
      (Number(feet[1]) * 12 + Number(feet[2] || 0)) * 25.4,
      (Number(feet[3]) * 12 + Number(feet[4] || 0)) * 25.4,
    ];
}

function identify(box: Box, labels: Label[]) {
  const names: string[] = [];
  const scales: number[] = [];
  for (const label of labels) {
    if (
      label.x <= box.x ||
      label.x >= box.right ||
      label.y <= box.y ||
      label.y >= box.bottom ||
      !label.name
    )
      continue;
    const size = dimension(label.name);
    if (!size) names.push(label.name);
    else scales.push(size[0] / (box.right - box.x), size[1] / (box.bottom - box.y));
  }
  return { name: names.length === 1 ? names[0] : "", scales };
}

function estimate(scales: number[], marks: Stroke[], rooms: Box[]) {
  const valid = scales.filter((n) => Number.isFinite(n) && n > 0).sort((a, b) => a - b);
  if (valid.length && valid[valid.length - 1] / valid[0] < 1.1)
    return valid[Math.floor(valid.length / 2)];
  const door = marks.find((mark) => mark.kind === "door");
  if (door) return 800 / (door.end - door.start);
  // With no units and no door, prefer millimetres when already plausible.
  const widths = rooms.map((r) => r.right - r.x).sort((a, b) => a - b);
  const median = widths[Math.floor(widths.length / 2)];
  return median >= 400 && median <= 50000 ? 1 : 3000 / median;
}

export function isSvg(file: File) {
  return file.type === "image/svg+xml" || /\.svg$/i.test(file.name);
}

export async function readSvg(file: File): Promise<LayoutDto> {
  if (file.size > 2 * 1024 * 1024) throw new Error("Use an SVG under 2 MiB.");
  const { parts, labels, mm } = geometry(await file.text());
  const marks = parts.filter((s) => s.kind !== "wall");
  const walls = merge(parts);
  const rooms = boxes(walls);
  if (!rooms.length || rooms.length > 60)
    throw new Error("Couldn’t find closed rectangular rooms.");
  const left = Math.min(...rooms.map((room) => room.x));
  const top = Math.min(...rooms.map((room) => room.y));
  const readings = rooms.map((room) => identify(room, labels));
  const scale =
    mm ||
    estimate(
      readings.flatMap((r) => r.scales),
      marks,
      rooms
    );
  const xAt = (value: number) => Math.round((value - left) * scale);
  const yAt = (value: number) => Math.round((value - top) * scale);
  const questions: string[] = [];
  const layout = rooms.map((box, index): RoomDto => {
    const name = readings[index].name;
    const x = xAt(box.x),
      y = yAt(box.y);
    return {
      x,
      y,
      width: xAt(box.right) - x,
      depth: yAt(box.bottom) - y,
      name: name || `Room ${index + 1}`,
      confidence: name ? 90 : 40,
      openings: openings(box, marks, xAt, yAt),
    };
  });
  if (marks.some((mark) => !rooms.some((room) => wallSide(room, mark))))
    questions.push("Are any openings missing from the plan?");
  if (layout.some((room) => !room.openings.length) && rooms.length > 1)
    questions.push("Should the rooms without openings connect to another room?");
  return { rooms: layout, estimated: !mm, questions };
}
