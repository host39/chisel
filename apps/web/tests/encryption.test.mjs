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

test("replacing the key survives a lost request at every point", () =>
  everywhere(async (...cut) => {
    const state = await sealedServer(...cut);
    await again(() => web.resealRecords(session, quiet));
    await assertSealed(state, next);
    return state;
  }));

test("a record still listed under the earlier key is left out after one pass", async () => {
  const state = await sealedServer();
  await web.resealRecords(session, quiet);
  state.earlier = { id: child, kid: web.keyId(old) };
  const writes = state.writes;
  const before = state.count;
  const stuck = await web.resealRecords(session, quiet);
  assert.deepEqual([...stuck], [child]);
  assert.equal(state.writes, writes + 1);
  assert.equal(state.count - before, 3);
  await assertSealed(state, next);
});

test("a finished pass keeps damaged IDs apart from unexpected old-key records", async (t) => {
  const storage = localStorageFor(t);
  const state = await sealedServer();
  const recovery = web.newRecoveryKey();
  state.vault = vaultOf(next, recovery);
  const open = async () => {
    const current = new web.Session(account("Damaged"));
    t.after(() => current.close());
    await current.check();
    await current.unlock({ kind: "recovery_key", recovery });
    t.mock.method(current, "allKeys", session.allKeys);
    return current;
  };

  const earlier = state.sealed.get(photo);
  state.sealed.get(child).envelope = state.sealed.get(option).envelope;
  const interrupted = await open();
  await assert.rejects(
    web.prepareRecords(interrupted, (done) => {
      if (done === 1) throw new Error("interrupted");
    }),
    /interrupted/
  );
  assert.equal(interrupted.finished, undefined);
  interrupted.close();

  const first = await open();
  const result = await web.prepareRecords(first, quiet);
  assert.deepEqual(result, { kind: "ready", stuck: new Set([child]) });
  assert.equal(first.complete, false);
  assert.deepEqual(JSON.parse(storage.getItem("chisel.sealed.http://localhost:3000/.damaged")), {
    kid: web.keyId(next),
    stuck: [child],
  });
  assert.equal(state.sealed.get(photo).envelope.kid, web.keyId(next));
  first.close();

  const later = await open();
  assert.deepEqual(await web.prepareRecords(later, quiet), result);
  state.sealed.set(photo, earlier);
  const writes = state.writes;
  const question = await web.prepareRecords(later, quiet);
  assert.equal(question.kind, "unexpected");
  assert.equal(state.writes, writes);
  const leave = await web.prepareRecords(later, quiet, { ...question, choice: "leave" });
  assert.deepEqual(leave, { kind: "ready", stuck: new Set([child, photo]) });
  assert.equal(state.writes, writes);
  assert.equal(state.sealed.get(photo), earlier);

  const again = await open();
  const before = state.writes;
  const prompt = await web.prepareRecords(again, quiet);
  assert.equal(prompt.kind, "unexpected");
  const add = { ...prompt, choice: "add" };
  state.sealed.set(photo, { ...earlier, version: earlier.version + 1 });
  assert.equal((await web.prepareRecords(again, quiet, add)).kind, "unexpected");
  assert.equal(state.writes, before);
  state.sealed.set(photo, earlier);
  assert.deepEqual(await web.prepareRecords(again, quiet, add), result);
  assert.equal(state.sealed.get(photo).envelope.kid, web.keyId(next));
  assert.equal(state.sealed.get(child).envelope.kid, web.keyId(old));
});

test("a changed record is left out as damaged", async () => {
  const state = await sealedServer();
  state.sealed.get(child).envelope = state.sealed.get(option).envelope;
  const store = new web.Store(old, async () => true);
  await store.refresh();
  assert.deepEqual(
    store.damaged.map(({ id }) => id),
    [child]
  );
  assert.equal(store.all("option").length, 1);

  assert.equal(state.sealed.size, 5);
});

/** The vault of an account as the server stores it. */
function vaultOf(keys, recovery, epoch = 3) {
  const slot = web.recoverySlot(keys, web.newSlotId(), "Recovery Key", recovery);
  const vault = web.createVault(keys, web.generateIdentity(home), [slot], null, epoch);
  return stored(vault);
}

