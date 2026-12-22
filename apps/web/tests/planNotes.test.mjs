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
