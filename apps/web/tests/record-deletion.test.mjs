import assert from "node:assert/strict";
import { test } from "node:test";
import { loadEncryption } from "./support/bundle.mjs";
import { child, home, option, parts, server } from "./support/records.mjs";

const web = await loadEncryption();
const keys = web.generateKeys();
const sample = parts();

function seal(id, version, part = sample.get(id)) {
  return {
    home,
    kind: part.kind,
    version,
    envelope: web.sealPart(keys, { id, home, version }, part),
  };
}

test("damaged cleanup keeps a home and leaves a repaired record from another device", async () => {
  const state = server();
  state.sealed.set(home, { ...seal(home, 1), envelope: seal(option, 1).envelope });
  state.sealed.set(option, seal(option, 1));
  state.sealed.set(child, { ...seal(child, 1), envelope: seal(option, 1).envelope });
  const store = new web.Store(keys, async () => true);
  await store.refresh();
  assert.deepEqual(
    store.damaged.map(({ id }) => id),
    [home, child]
  );
  state.sealed.set(child, seal(child, 2));
  await assert.rejects(store.deleteDamaged(), { code: "RECORD_CHANGED" });
  assert.equal(state.sealed.get(child).version, 2);
  assert.ok(state.sealed.has(home));
  assert.ok(state.sealed.has(option));
});

test("rejecting a proposal cannot delete an option just accepted elsewhere", async () => {
  const state = server();
  const saved = sample.get(child);
  state.sealed.set(home, seal(home, 1));
  state.sealed.set(child, seal(child, 1, { ...saved, value: { ...saved.value, pending: true } }));
  state.beforeDelete = (id) => {
    assert.equal(id, child);
    state.sealed.set(child, seal(child, 2));
  };
  const store = new web.Store(keys, async () => true);
  await assert.rejects(store.decide(home, child, "reject"), { code: "RECORD_CHANGED" });
  assert.equal(state.sealed.get(child).version, 2);
});