function stored(vault) {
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

test("first sign-in creates a server slot, closing rotates and reopening keeps the new key", async (t) => {
  localStorageFor(t);
  const session = new web.Session(account("New"));
  t.after(() => session.close());
  // Only a public recipient is needed to exercise the client requests.
  const recipient = new web.DeviceKey();
  t.after(() => recipient.free());
  const state = server();
  const fallback = globalThis.fetch;
  let created;
  let rotated;
  let allowed;
  let groups = [{ id: other, kid: web.keyId(old), epoch: 1, manager: true, accepted: true }];
  globalThis.fetch = async (url, options) => {
    const path = new URL(url).pathname;
    const data = (data) => Response.json({ data });
    if (path === "/auth/vault/server") return data({ publicKey: recipient.publicKey() });
    if (path === "/auth/vault/next") return data({ epoch: 1 });
    if (path === "/auth/sharing") return data({ ...created.sharing, revision: 1 });
    if (path === "/auth/sharing/groups")
      return Response.json({ items: groups, total: groups.length });
    const route = `${options.method} ${path}`;
    if (route === "POST /auth/vault") created = JSON.parse(options.body);
    else if (path === "/auth/vault/rotate") rotated = JSON.parse(options.body);
    else if (route === "PATCH /auth/vault") allowed = JSON.parse(options.body);
    else return fallback(url, options);
    return new Response(null, { status: 204 });
  };
  assert.equal(await session.check(), "unlocked");
  assert.ok(created.serverKey);
  assert.equal(session.serverSlot.kind, "server");
  const original = session.header.kid;
  await assert.rejects(
    session.rotate({ password: false, recovery: web.newRecoveryKey() }),
    /Leave shared groups/
  );
  assert.equal(rotated, undefined);
  assert.equal(session.header.kid, original);
  groups = [];
  await session.rotate({ password: false, recovery: web.newRecoveryKey() });
  assert.equal(session.serverSlot, undefined);
  assert.equal(rotated.serverKey, undefined);
  assert.notEqual(rotated.kid, original);
  assert.notDeepEqual(rotated.sharing.publicKey, created.sharing.publicKey);
  assert.equal(web.remembered("New").access, "only_my_devices");
  await session.allowServer();
  assert.ok(allowed.serverKey);
  assert.equal(session.header.kid, rotated.kid);
  assert.equal(web.remembered("New").access, "server");
  assert.equal(state.writes, 0);
});

test("a device-only account stays closed until unlocked and remembers a verified vault", async (t) => {
  const state = server();
  const recovery = web.newRecoveryKey();
  const user = account("Owner");
  const session = new web.Session(user);
  t.after(() => session.close());
  state.vault = vaultOf(next, recovery);
  assert.equal(await session.check(), "locked");
  assert.throws(() => session.keys, /locked/);
  await session.unlock({ kind: "recovery_key", recovery });
  assert.equal(await session.check(), "unlocked");
  assert.equal(session.keys, next);
  const known = web.remembered(user.username);
  assert.equal(known.access, "only_my_devices");
  assert.equal(known.epoch, 3);
  const writes = state.writes;
  state.vault = vaultOf(next, recovery, 2);
  await assert.rejects(session.check(), { name: "Rollback" });
  state.vault = null;
  await assert.rejects(session.check(), { name: "Unproven" });
  assert.deepEqual(web.remembered(user.username), known);
  assert.equal(state.writes, writes);
  assert.equal(session.keys, next);
  state.vault = vaultOf(next, recovery);
  assert.equal(await session.check(), "unlocked");
});

test("plaintext records and an off state cannot open the encrypted workspace", async (t) => {
  let data;
  t.mock.method(globalThis, "fetch", async () => Response.json({ data }));
  for (const body of [
    { records: [], homes: [home], ending: null },
    { records: [], enabled: false },
  ]) {
    data = body;
    await assert.rejects(web.findUnsealed(session), { name: "ZodError" });
  }
});

test("a missing vault after a locked sign-in cannot be mistaken for first use", async (t) => {
  const state = server();
  const user = account("first-lock");
  const first = new web.Session(user);
  const later = new web.Session(user);
  t.after(() => {
    first.close();
    later.close();
  });
  state.vault = vaultOf(next, web.newRecoveryKey());
  assert.equal(await first.check(), "locked");
  state.vault = null;
  await assert.rejects(later.check(), /vault is missing/);
  assert.equal(state.writes, 0);
});

test("an unavailable vault endpoint never creates a new account", async (t) => {
  const session = new web.Session(account("offline"));
  t.after(() => session.close());
  t.mock.method(globalThis, "fetch", async () => new Response(null, { status: 404 }));
  await assert.rejects(session.check(), { status: 404 });
  assert.throws(() => session.keys, /locked/);
});

test("a device knows when everything was sealed", async (t) => {
  const storage = localStorageFor(t);
  const state = server();
  const recovery = web.newRecoveryKey();
  state.vault = vaultOf(next, recovery);
  const open = async () => {
    const opened = new web.Session(account("complete"));
    t.after(() => opened.close());
    await opened.check();
    await opened.unlock({ kind: "recovery_key", recovery });
    return opened;
  };
  const first = await open();
  assert.equal(first.complete, false);
  first.finish(new Set());
  assert.equal((await open()).complete, true);
  first.finish(new Set([child]));
  const later = await open();
  assert.equal(later.complete, false);
  assert.deepEqual(later.finished, new Set([child]));

  // The key ID alone fits. Retain the completed pass and ask about all older records.
  const store = storage.setItem;
  storage.setItem = (key, value) => {
    if (value.length > 32) throw new Error("quota");
    store(key, value);
  };
  later.finish(new Set([child, photo]));
  assert.deepEqual(later.finished, new Set());
});

test("records with an earlier key can be left out", async () => {
  const state = await sealedServer();

  await web.resealRecords(session, quiet);
  const head = { id: child, home, version: 9 };
  Object.assign(state.sealed.get(child), {
    version: 9,
    envelope: web.sealPart(old, head, parts().get(child)),
  });
  const found = (await web.findUnsealed(session)).map(({ id }) => id);
  assert.deepEqual(found, [child]);
  const store = new web.Store(next, async () => true, new Set(found));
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

function localStorageFor(t) {
  const values = new Map();
  const storage = {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: (key) => values.delete(key),
  };
  window.localStorage = storage;
  t.after(() => {
    delete window.localStorage;
  });
  return storage;
}

function rotateFixture(state, body) {
  const current = state.vault;
  if (state.lostBefore) throw new TypeError("lost");
  const next = body;
  state.vault = stored({ ...next, epoch: next.epoch + 1 });
  state.retired.push({
    retiredAt: current.updatedAt,
    kid: current.kid,
    epoch: next.epoch,
    nextKid: next.kid,
    seal: next.retiredSeal,
    wrap: next.retiredWrap,
  });
  if (state.lostClose) throw new TypeError("lost");
}
function grant(state, session, body) {
  assert.equal(session.grantUncertain, true);
  if (state.conflict)
    return Response.json({ error: "Conflict", code: "VAULT_CONFLICT" }, { status: 409 });
  const { add, seal, epoch } = body;
  state.vault = stored({
    ...state.vault,
    slots: [...state.vault.slots, ...add],
    seal,
    epoch: epoch + 1,
  });
  throw new TypeError("lost");
}

/** All headers and changes come from real local vault operations. Lose only the HTTP reply. */
async function accessFixture(t, username) {
  const storage = localStorageFor(t);
  const connect = () => {
    const session = new web.Session(account(username));
    t.after(() => session.close());
    return session;
  };
  const recipient = new web.DeviceKey();
  t.after(() => recipient.free());
  const state = server();
  const fallback = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, options) => {
    const path = new URL(url).pathname;
    const route = `${options.method ?? "GET"} ${path}`;
    calls.push(route);
    const data = (data) => Response.json({ data });
    switch (path) {
      case "/auth/vault/server":
        return data({ publicKey: recipient.publicKey() });
      case "/auth/vault/next":
        return data({ epoch: state.nextEpoch ?? 1 });
      case "/auth/sharing":
        return data({ ...state.vault.sharing, revision: state.vault.sharing.revision + 1 });
      case "/auth/sharing/groups":
        return Response.json({ items: [], total: 0 });
    }
    switch (route) {
      case "POST /auth/vault/start-over":
        assert.deepEqual(JSON.parse(options.body), { kid: state.vault.kid });
        if (state.reauth)
          return Response.json(
            { error: "Sign in again", code: "REAUTH_REQUIRED" },
            { status: 401 }
          );
        resetFixture(state);
        break;
      case "POST /auth/vault":
        state.vault = stored(JSON.parse(options.body));
        break;
      case "POST /auth/vault/rotate":
        rotateFixture(state, JSON.parse(options.body));
        if (state.relayStatus) return new Response(null, { status: state.relayStatus });
        break;
      case "PATCH /auth/vault":
        return grant(state, session, JSON.parse(options.body));
      default:
        return fallback(url, options);
    }
    return new Response(null, { status: 204 });
  };
  const session = connect();
  assert.equal(await session.check(), "unlocked");
  return { state, session, connect, calls, storage };
}
const secrets = () => ({ password: true, recovery: web.newRecoveryKey() });

test("a refused server grant is attempted once and warned about until verified replacement", async (t) => {
  const { session, state, calls, connect } = await accessFixture(t, "Refused");
  await session.rotate(secrets());
  assert.equal(calls.at(-1), "POST /auth/vault/rotate");
  const closed = session.header.kid;
  state.conflict = true;
  const start = calls.length;
  await assert.rejects(session.allowServer(), { code: "VAULT_CONFLICT" });
  assert.deepEqual(calls.slice(start), ["GET /auth/vault/server", "PATCH /auth/vault"]);
  session.close();
  const later = connect();
  assert.equal(await later.check(), "locked");
  assert.equal(await later.unlockWithPassword(), true);
  assert.equal(later.grantUncertain, true);
  await later.rotate(secrets());
  assert.notEqual(later.header.kid, closed);
  assert.equal(later.grantUncertain, false);
});

test("a lost server grant clears only after checking the new header", async (t) => {
  const { session } = await accessFixture(t, "Granted");
  await session.rotate(secrets());
  await assert.rejects(session.allowServer(), /lost/);
  assert.equal(session.grantUncertain, true);
  assert.equal(await session.check(), "unlocked");
  assert.equal(session.serverSlot.kind, "server");
  assert.equal(session.grantUncertain, false);
});

test("after a lost closing reply a fresh sign-in verifies the rotated key locally", async (t) => {
  const { session, state, connect, calls } = await accessFixture(t, "Closing");
  state.lostClose = true;
  await assert.rejects(session.rotate(secrets()), /lost/);
  session.close();
  const later = connect();
  assert.equal(await later.check(), "locked");
  assert.equal(await later.unlockWithPassword(), true);
  assert.equal(web.remembered("Closing").access, "only_my_devices");
  assert.equal(calls.includes("POST /auth/vault/open"), false);
});

test("site storage is required before disclosing the key", async (t) => {
  const { session, storage, calls } = await accessFixture(t, "Storage");
  await session.rotate(secrets());
  storage.setItem = () => {
    throw new Error("storage");
  };
  await assert.rejects(session.allowServer(), /Enable site storage/);
  assert.equal(calls.includes("PATCH /auth/vault"), false);
});

test("an interrupted switch never asks for the old server key automatically", async (t) => {
  const { session, state, calls } = await accessFixture(t, "Interrupted");
  state.lostBefore = true;
  await assert.rejects(session.rotate(secrets()), /lost/);
  await assert.rejects(session.check());
  assert.equal(session.canKeepServer, true);
  assert.equal(calls.includes("POST /auth/vault/open"), false);
  session.keepServer();
  assert.equal(await session.check(), "unlocked");
  assert.equal(session.serverSlot.kind, "server");
});

test("a failed local write does not hide the latest verified key behind the old stored value", async (t) => {
  const { session, storage } = await accessFixture(t, "Fallback");
  await session.rotate(secrets());
  const first = session.header.kid;
  storage.setItem = () => {
    throw new Error("storage");
  };
  await session.rotate(secrets());
  assert.notEqual(first, session.header.kid);
  assert.equal(web.remembered("Fallback").kid, session.header.kid);
});

test("a delayed offer of server access does not follow a concurrent rotation", async (t) => {
  const { session, calls } = await accessFixture(t, "Concurrent");
  await session.rotate(secrets());
  const hold = Promise.withResolvers();
  const fallback = globalThis.fetch;
  globalThis.fetch = async (url, options) => {
    if (new URL(url).pathname === "/auth/vault/server") await hold.promise;
    return fallback(url, options);
  };
  const offer = session.allowServer();
  await session.rotate(secrets());
  hold.resolve();
  await assert.rejects(offer, /vault changed/);
  assert.equal(calls.includes("PATCH /auth/vault"), false);
});

test("a delayed unlock cannot replace a newer verified history on this device", async (t) => {
  const { session, connect } = await accessFixture(t, "Delayed");
  await session.rotate(secrets());
  const otherSession = connect();
  assert.equal(await otherSession.check(), "locked");
  const started = Promise.withResolvers();
  const hold = Promise.withResolvers();
  const fallback = globalThis.fetch;
  globalThis.fetch = async (url, options) => {
    const response = await fallback(url, options);
    if (new URL(url).pathname === "/auth/vault/retired") {
      started.resolve();
      await hold.promise;
    }
    return response;
  };
  const unlocking = otherSession.unlockWithPassword();
  await started.promise;
  await session.rotate(secrets());
  hold.resolve();
  await assert.rejects(unlocking);
  assert.equal(web.remembered("Delayed").kid, session.header.kid);
});

for (const status of [408, 502]) {
  test(`an ambiguous ${status} closing response keeps the target until local verification`, async (t) => {
    const { session, state, calls } = await accessFixture(t, `Relay${status}`);
    state.relayStatus = status;
    await assert.rejects(session.rotate(secrets()), { status });
    assert.equal(session.closingUnconfirmed, true);
    assert.equal(await session.check(), "locked");
    assert.equal(await session.unlockWithPassword(), true);
    assert.equal(session.closingUnconfirmed, false);
    assert.equal(calls.includes("POST /auth/vault/open"), false);
  });
}

test("an unrelated header after an interrupted switch requires help", async (t) => {
  const { session, state } = await accessFixture(t, "Other");
  state.lostClose = true;
  await assert.rejects(session.rotate(secrets()), /lost/);
  state.vault = vaultOf(next, web.newRecoveryKey());
  await assert.rejects(session.check(), /another unlocked device/);
  assert.equal(session.canKeepServer, false);
  assert.equal(session.closingUnconfirmed, true);
});

function resetFixture(state) {
  const { kid, epoch, updatedAt } = state.vault;
  state.retired.push({ kid, epoch, retiredAt: updatedAt });
  state.vault = null;
}

test("Start Over deletes only the displayed vault, then opens a new one", async (t) => {
  const { session, state, connect, calls } = await accessFixture(t, "StartOver");
  await session.rotate(secrets());
  const { kid, epoch } = state.vault;
  session.close();
  const locked = connect();
  assert.equal(await locked.check(), "locked");
  await assert.rejects(locked.startOver("changed"));
  assert.equal(calls.includes("POST /auth/vault/start-over"), false);
  state.reauth = true;
  await assert.rejects(locked.startOver(kid), { code: "REAUTH_REQUIRED" });
  assert.equal(web.remembered("StartOver").kid, kid);
  state.reauth = false;
  const fresh = connect();
  assert.equal(await fresh.check(), "locked");
  await fresh.startOver(kid);
  assert.equal(state.vault, null);
  assert.equal(await fresh.check(), "unlocked");
  assert.notEqual(state.vault.kid, kid);
  assert.equal(state.vault.epoch, epoch + 1);
  assert.equal(web.remembered("StartOver").access, "server");
});

test("a reported reset requires this device’s confirmation before replacing verified history", async (t) => {
  const { session, state, connect } = await accessFixture(t, "ConfirmReset");
  await session.rotate(secrets());
  const { kid, epoch } = state.vault;
  resetFixture(state);
  await assert.rejects(session.check(), { name: "StartedOver" });
  assert.equal(web.remembered("ConfirmReset").kid, kid);
  assert.equal(state.vault, null);
  session.confirmReset();
  assert.equal(web.remembered("ConfirmReset"), null);
  session.close();
  const fresh = connect();
  assert.equal(await fresh.check(), "unlocked");
  assert.equal(state.vault.epoch, epoch + 1);
});

test("a remembered server vault can be recreated above both epoch floors", async (t) => {
  const { session, state, connect } = await accessFixture(t, "PreviousServer");
  session.close();
  state.vault = null;
  assert.equal(await connect().check(), "unlocked");
  assert.equal(state.vault.epoch, 2);
  resetFixture(state);
  state.nextEpoch = 8;
  assert.equal(await connect().check(), "unlocked");
  assert.equal(state.vault.epoch, 8);
});

test("a locked sign-in needs evidence for that vault, not an earlier reset", async (t) => {
  const { session, state, connect } = await accessFixture(t, "PendingReset");
  resetFixture(state);
  session.close();
  state.vault = vaultOf(next, web.newRecoveryKey());
  assert.equal(await connect().check(), "locked");
  const closed = state.vault;
  state.vault = null;
  await assert.rejects(connect().check(), /vault is missing/);
  state.vault = closed;
  resetFixture(state);
  assert.equal(await connect().check(), "unlocked");
});

test("a later reset can resolve an interrupted device-only switch with confirmation", async (t) => {
  const { session, state, connect } = await accessFixture(t, "LostBeforeReset");
  state.lostClose = true;
  await assert.rejects(session.rotate(secrets()), /lost/);
  session.close();
  const locked = connect();
  resetFixture(state);
  await assert.rejects(locked.check(), { name: "StartedOver" });
  assert.equal(locked.closingUnconfirmed, true);
  locked.confirmReset();
  assert.equal(locked.closingUnconfirmed, false);
  assert.equal(await locked.check(), "unlocked");
});

test("saved photo credit uses known maker fields without guessing the current connection", () => {
  const maker = { provider: "Example Images", requestedModel: "studio", servedModel: "studio-v2" };
  assert.equal(web.photoCredit(maker), "AI photo from studio-v2 on Example Images");
  assert.equal(
    web.photoCredit({
      provider: "Built-in example",
      requestedModel: "Pre-rendered",
      servedModel: null,
    }),
    "Built-in example"
  );
  assert.equal(
    web.photoCredit({ ...maker, servedModel: null }),
    "AI photo from studio on Example Images"
  );
});

test("saved and generated photos require a named provider and requested model", () => {
  const saved = parts().get(view).value;
  const generated = { ...saved, image: btoa(pictures[view]) };
  for (const [schema, value] of [
    [web.viewCopySchema, saved],
    [web.viewImageSchema, generated],
  ]) {
    assert.ok(schema.safeParse(value).success);
    for (const field of ["provider", "requestedModel"]) {
      for (const invalid of ["", "  ", "a\nb", "é".repeat(101)]) {
        assert.equal(schema.safeParse({ ...value, [field]: invalid }).success, false);
      }
    }
  }
});

test("a reused picture sends the prior maker and keeps it after reopening", async (t) => {
  await sealedServer();
  const maker = { provider: "Example AI", requestedModel: "painter", servedModel: "painter-2025" };
  const fallback = globalThis.fetch;
  let previous;
  t.mock.method(globalThis, "fetch", async (url, options) => {
    if (new URL(url).pathname !== "/encrypted/ai/photograph") return fallback(url, options);
    previous = JSON.parse(options.body).previous;
    return Response.json({ data: { ...previous, room: 0, side: "north" } });
  });
  const store = new web.Store(old, async () => true);
  await store.refresh();
  const signal = new AbortController().signal;
  const camera = { room: 0, side: "north" };
  const made = await store.roomPhoto(home, child, camera, signal, true);
  const { image, design, ...sent } = previous;
  assert.deepEqual(sent, maker);
  assert.deepEqual(design, parts().get(option).value.design);
  assert.equal(atob(image), pictures[view]);
  assert.deepEqual(made.maker, maker);
  const reopened = new web.Store(old, async () => false);
  await reopened.refresh();
  const saved = await reopened.roomPhoto(home, child, camera, signal, false);
  assert.deepEqual(saved.maker, maker);
  assert.equal(await saved.blob.text(), pictures[view]);
});
