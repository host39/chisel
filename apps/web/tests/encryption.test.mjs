import assert from "node:assert/strict";
import { test } from "node:test";
import { loadEncryption } from "./support/bundle.mjs";
import {
  child,
  home,
  option,
  other,
  parts,
  photo,
  pictures,
  server,
  view,
} from "./support/records.mjs";

const web = await loadEncryption();
const old = web.generateKeys();
const next = web.generateKeys();
const session = {
  keys: next,
  allKeys: async () => new Map([old, next].map((keys) => [web.keyId(keys), keys])),
};
const quiet = () => undefined;

/** Runs `work` again after a lost request, as the next sign-in does. */
async function again(work) {
  try {
    await work();
  } catch (error) {
    if (error.message !== "lost") throw error;
    await work();
  }
}

/** One lost request at every point of `work`, each on a fresh server. */
async function everywhere(work) {
  const { count } = await work();
  assert.ok(count > 5);
  for (let cut = 1; cut <= count; cut += 1) for (const late of [false, true]) await work(cut, late);
}

function plainServer(...args) {
  const state = server(...args);
  state.plain = parts();
  state.files = new Map(Object.entries(pictures).map(([id, text]) => [id, Buffer.from(text)]));
  return state;
}

async function sealedServer(...args) {
  const state = server(...args);
  for (const [id, part] of parts()) {
    const envelope = web.sealPart(old, { id, home, version: 1 }, part);
    const file = pictures[id] && (await web.sealPicture(old, id, new Blob([pictures[id]])));
    state.sealed.set(id, {
      home,
      kind: part.kind,
      version: 1,
      envelope,
      file: file && Buffer.from(file, "base64"),
    });
  }
  return state;
}

async function assertSealed(state, keys) {
  assert.equal(state.sealed.size, 5);
  for (const [id, part] of parts()) {
    const { envelope, file, kind, version } = state.sealed.get(id);
    assert.deepEqual(web.openPart(keys, { id, home, kind, version }, envelope), part);
    if (pictures[id])
      assert.equal(
        await (await web.openPicture(keys, id, kind, new Blob([file]))).text(),
        pictures[id]
      );
  }
}

test("a record opens only where and as it was sealed", async () => {
  const part = parts().get(option);
  const head = { id: option, home, kind: "option", version: 3 };
  const envelope = web.sealPart(old, head, part);
  assert.deepEqual(web.openPart(old, head, envelope), part);
  for (const change of [{ id: child }, { home: other }, { kind: "home" }, { version: 4 }])
    assert.throws(
      () => web.openPart(old, { ...head, ...change }, envelope),
      JSON.stringify(change)
    );
  assert.throws(() => web.openPart(next, head, envelope));
  const sealed = new Blob([
    Buffer.from(await web.sealPicture(old, photo, new Blob(["x"])), "base64"),
  ]);
  await assert.rejects(web.openPicture(old, view, "photo", sealed));
  await assert.rejects(web.openPicture(old, photo, "photo", sealed.slice(0, -1)));
});

test("turning on survives a lost request at every point", () =>
  everywhere(async (...cut) => {
    const state = plainServer(...cut);
    await again(() => web.sealHomes(session, quiet));
    assert.equal(state.plain.size, 0);
    await assertSealed(state, next);
    return state;
  }));

test("replacing the key survives a lost request at every point", () =>
  everywhere(async (...cut) => {
    const state = await sealedServer(...cut);
    await again(() => web.resealRecords(session, quiet));
    await assertSealed(state, next);
    return state;
  }));

test("turning off survives a lost request at every point", () =>
  everywhere(async (...cut) => {
    const state = await sealedServer(...cut);
    await again(async () => {
      if (state.ending === "copied") return;
      await web.restoreHomes(new web.Store(old, async () => true), quiet);
    });
    assert.equal(state.ending, "copied");
    assert.deepEqual(new Map([...state.plain].sort()), parts());
    for (const [id, text] of Object.entries(pictures))
      assert.equal(String(state.files.get(id)), text);
    await assertSealed(state, old);
    return state;
  }));

test("a changed record is left out and stops turning off", async () => {
  const state = await sealedServer();
  state.sealed.get(child).envelope = state.sealed.get(option).envelope;
  const store = new web.Store(old, async () => true);
  await store.refresh();
  assert.deepEqual(
    store.damaged.map(({ id }) => id),
    [child]
  );
  assert.equal(store.all("option").length, 1);
  await assert.rejects(web.restoreHomes(store, quiet), /don’t open/);
  assert.equal(state.ending, null);
  assert.equal(state.sealed.size, 5);
});
