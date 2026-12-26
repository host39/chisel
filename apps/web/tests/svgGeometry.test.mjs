import assert from "node:assert/strict";
import { test } from "node:test";
import { geometry } from "../src/routes/home/svgGeometry.ts";

// A detached line and its groups as returned by DOMParser. SVGElement.style
// exposes the browser’s serialized CSS value, even for a hex declaration.
function element({ stroke, inline, kind } = {}, parentElement = null) {
  return {
    localName: parentElement ? "line" : "g",
    style: { stroke: inline ?? "" },
    parentElement,
    getAttribute: (name) => ({ stroke, "data-kind": kind, x2: "10" })[name] ?? null,
    closest(selector) {
      const match = (selector === "[data-kind]" && kind) || (selector === "[stroke]" && stroke);
      return match ? this : (parentElement?.closest(selector) ?? null);
    },
  };
}

function drawing(t) {
  let lines;
  t.after(() => {
    delete globalThis.DOMParser;
    delete globalThis.DOMMatrix;
  });
  globalThis.DOMParser = class {
    parseFromString() {
      return {
        documentElement: { localName: "svg", getAttribute: () => null },
        querySelector: () => null,
        querySelectorAll: () => lines,
      };
    }
  };
  globalThis.DOMMatrix = class {
    transformPoint(point) {
      return point;
    }
  };
  return (...nodes) => {
    lines = nodes;
    return geometry("<svg/>").parts.map(({ kind }) => kind);
  };
}

for (const [stroke, inline, expected] of [
  ["#86bac8", "rgb(134, 186, 200)", ["window"]],
  ["#ffffff", "rgb(255, 255, 255)", ["door"]],
  ["#faf8f3", "rgb(250, 248, 243)", ["door"]],
  ["none", "none", []],
]) {
  test(`SVG stroke ${stroke} on a line or its group`, (t) => {
    const read = drawing(t);
    for (const declaration of [{ stroke }, { inline }]) {
      assert.deepEqual(read(element(declaration, element())), expected);
      assert.deepEqual(read(element({}, element(declaration))), expected);
    }
  });
}

test("SVG inline stroke wins on the same element, then the nearest declaration wins", (t) => {
  const read = drawing(t);
  const group = element({ stroke: "none", inline: "rgb(134, 186, 200)" });
  assert.deepEqual(
    read(
      element({ stroke: "#fff", inline: "none" }, group),
      element({ stroke: "none", inline: "rgb(255, 255, 255)" }, group),
      element({ stroke: "rgb(134,186,200)" }, group),
      element({ stroke: "white" }, group),
      element({ inline: "inherit" }, group),
      element({}, element({ stroke: "#222" }, group)),
      element({ inline: "none", kind: "passage" }, group)
    ),
    ["door", "window", "door", "window", "wall", "passage"]
  );
});
