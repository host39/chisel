import assert from "node:assert/strict";
import { test } from "node:test";
import {
  ago,
  changeName,
  comparable,
  counterpart,
  differingView,
  letter,
  namedRoom,
  optionLetter,
} from "../src/routes/home/options.ts";

const paint = (color, side = "west") => ({ kind: "finish", room: 0, side, color });
const option = (id, parent, ...changes) => ({ id, parent, changes });

const plan = option("plan");
const sage = option("sage", "plan", paint("#93a389"));
const rust = option("rust", "plan", paint("#c4582a"));
const floor = option("floor", "sage", paint("#93a389"), paint("#b98d5b", "floor"));
const corrected = option("corrected");
// The API lists the newest option first.
const options = [corrected, floor, rust, sage, plan];

test("letters follow the order in which options were made", () => {
  assert.equal(optionLetter(plan, options), "A");
  assert.equal(optionLetter(floor, options), "D");
  assert.deepEqual([25, 26, 52].map(letter), ["Z", "AA", "BA"]);
});

test("changes get everyday names", () => {
  assert.equal(changeName(paint("#93a389")), "Sage Paint");
  assert.equal(changeName(paint("#b98d5b", "floor")), "Oak Floor");
  assert.equal(
    changeName({ ...paint("#a9784c"), pattern: "stripes", accent: "#1f1d1b" }),
    "Chestnut And Black Stripes"
  );
});

test("a comparison prefers another try in the same spot", () => {
  assert.equal(counterpart(rust, options), sage);
  assert.equal(counterpart(floor, options), sage);
  assert.equal(counterpart(corrected, options), undefined);
});

test("options from different plans are never compared", () => {
  assert.deepEqual(comparable(plan, options), [floor, rust, sage]);
  assert.deepEqual(comparable(corrected, options), []);
});

test("a comparison opens on the wall that differs", () => {
  assert.deepEqual(differingView(plan, sage), { room: 0, side: "west" });
  assert.deepEqual(differingView(sage, floor), { room: 0, side: "north" });
});

test("a request names the longest matching room", () => {
  const rooms = [{ name: "Bed 1" }, { name: "Bed 12" }, { name: "Bath" }];
  assert.equal(namedRoom("Paint BED 12, please", rooms), 1);
  assert.equal(namedRoom("paint bed 1.", rooms), 0);
  assert.equal(namedRoom("a bathtub", rooms), -1);
});

test("times read like speech", () => {
  const now = Date.parse("2026-12-22T12:00:00Z");
  assert.equal(ago("2026-12-22T11:58:00Z", now), "2 min ago");
  assert.equal(ago("2026-12-22T09:00:00Z", now), "3 h ago");
  assert.equal(ago("2026-12-21T10:00:00Z", now), "yesterday");
});
