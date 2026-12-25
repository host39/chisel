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

/** The vault of an account as the server stores it. */
function vaultOf(keys, recovery, epoch = 3) {
  const slot = web.recoverySlot(keys, web.newSlotId(), "Recovery Key", recovery);
  const vault = web.createVault(keys, [slot], epoch);
  const at = "2026-01-02T03:04:05Z";
  const times = { createdAt: at, updatedAt: at };
  return {
    ...vault,
    ...times,
    slots: vault.slots.map((slot) => ({ ...slot, ...times, stale: false })),
  };
}
const account = (username, id = home) => ({
  id,
  username,
  name: username,
  exportKey: new Uint8Array(64),
});

test("a server cannot take back that an account is encrypted", async () => {
  const state = server();
  const recovery = web.newRecoveryKey();
  assert.equal(await new web.Session(account("never")).check(), "off");
  assert.equal(web.sawEncryption(), false);

  // Seen once without unlocking.
  state.vault = vaultOf(next, recovery);
  assert.equal(await new web.Session(account("locked")).check(), "locked");
  state.vault = null;
  await assert.rejects(new web.Session(account("locked")).check(), web.ConfirmEncryptionOff);

  // Unlocked before, and now with another id for the same name.
  state.vault = vaultOf(next, recovery);
  const first = new web.Session(account("Owner"));
  assert.equal(await first.check(), "locked");
  await first.unlock({ kind: "recovery_key", recovery });
  assert.equal(await first.check(), "unlocked");
  state.vault = vaultOf(next, recovery, 2);
  await assert.rejects(first.check(), { name: "Rollback" });
  state.vault = null;
  const second = new web.Session(account("owner", other));
  await assert.rejects(second.check(), web.ConfirmEncryptionOff);
  assert.equal(web.sawEncryption(), true);

  // The person says that it is true.
  second.forget();
  assert.equal(await second.check(), "off");
});

test("turning off elsewhere waits for confirmation and keeps the open vault intact", async () => {
  const state = server();
  const recovery = web.newRecoveryKey();
  const owner = account("elsewhere");
  const open = new web.Session(owner);
  state.vault = vaultOf(next, recovery);
  await open.check();
  await open.unlock({ kind: "recovery_key", recovery });
  open.complete = true;
  const { header, keys } = open;
  const epoch = web.seenEpoch(owner.username);

  state.vault = null;
  await assert.rejects(open.check(), web.ConfirmEncryptionOff);
  assert.equal(open.header, header);
  assert.equal(open.keys, keys);
  assert.equal(open.complete, true);
  assert.equal(web.seenEpoch(owner.username), epoch);
  await assert.rejects(new web.Session(owner).check(), web.ConfirmEncryptionOff);

  state.vault = header;
  assert.equal(await open.check(), "unlocked");
  assert.equal(open.keys, keys);
  state.vault = null;
  await assert.rejects(open.check(), web.ConfirmEncryptionOff);
  open.forget();
  assert.equal(await open.check(), "off");
  assert.equal(await new web.Session(owner).check(), "off");
});

test("only a successful local disable allows plaintext without another prompt", async (t) => {
  const state = server();
  const recovery = web.newRecoveryKey();
  const owner = account("local");
  const session = new web.Session(owner);
  state.vault = vaultOf(next, recovery);
  await session.check();
  await session.unlock({ kind: "recovery_key", recovery });

  const offline = t.mock.method(globalThis, "fetch", async () => {
    throw new TypeError("offline");
  });
  await assert.rejects(session.disable(), /offline/);
  offline.mock.restore();
  assert.equal(await session.check(), "unlocked");
  assert.equal(web.seenEpoch(owner.username), state.vault.epoch);

  await session.disable();
  state.vault = null;
  assert.equal(await session.check(), "off");
  assert.equal(await new web.Session(owner).check(), "off");
});

test("an end that the server refused proves nothing later", async () => {
  const state = await sealedServer();
  const recovery = web.newRecoveryKey();
  const vault = vaultOf(old, recovery);
  state.vault = vault;
  const owner = account("refused");
  const session = new web.Session(owner);
  await session.check();
  await session.unlock({ kind: "recovery_key", recovery });
  await web.restoreHomes(new web.Store(old, async () => true), quiet);

  state.refuses = "early";
  await assert.rejects(session.disable(), { code: "ENCRYPTION_INCOMPLETE" });
  assert.equal(state.end, null);
  state.refuses = "late";
  await assert.rejects(session.disable(), { code: "ENCRYPTION_INCOMPLETE" });
  assert.equal(await session.check(), "unlocked");

  // The server hides the vault and shows the end that it refused.
  const ended = { kid: vault.kid, epoch: vault.epoch, seal: state.end.retiredSeal };
  assert.equal(web.standing(old, vault.epoch, null, [ended], true), "off");
  state.vault = null;
  state.retired = [ended];
  const { writes } = state;
  for (const each of [session, new web.Session(owner)])
    await assert.rejects(each.check(), web.ConfirmEncryptionOff);
  assert.equal(state.writes, writes);

  // The person did not turn it off. The homes are still there once the server shows the vault.
  state.vault = vault;
  assert.equal(await session.check(), "unlocked");
  await web.cancelEnding();
  assert.equal(state.plain.size, 0);
  await assertSealed(state, session.keys);
});

