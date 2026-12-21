import plan from "@study/plan.json";

// Convert the validation model from millimetres. Positive z points south.
const metres = (values) => values.map((value) => value / 1000);
export const rooms = Object.entries(plan.rooms).map(([name, bounds]) => ({
  name,
  bounds: metres(bounds),
}));
export function roomAt({ x, z }) {
  return rooms.find((room) => {
    const [left, top, right, bottom] = room.bounds;
    return x >= left && x <= right && z >= top && z <= bottom;
  })?.name;
}

export const cameras = {
  Living: [4.15, 5.34, 0.69, -0.32],
  "Guest bath": [1.68, 2.52, -0.14, -0.29],
  Kitchen: [2.38, 3.47, -2.3, -0.36],
  Bedroom: [3.6, 2.51, 1.12, -0.21],
};
export function preset(name) {
  const [x, z, yaw, pitch] = cameras[name];
  return { x, z, yaw, pitch };
}

const openings = plan.openings.map(([kind, ...points]) => [kind, ...metres(points)]);
export const walls = [];
export const doors = [];
export const obstacles = [];
for (const [x, z, right, bottom] of plan.walls.map(metres)) {
  const horizontal = z === bottom;
  const fixed = horizontal ? z : x;
  let start = horizontal ? x : z;
  function segment(end, kind = "wall") {
    const width = end - start;
    const middle = (end + start) / 2;
    const part = {
      x: horizontal ? middle : fixed,
      z: horizontal ? fixed : middle,
      width: horizontal ? width : 0.1,
      depth: horizontal ? 0.1 : width,
      horizontal,
      kind,
    };
    walls.push(part);
    if (kind === "door") {
      const sides = [-1, 1].map((sign) => {
        const position = {
          x: part.x + (horizontal ? 0 : 0.52 * sign),
          z: part.z + (horizontal ? 0.52 * sign : 0),
        };
        return {
          ...position,
          name: roomAt(position),
          yaw: horizontal ? (sign > 0 ? Math.PI : 0) : (sign * Math.PI) / 2,
        };
      });
      if (sides.every((side) => side.name)) doors.push({ ...part, sides });
      else obstacles.push(part); // The front door opens beyond the model.
    } else obstacles.push(part);
    start = end;
  }
  const cuts = openings.filter(([, a, b, c, d]) =>
    horizontal ? b === z && d === z : a === x && c === x
  );
  const axis = horizontal ? 1 : 2;
  for (const cut of cuts.sort((a, b) => a[axis] - b[axis])) {
    segment(cut[axis]);
    segment(cut[axis + 2], cut[0]);
  }
  segment(horizontal ? right : bottom);
}

function clear(x, z) {
  return obstacles.every((part) => {
    const dx = Math.max(0, Math.abs(part.x - x) - part.width / 2);
    const dz = Math.max(0, Math.abs(part.z - z) - part.depth / 2);
    return dx * dx + dz * dz >= 0.2 ** 2;
  });
}

// Subdivide long frames and slide along blocked walls, including window sills.
export function move(camera, dx, dz) {
  const steps = Math.ceil(Math.hypot(dx, dz) / 0.04);
  for (let i = 0; i < steps; i++) {
    if (clear(camera.x + dx / steps, camera.z)) camera.x += dx / steps;
    if (clear(camera.x, camera.z + dz / steps)) camera.z += dz / steps;
  }
}

export function connections(name) {
  return doors
    .filter((door) => door.sides.some((side) => side.name === name))
    .map((door) => ({
      door,
      destination: door.sides.find((side) => side.name !== name),
    }));
}
