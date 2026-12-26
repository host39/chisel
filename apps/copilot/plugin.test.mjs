// Exercise the packaged module with the locked SDK's test host. No real network or credentials.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";

const metadata = JSON.parse(
  execFileSync(
    "cargo",
    ["metadata", "--locked", "--format-version=1", "--filter-platform", "wasm32-unknown-unknown"],
    { maxBuffer: 16 * 1024 * 1024 }
  )
);
const kit = metadata.packages.find(({ name }) => name === "copilot-plugin");
const { start } = await import(pathToFileURL(join(dirname(kit.manifest_path), "tests/host.mjs")));
const module = await readFile(process.env.CHISEL_PLUGIN);

// Use the official bindings that make wasm generates for the web client.
const directory = resolve("apps/web/node_modules/@rsauth/vault/pkg");
const vault = await import(pathToFileURL(join(directory, "rsauth_vault_wasm.js")));
await vault.default({
  module_or_path: await readFile(join(directory, "rsauth_vault_wasm_bg.wasm")),
});

const address = "https://chisel.example";
const username = "fixture";
const account = crypto.randomUUID();
const project = crypto.randomUUID();
const option = crypto.randomUUID();
const place = vault.memoryPlace(address, username);
const keys = vault.generateKeys();
const previous = vault.generateKeys();
const replacement = vault.generateKeys();
const created = "2026-01-02T03:04:05Z";
const home = { name: "Sample", context: "Fixture notes", archived: false, updated: created };
const design = {
  parent: null,
  author: "conversation",
  summary: "First plan",
  request: null,
  created,
  pending: false,
  kept: false,
  design: {
    layout: {
      rooms: [{ name: "Hall", x: 0, y: 0, width: 4000, depth: 3000, confidence: 90, openings: [] }],
      estimated: false,
      questions: [],
    },
    changes: [],
    source: "plan",
  },
};

function header(key, epoch) {
  const slot = vault.recoverySlot(key, vault.newSlotId(), "Recovery", vault.newRecoveryKey());
  return vault.createVault(key, vault.generateIdentity(account), [slot], null, epoch);
}

// Model a normal rotation so the old record is genuinely retired and still readable
// by the owning application, even though the plugin must leave it out.
const earlier = header(previous, 2);
const sharing = { ...earlier.sharing, revision: 1 };
const state = vault.openSharing(sharing, previous, account, 0, "only_my_devices");
const { header: current, rotation } = vault.rotate(
  keys,
  previous,
  earlier,
  [vault.recoverySlot(keys, vault.newSlotId(), "Recovery", vault.newRecoveryKey())],
  earlier.epoch,
  { ...state, revision: sharing.revision },
  null
);
const retiredKey = {
  kid: earlier.kid,
  epoch: rotation.epoch,
  nextKid: current.kid,
  seal: rotation.retiredSeal,
  wrap: rotation.retiredWrap,
};
const history = JSON.stringify(vault.standing(keys, null, current, []).memory);

function record(key, kind, id, owner, value) {
  const version = 2;
  const content = JSON.stringify({ home: owner, version, value });
  const envelope = vault.sealJson(key, "chisel/record/v1", kind, id, content);
  return {
    head: { id, kind, home: project, version, kid: envelope.kid },
    item: { id, version, envelope },
  };
}

function answer(status, value) {
  return { status, body: Buffer.from(JSON.stringify(value)).toString("base64") };
}

async function inspect({
  status = 200,
  vaultHeader = current,
  retired = [],
  key = keys,
  owner = project,
  headVersion = 2,
  rowVersion = 2,
} = {}) {
  const entries = [
    record(keys, "home", project, project, home),
    record(key, "option", option, owner, design),
  ];
  entries[1].head.version = headVersion;
  entries[1].item.version = rowVersion;
  const routes = new Map([
    ["GET /auth/vault", answer(status, status === 200 ? { data: vaultHeader } : {})],
    ["GET /auth/vault/retired", answer(200, { items: retired })],
    ["GET /encrypted", answer(200, { data: { records: entries.map((entry) => entry.head) } })],
    ["POST /encrypted/read", answer(200, { items: entries.map((entry) => entry.item) })],
  ]);
  const requests = [];
  const storage = new Map([[place, history]]);
  const secrets = new Map([
    ["username", username],
    ["session", JSON.stringify({ place, account, keys, token: "fixture", device: null })],
  ]);
  function host({ type, key, value, method, url }) {
    switch (type) {
      case "address":
        return address;
      case "readSecret":
        return secrets.get(key);
      case "writeSecret":
        return void secrets.set(key, value);
      case "read":
        return storage.get(key);
      case "write":
        return void storage.set(key, value);
      case "fetch": {
        const route = `${method} ${new URL(url).pathname}`;
        requests.push(route);
        return routes.get(route);
      }
      default:
        throw new Error("Unexpected host request");
    }
  }

  const reply = Promise.withResolvers();
  const receive = await start(module, host, reply.resolve);
  receive({
    jsonrpc: "2.0",
    id: 1,
    method: "tools/call",
    params: { name: "inspect_home", arguments: { project } },
  });
  const { result } = await reply.promise;
  assert.ok(storage.get(place) === history, "device history changed");
  return { result, requests, retained: Boolean(JSON.parse(secrets.get("session"))?.keys) };
}

const lookup = ["GET /auth/vault"];
const checked = [...lookup, "GET /auth/vault/retired"];
const listed = [...checked, "GET /encrypted"];
const opened = [...listed, "POST /encrypted/read"];

test("a verified vault opens a matching home and option", async () => {
  const { result, requests } = await inspect();
  assert.deepEqual(requests, opened);
  assert.ok(!result.isError);
  const output = JSON.parse(result.content[0].text.split("\n")[0]);
  assert.equal(output.notes, home.context);
  assert.equal(output.options[0].id, option);
});

for (const [name, fixture, expected, retained] of [
  ["temporarily unavailable vault", { status: 503 }, lookup, true],
  ["missing vault", { status: 404 }, lookup, false],
  ["older vault", { vaultHeader: header(keys, 2) }, checked, true],
  ["unrelated replacement key", { vaultHeader: header(replacement, 4) }, checked, true],
  [
    "account started over",
    { vaultHeader: header(replacement, 4), retired: [{ kid: current.kid, epoch: 3 }] },
    checked,
    false,
  ],
  ["retired record key", { key: previous, retired: [retiredKey] }, listed, true],
  ["option moved between homes", { owner: crypto.randomUUID() }, opened, true],
  ["version differs from sealed content", { headVersion: 3, rowVersion: 3 }, opened, true],
  ["row version differs from listing", { rowVersion: 3 }, opened, true],
]) {
  test(`inspect_home stops when checking the response (${name})`, async () => {
    const outcome = await inspect(fixture);
    assert.deepEqual(outcome.requests, expected);
    assert.equal(outcome.result.isError, true);
    assert.equal(outcome.retained, retained);
    assert.ok(!JSON.stringify(outcome.result).includes(home.context));
  });
}
