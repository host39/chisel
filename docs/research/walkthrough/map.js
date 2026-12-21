import { rooms, walls } from "@study/geometry";

export function createMap(map) {
  function shape(kind, attributes, parent = map) {
    const node = document.createElementNS("http://www.w3.org/2000/svg", kind);
    for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, value);
    parent.append(node);
    return node;
  }
  const areas = new Map();
  for (const {
    name,
    bounds: [x, z, right, bottom],
  } of rooms) {
    areas.set(
      name,
      shape("rect", {
        x: x * 100,
        y: z * 100,
        width: (right - x) * 100,
        height: (bottom - z) * 100,
        fill: "#fbf9f4",
      })
    );
    shape("text", {
      x: (x + right) * 50,
      y: (z + bottom) * 50 + 14,
      fill: "#443e35",
      "text-anchor": "middle",
      "font-size": 38,
      "letter-spacing": -1,
    }).textContent = name;
  }
  for (const { x, z, width, depth, kind } of walls) {
    if (kind === "door") continue;
    shape("rect", {
      x: (x - width / 2) * 100,
      y: (z - depth / 2) * 100,
      width: width * 100,
      height: depth * 100,
      fill: kind === "window" ? "#83aab3" : "#38352e",
    });
  }
  const marker = shape("g", {});
  shape("path", { d: "M0 0 L-58 -92 Q0 -128 58 -92Z", fill: "#b15530", opacity: 0.39 }, marker);
  shape(
    "circle",
    { cx: 0, cy: 0, r: 20, fill: "#a9512b", stroke: "white", "stroke-width": 6 },
    marker
  );
  return (pose, name) => {
    for (const [label, rect] of areas)
      rect.setAttribute("fill", label === name ? "#e6ceaf" : "#fbf9f4");
    marker.setAttribute(
      "transform",
      `translate(${pose.x * 100} ${pose.z * 100}) rotate(${(pose.yaw * 180) / Math.PI})`
    );
  };
}
