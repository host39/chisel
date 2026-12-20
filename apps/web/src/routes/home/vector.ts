import type { LayoutDto, OpeningDto, RoomDto } from "@chisel/contracts";

// Only inspect geometry. Never mount, execute or fetch anything from the source SVG.
type Stroke = {
  horizontal: boolean;
  axis: number;
  start: number;
  end: number;
  kind: "wall" | "door" | "window";
};
type Label = { x: number; y: number; name: string };
function attr(element: Element, name: string) {
  const value = Number(element.getAttribute(name) ?? 0);
  if (!Number.isFinite(value) || Math.abs(value) > 1e7)
    throw new Error("Unsupported plan coordinate.");
  return value;
}
function stroke(element: Element): Stroke {
  const x = attr(element, "x1"),
    y = attr(element, "y1"),
    x2 = attr(element, "x2"),
    y2 = attr(element, "y2");
  const color = (
    element.getAttribute("stroke") ??
    element.parentElement?.getAttribute("stroke") ??
    ""
  ).toLowerCase();
  const kind = element.getAttribute("data-kind");
  const horizontal = y === y2;
  if (!horizontal && x !== x2) throw new Error("This reader needs horizontal and vertical walls.");
  const a = horizontal ? x : y,
    b = horizontal ? x2 : y2;
  return {
    horizontal,
    axis: horizontal ? y : x,
    start: Math.min(a, b),
    end: Math.max(a, b),
    kind:
      kind === "window" || color === "#86bac8"
        ? "window"
        : kind === "door" || ["#fff", "#ffffff", "white", "#faf8f3"].includes(color)
          ? "door"
          : "wall",
  };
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
function openings(room: Box, marks: Stroke[], scale: number) {
  const result: OpeningDto[] = [];
  for (const mark of marks) {
    const low = mark.horizontal ? room.x : room.y;
    const high = mark.horizontal ? room.right : room.bottom;
    if (mark.start < low || mark.end > high) continue;
    const side = wallSide(room, mark);
    if (side)
      result.push({
        side,
        kind: mark.kind,
        offset: Math.round((mark.start - low) * scale),
        width: Math.round((mark.end - mark.start) * scale),
      });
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
function nameRoom(box: Box, labels: Label[]) {
  const names = labels.filter(
    (l) => l.x > box.x && l.x < box.right && l.y > box.y && l.y < box.bottom && l.name
  );
  return names.length === 1 ? names[0].name : "";
}
export async function readSvg(file: File): Promise<LayoutDto> {
  if (file.size > 2 * 1024 * 1024) throw new Error("Use an SVG under 2 MiB.");
  const source = await file.text();
  if (/<!doctype|<!entity/i.test(source))
    throw new Error("Use an SVG without document type declarations.");
  const doc = new DOMParser().parseFromString(source, "image/svg+xml");
  if (
    doc.documentElement.localName !== "svg" ||
    doc.querySelector("parsererror, [transform], path, use, script, foreignObject, image")
  )
    throw new Error("Use a simple SVG with wall lines and room labels.");
  const lines = Array.from(doc.querySelectorAll("line"));
  if (lines.length > 500) throw new Error("Use a drawing with at most 500 lines.");
  const parts = lines.map(stroke);
  const walls = parts.filter((s) => s.kind === "wall");
  const marks = parts.filter((s) => s.kind !== "wall");
  const labels = Array.from(doc.querySelectorAll("text"), (e) => ({
    x: attr(e, "x"),
    y: attr(e, "y"),
    name: e.textContent.trim(),
  }));
  const rooms = boxes(walls);
  if (!rooms.length || rooms.length > 60)
    throw new Error("Couldn’t find closed rectangular rooms.");
  const left = Math.min(...rooms.map((room) => room.x));
  const top = Math.min(...rooms.map((room) => room.y));
  const door = marks.find((mark) => mark.kind === "door" && mark.end > mark.start);
  const mm = Number(doc.documentElement.getAttribute("data-mm-per-unit"));
  const scale = mm > 0 ? mm : door ? 800 / (door.end - door.start) : 1;
  const questions: string[] = [];
  if (!mm) questions.push("Does the estimated scale match your home?");
  const layout = rooms.map((box, index): RoomDto => {
    const name = nameRoom(box, labels);
    if (!name) questions.push(`What is room ${index + 1} used for?`);
    const x = Math.round((box.x - left) * scale),
      y = Math.round((box.y - top) * scale);
    return {
      x,
      y,
      width: Math.round((box.right - left) * scale) - x,
      depth: Math.round((box.bottom - top) * scale) - y,
      name: name || `Room ${index + 1}`,
      confidence: name ? 90 : 40,
      openings: openings(box, marks, scale),
    };
  });
  return { rooms: layout, estimated: !mm, questions };
}
