import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:http";
import { text } from "node:stream/consumers";
import test from "node:test";
import opaque from "@serenity-kit/opaque";

const username = "test-account";
const password = randomUUID();
const token = randomUUID();
const version = "2025-11-25";
const initialize = {
  jsonrpc: "2.0",
  id: 0,
  method: "initialize",
  params: { protocolVersion: version },
};
const notification = { jsonrpc: "2.0", method: "notifications/initialized" };
const list = { jsonrpc: "2.0", id: "tools", method: "tools/list" };

async function run(origin, frames = [initialize, notification, list], server = "") {
  const child = spawn(process.execPath, ["dist/chisel-mcp.cjs"], {
    cwd: import.meta.dirname,
    env: {
      CHISEL_MCP_URL: origin,
      CHISEL_MCP_PUBLIC_URL: server,
      CHISEL_MCP_USERNAME: username,
      CHISEL_MCP_PASSWORD: password,
    },
    timeout: 15000,
  });
  let stdout = "",
    stderr = "";
  child.stdout.on("data", (chunk) => {
    stdout += chunk;
  });
  child.stderr.on("data", (chunk) => {
    stderr += chunk;
  });
  const done = once(child, "close");
  child.stdin.end(frames.map((frame) => `${JSON.stringify(frame)}\n`).join(""));
  const [code] = await done;
  for (const secret of [username, password, token]) assert.ok(!(stdout + stderr).includes(secret));
  return { code, stdout, stderr };
}

async function serve(t, handler) {
  const server = createServer(handler).listen(0, "127.0.0.1");
  t.after(() => server.close());
  await once(server, "listening");
  return `http://127.0.0.1:${server.address().port}`;
}

/** 200 for the right password in a sign-in that was made for `server`. */
function answerTo({ serverLoginState }, { credentialFinalization, serverProof }, server) {
  const { sessionKey } = opaque.server.finishLogin({
    serverLoginState,
    finishLoginRequest: credentialFinalization,
  });
  const proof = createHash("sha256").update(`${server}\n${sessionKey}`).digest("base64url");
  return serverProof === proof ? 200 : 401;
}

test("refuses plaintext remote origins, embedded credentials and URL parameters", async () => {
  for (const url of [
    "http://192.0.2.1",
    `https://${username}:${password}@localhost`,
    "https://localhost/?secret=1",
  ]) {
    const { code, stdout } = await run(url);
    assert.equal(code, 1);
    assert.equal(stdout, "");
  }
});

test("does not follow login redirects", async (t) => {
  const paths = [];
  const origin = await serve(t, (req, res) => {
    paths.push(req.url);
    res.writeHead(307, { Location: "/redirect" }).end();
  });
  assert.equal((await run(origin)).code, 1);
  assert.deepEqual(paths, ["/auth/opaque/login/start"]);
});

test("uses a dedicated session, keeps notifications silent and logs out on EOF and error", async (t) => {
  await opaque.ready;
  const serverSetup = opaque.server.createSetup();
  const client = opaque.client.startRegistration({ password });
  const { registrationResponse } = opaque.server.createRegistrationResponse({
    serverSetup,
    userIdentifier: username,
    registrationRequest: client.registrationRequest,
  });
  const { registrationRecord } = opaque.client.finishRegistration({
    password,
    registrationResponse,
    clientRegistrationState: client.clientRegistrationState,
  });
  const now = new Date().toISOString();
  const user = {
    id: randomUUID(),
    username,
    displayName: username,
    role: "user",
    disabled: false,
    pending: false,
    createdAt: now,
    updatedAt: now,
  };
  let login,
    server,
    logouts = 0;
  const origin = await serve(t, async (req, res) => {
    const raw = await text(req);
    assert.ok(!raw.includes(password));
    const data = raw && JSON.parse(raw);
    const send = (value) => res.end(JSON.stringify(value));
    if (req.url === "/auth/opaque/login/start") {
      login = opaque.server.startLogin({
        serverSetup,
        registrationRecord,
        userIdentifier: username,
        startLoginRequest: data.credentialRequest,
      });
      return send({
        data: { credentialResponse: login.loginResponse, login: "login", expiresAt: now },
      });
    }
    if (req.url === "/auth/opaque/login/finish") {
      res.statusCode = answerTo(login, data, server);
      return send({ data: { token, user, expiresAt: now } });
    }
    assert.ok(req.headers.authorization === `Bearer ${token}`);
    if (req.url === "/auth/logout") {
      logouts++;
      return res.writeHead(204).end();
    }
    assert.equal(req.url, "/mcp");
    if (data.id === "echo") return send({ jsonrpc: "2.0", id: data.id, result: { token } });
    if (data.method !== "initialize") assert.equal(req.headers["mcp-protocol-version"], version);
    if (data.id === undefined) return res.writeHead(202).end();
    const result = data.method === "initialize" ? { protocolVersion: version } : { tools: [] };
    return send({ jsonrpc: "2.0", id: data.id, result });
  });
  server = origin;
  const result = await run(origin);
  assert.equal(result.code, 0);
  assert.equal(result.stderr, "");
  assert.deepEqual(
    result.stdout
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line).id),
    [0, "tools"]
  );
  assert.equal(logouts, 1);
  const invalid = await run(origin, [{ malformed: password }]);
  assert.equal(invalid.code, 1);
  assert.equal(invalid.stdout, "");
  assert.equal(logouts, 2);
  const echo = await run(origin, [{ ...initialize, id: "echo" }]);
  assert.equal(echo.code, 1);
  assert.equal(echo.stdout, "");
  assert.equal(logouts, 3);
  // A sign-in counts at the address it was made for only.
  server = "https://chisel.example.org";
  assert.equal((await run(origin)).code, 1);
  assert.equal((await run(origin, undefined, `${server}/`)).code, 0);
  server = origin.replace("127.0.0.1", "localhost");
  assert.equal((await run(server)).code, 0);
});
