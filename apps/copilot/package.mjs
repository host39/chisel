import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

const directory = process.argv[2];
const path = "chisel.wasm";
const bytes = await readFile(join(directory, path));
assert(bytes.length <= 4 * 1024 * 1024, "Module exceeds Copilot's four MiB limit");
const tools = JSON.parse(await readFile(new URL("./tools.json", import.meta.url), "utf8"));
const unexpected = () => assert.fail("Tool discovery must not access the device");
let reply;
const compiled = await WebAssembly.compile(bytes);
for (const entry of WebAssembly.Module.imports(compiled)) {
  assert.equal(entry.module, "copilot");
  assert(["send", "request", "random", "now"].includes(entry.name));
}
const instance = await WebAssembly.instantiate(compiled, {
  copilot: {
    request: unexpected,
    now: unexpected,
    random: unexpected,
    send(offset, length) {
      reply = JSON.parse(
        new TextDecoder().decode(new Uint8Array(instance.exports.memory.buffer, offset, length))
      );
    },
  },
});
function ask(id, method, params) {
  const call = new TextEncoder().encode(JSON.stringify({ jsonrpc: "2.0", id, method, params }));
  const offset = instance.exports.copilot_allocate(call.length);
  new Uint8Array(instance.exports.memory.buffer, offset, call.length).set(call);
  instance.exports.copilot_receive(offset, call.length);
  assert.equal(reply.id, id);
  return reply.result;
}

assert.deepEqual(ask(1, "tools/list", {}).tools, tools);
// Invalid arguments must fail before touching authentication, storage or the network.
assert.equal(ask(2, "tools/call", { name: "edit_room", arguments: {} }).isError, true);
assert.equal(
  ask(3, "tools/call", { name: "inspect_home", arguments: { project: "invalid" } }).isError,
  true
);
assert.equal(
  ask(4, "tools/call", { name: "list_homes", arguments: { unexpected: 1 } }).isError,
  true
);
const version = /^version = "([^"]+)"$/m.exec(await readFile("Cargo.toml", "utf8"))[1];
const plugin = {
  id: "chisel",
  type: "wasm",
  name: "Chisel",
  version,
  path,
  description: "Read homes and propose room edits for review. Runs on your device.",
  address: "Chisel API address, including /api if needed",
  size: bytes.length,
  sha256: createHash("sha256").update(bytes).digest("hex"),
  secrets: [
    { name: "username", label: "Username" },
    { name: "password", label: "Sign-in password (used once)", optional: true },
    {
      name: "passphrase",
      label: "Encryption passphrase or recovery key (used once)",
      optional: true,
    },
  ],
  tools,
};
const manifest = { schemaVersion: 1, name: "Chisel", plugins: [plugin] };
await writeFile(join(directory, "copilot-plugins.json"), `${JSON.stringify(manifest, null, 2)}\n`);