test("an older tab notices when another tab has seen encryption", async () => {
  const state = server();
  const owner = account("tabs");
  const tab = new web.Session(owner);
  assert.equal(await tab.check(), "off");
  state.vault = vaultOf(next, web.newRecoveryKey());
  assert.equal(await new web.Session(owner).check(), "locked");
  state.vault = null;
  await assert.rejects(tab.check(), web.ConfirmEncryptionOff);
});

test("a server that says that the vault changed cannot keep the earlier one", async () => {
  const works = {
    "another recovery key": (session) =>
      session.change((keys) => ({
        insert: [web.recoverySlot(keys, web.newSlotId(), "Spare", web.newRecoveryKey())],
      })),
    "another key": (session) => session.rotate({ recovery: web.newRecoveryKey(), password: false }),
    "turning off": (session) => session.disable(),
  };
  for (const [name, work] of Object.entries(works)) {
    const state = server();
    const recovery = web.newRecoveryKey();
    state.vault = vaultOf(next, recovery);
    const session = new web.Session(account(name));
    await session.check();
    await session.unlock({ kind: "recovery_key", recovery });
    // The server of this test answers every change of the vault without making it.
    await work(session).catch((error) => assert.equal(error.name, "Rollback", name));
    for (const each of [session, new web.Session(account(name))])
      await assert.rejects(each.check(), { name: "Rollback" }, name);
  }
  // The device ended the last one itself, so it needs no confirmation until there is another one.
  const state = server();
  const ended = () => new web.Session(account("turning off"));
  assert.equal(await ended().check(), "off");
  state.vault = vaultOf(old, web.newRecoveryKey(), 4);
  assert.equal(await ended().check(), "locked");
  state.vault = null;
  await assert.rejects(ended().check(), web.ConfirmEncryptionOff);
});

test("a device knows when everything was sealed", async () => {
  const state = server();
  const recovery = web.newRecoveryKey();
  state.vault = vaultOf(next, recovery);
  const open = async () => {
    const opened = new web.Session(account("complete"));
    await opened.check();
    await opened.unlock({ kind: "recovery_key", recovery });
    return opened;
  };
  const first = await open();
  assert.equal(first.complete, false);
  first.complete = true;
  assert.equal((await open()).complete, true);
  first.forget();
  assert.equal((await open()).complete, false);
});

test("records with an earlier key can be left out", async () => {
  const state = await sealedServer();
  state.plain = new Map([[other, parts().get(home)]]);
  await web.resealRecords(session, quiet);
  const head = { id: child, home, version: 9 };
  Object.assign(state.sealed.get(child), {
    version: 9,
    envelope: web.sealPart(old, head, parts().get(child)),
  });
  const found = await web.findUnsealed(session);
  assert.deepEqual(found, { homes: [home], stale: [child] });
  const store = new web.Store(next, async () => true, new Set(found.stale));
  await store.refresh();
  assert.deepEqual(
    store.damaged.map(({ id }) => id),
    [child]
  );
  assert.equal(store.all("option").length, 1);
});

test("an AI edit cannot choose the photo that is sent next", async () => {
  const state = await sealedServer();
  const store = new web.Store(old, async () => true);
  await store.refresh();
  const { design } = parts().get(option).value;
  const change = {
    room: 0,
    kind: "finish",
    side: "north",
    color: "#ffffff",
    width: 4000,
    depth: 0,
    height: 2400,
    offset: 0,
    reference: null,
    crop: null,
  };
  const ask = (changes, layout = design.layout) => {
    state.edit = { summary: "White wall", design: { ...design, layout, changes } };
    return store.editOption(home, option, { room: 0, instruction: "White wall", reference: null });
  };
  const before = state.sealed.size;
  for (const changes of [
    [],
    [{ ...change, reference: photo }],
    [{ ...change, reference: photo }, change],
    [{ ...change, room: 1 }],
  ])
    await assert.rejects(ask(changes), { code: "EDIT_REFUSED" });
  assert.equal(state.sealed.size, before);

  const layout = { ...design.layout, questions: ["Another plan?"] };
  const made = await ask([change], layout);
  assert.equal(state.sealed.size, before + 1);
  assert.deepEqual(made.layout, design.layout);
  assert.equal(made.changes.length, 1);
});
