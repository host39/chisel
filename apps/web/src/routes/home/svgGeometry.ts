// Detached XML only. Never mount or issue requests from imported drawings.
export type Stroke = {
  horizontal: boolean;
  axis: number;
  start: number;
  end: number;
  kind: "wall" | "door" | "window" | "passage";
};
type Point = [number, number];
type Label = { x: number; y: number; name: string };
function unsupported(): never {
  throw new Error("Use a simple SVG with straight walls or upload a screenshot of the drawing.");
}

function value(token: string | null | undefined) {
  const numeric = Number(token);
  if (!Number.isFinite(numeric) || Math.abs(numeric) > 1e7) unsupported();
  return numeric;
}

function matrix(node: Element) {
  let transform = new DOMMatrix();
  let depth = 0;
  for (let parent: Element | null = node; parent; parent = parent.parentElement) {
    if (++depth > 24) unsupported();
    const text = parent.getAttribute("transform");
    if (!text) continue;
    if (
      text.length > 500 ||
      !/^\s*(?:(?:matrix|scale|translate|rotate)\s*\([\d\s.,+eE-]+\)[\s,]*)+$/.test(text)
    )
      unsupported();
    const list = (parent as SVGGraphicsElement).transform?.baseVal;
    if (!list?.numberOfItems) unsupported();
    const local = list.consolidate()?.matrix;
    if (!local) unsupported();
    transform = DOMMatrix.fromMatrix(local).multiply(transform);
  }
  return (x: number, y: number): Point => {
    const point = transform.transformPoint({ x, y });
    return [value(point.x.toFixed(3)), value(point.y.toFixed(3))];
  };
}

function inlineStroke(node: Element) {
  const style = (node as SVGElement).style;
  if (style) return style.stroke;
  // XML without xmlns has plain Elements. Let the browser parse the declaration there too.
  const text = node.getAttribute("style");
  if (!text) return "";
  const probe = node.ownerDocument.createElementNS("http://www.w3.org/2000/svg", "g");
  probe.style.cssText = text;
  return probe.style.stroke;
}

function strokeColor(node: Element) {
  for (let current: Element | null = node; current; current = current.parentElement) {
    // Inline declarations override presentation attributes on the same element only.
    const stroke = inlineStroke(current) || current.getAttribute("stroke");
    if (!stroke) continue;
    const color = stroke.trim().toLowerCase();
    if (["inherit", "unset", "revert", "revert-layer"].includes(color)) continue;
    // CSSOM serializes opaque hex colors as rgb(). Attributes can use either syntax.
    return color.replace(/[\s,]+/g, " ");
  }
  return "";
}

function style(node: Element) {
  const explicit = node.closest("[data-kind]")?.getAttribute("data-kind");
  if (explicit === "passage" || explicit === "door" || explicit === "window" || explicit === "wall")
    return explicit;
  const color = strokeColor(node);
  if (color === "#86bac8" || color === "rgb(134 186 200)") return "window";
  if (
    ["#fff", "#ffffff", "white", "#faf8f3", "rgb(255 255 255)", "rgb(250 248 243)"].includes(color)
  )
    return "door";
  if (color === "none" || color === "initial" || (node.localName === "rect" && !color)) return null;
  return "wall";
}

function segment(kind: Stroke["kind"], [x, y]: Point, [x2, y2]: Point): Stroke {
  const horizontal = y === y2;
  if (!horizontal && x !== x2) unsupported();
  const a = horizontal ? x : y;
  const b = horizontal ? x2 : y2;
  return { horizontal, axis: horizontal ? y : x, start: Math.min(a, b), end: Math.max(a, b), kind };
}

// Read only move, line, horizontal, vertical and close commands. Unsupported
// curves must never be treated as coordinates of an invented wall.
function path(source: string, emit: (a: Point, b: Point) => void) {
  if (source.length > 64_000) unsupported();
  const tokens = source.match(/[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?|[^\s,]/g) ?? [];
  if (!["m", "M"].includes(tokens[0] ?? "")) unsupported();
  let point: Point = [0, 0],
    first: Point = [0, 0],
    cmd = "";
  let index = 0;
  const number = () => value(tokens[index++]);
  while (index < tokens.length) {
    if (/^[A-Za-z]$/.test(tokens[index])) cmd = tokens[index++];
    const command = cmd.toUpperCase();
    const [x, y] = cmd === command ? [0, 0] : point;
    const start = point;
    switch (command) {
      case "M":
        first = point = [x + number(), y + number()];
        cmd = cmd === "m" ? "l" : "L";
        continue;
      case "L":
        point = [x + number(), y + number()];
        break;
      case "H":
        point = [x + number(), point[1]];
        break;
      case "V":
        point = [point[0], y + number()];
        break;
      case "Z":
        point = first;
        cmd = "";
        break;
      default:
        unsupported();
    }
    emit(start, point);
  }
}

function collect(node: Element, parts: Stroke[]) {
  const kind = style(node);
  if (!kind) return;
  const point = matrix(node);
  const a = (key: string) => value(node.getAttribute(key));
  const emit = (from: Point, to: Point) => {
    if (parts.length >= 1500) unsupported();
    const line = segment(kind, point(...from), point(...to));
    if (line.end > line.start) parts.push(line);
  };
  if (node.localName === "line") return emit([a("x1"), a("y1")], [a("x2"), a("y2")]);
  if (node.localName === "rect") {
    const x = a("x"),
      y = a("y"),
      w = a("width"),
      h = a("height");
    if (w <= 0 || h <= 0) unsupported();
    emit([x, y], [x + w, y]);
    emit([x + w, y], [x + w, y + h]);
    emit([x + w, y + h], [x, y + h]);
    emit([x, y + h], [x, y]);
    return;
  }
  if (node.localName === "path") return path(node.getAttribute("d") ?? "", emit);
  const points = node.getAttribute("points");
  if (!points || /[^0-9eE+.\s,-]/.test(points)) unsupported();
  path(`M${points}${node.localName === "polygon" ? "Z" : ""}`, emit);
}

export function geometry(source: string) {
  if (/<!doctype|<!entity|<\?xml-stylesheet/i.test(source)) unsupported();
  const doc = new DOMParser().parseFromString(source, "image/svg+xml");
  if (
    doc.documentElement.localName !== "svg" ||
    doc.querySelector("parsererror, use, script, foreignObject, image, style, svg svg")
  )
    unsupported();
  if (doc.querySelectorAll("*").length > 2000) unsupported();
  const parts: Stroke[] = [];
  const labels: Label[] = [];
  for (const node of doc.querySelectorAll("line,rect,polyline,polygon,path,text")) {
    if (
      node.closest(
        "defs,clipPath,mask,symbol,[display=none],[visibility=hidden],[data-kind=ignore]"
      )
    )
      continue;
    if (node.localName !== "text") {
      collect(node, parts);
      continue;
    }
    const [x, y] = matrix(node)(value(node.getAttribute("x")), value(node.getAttribute("y")));
    labels.push({ x, y, name: node.textContent.trim() });
  }
  const mm = value(doc.documentElement.getAttribute("data-mm-per-unit"));
  if (mm < 0) unsupported();
  return { parts, labels, mm };
}
