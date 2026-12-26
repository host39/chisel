import assert from "node:assert/strict";
import { test } from "node:test";
import { loadEncryption } from "./support/bundle.mjs";
import { home, option, parts, server } from "./support/records.mjs";

test("a stale saved version is left out of the open workspace", async () => {
  const web = await loadEncryption();
  const keys = web.generateKeys();
  const state = server();
  const store = new web.Store(keys, async () => true);
  function saved(version, summary) {
    const part = parts().get(option);
    part.value.summary = summary;
    return {
      home,
      kind: part.kind,
      version,
      envelope: web.sealPart(keys, { id: option, home, version }, part),
    };
  }
  state.sealed.set(option, saved(2, "Updated design"));
  await store.refresh();
  assert.equal(store.all("option")[0].value.summary, "Updated design");
  state.sealed.set(option, saved(1, "Original design"));
  await store.refresh();
  assert.deepEqual(store.all("option"), []);
  assert.deepEqual(
    store.damaged.map(({ id }) => id),
    [option]
  );
});
