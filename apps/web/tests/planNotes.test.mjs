import assert from "node:assert/strict";
import { test } from "node:test";
import {
  needsReview,
  planNotes,
  readLength,
  scaleTo,
  settleNote,
} from "../src/routes/home/planNotes.ts";

const window = { side: "north", kind: "window", offset: 1000, width: 2000 };
const layout = {
  estimated: true,
  questions: ["Is there a door?", "Is there a door?"],
  rooms: [
    { name: "Living", x: 0, y: 0, width: 4200, depth: 3600, confidence: 90, openings: [window] },
    { name: "Unknown", x: 4200, y: 0, width: 3000, depth: 3600, confidence: 40, openings: [] },
  ],
};

test("a reading asks about rooms, questions and scale once each", () => {
  assert.deepEqual(
    planNotes(layout).map(({ id }) => id),
    ["room-1", "Is there a door?", "scale"]
  );
  assert.equal(needsReview({ layout }), true);
  assert.equal(needsReview({ layout, review: { original: "plan" } }), false);
});

test("answers settle every note, in any order, more than once", () => {
  const answers = planNotes(layout).map((note) =>
    settleNote(note, note.kind === "room" ? { name: "Study" } : { width: 4500 })
  );
  const settled = [...answers, ...answers.reverse()].reduce((next, apply) => apply(next), layout);
  assert.deepEqual(planNotes(settled), []);
  assert.equal(settled.rooms[1].name, "Study");
  assert.equal(settled.rooms[0].width, 4500);
});

test("a new scale keeps shared walls together and openings inside them", () => {
  const { estimated, rooms } = scaleTo(layout, 0, 4333);
  assert.equal(estimated, false);
  assert.equal(rooms[0].x + rooms[0].width, rooms[1].x);
  const [opening] = rooms[0].openings;
  assert.ok(opening.offset + opening.width <= rooms[0].width);
});

test("lengths read in meters unless a unit is typed", () => {
  assert.equal(readLength("4.65"), 4650);
  assert.equal(readLength("4,65 m"), 4650);
  assert.equal(readLength(" 465 cm "), 4650);
  assert.equal(readLength("4650mm"), 4650);
  assert.equal(readLength("wide"), undefined);
  assert.equal(readLength("0.1"), undefined);
});

test("touching openings share the rounded edge across fractional scales", () => {
  const room = {
    ...layout.rooms[0],
    width: 4000,
    depth: 3000,
    openings: [
      { ...window, offset: 500, width: 810 },
      { side: "north", kind: "door", offset: 1310, width: 800 },
    ],
  };
  const plan = { ...layout, rooms: [room] };
  const [pane, door] = scaleTo(plan, 0, readLength("3.02")).rooms[0].openings;
  assert.deepEqual([pane.offset, pane.width, door.offset, door.width], [378, 611, 989, 604]);
  for (let width = 3000; width < 6000; width += 10) {
    const [first, second] = scaleTo(plan, 0, width).rooms[0].openings;
    assert.equal(first.offset + first.width, second.offset, `room width ${width} mm`);
  }
});

test("full-wall openings use the same origin as the room on both axes", () => {
  const room = {
    ...layout.rooms[0],
    x: 3570,
    y: 3570,
    width: 3040,
    depth: 3040,
    openings: ["south", "east"].map((side) => ({ side, kind: "passage", offset: 0, width: 3040 })),
  };
  const reference = { ...layout.rooms[0], width: 4000, depth: 3000, openings: [] };
  const scaled = scaleTo({ ...layout, rooms: [reference, room] }, 0, 3020).rooms[1];
  assert.equal(scaled.width, 2296);
  assert.equal(scaled.depth, 2296);
  for (const gap of scaled.openings) {
    assert.equal(gap.offset, 0);
    assert.equal(gap.width, 2296);
  }
});
