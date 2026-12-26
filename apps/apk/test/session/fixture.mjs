// Disposable accounts and a loopback-only TLS endpoint for the Android emulator.
import { readFileSync, writeFileSync } from "node:fs";
import { request } from "node:http";
import { createServer } from "node:https";
import { createRequire } from "node:module";
import { join } from "node:path";

const opaque = createRequire(new URL("../../../web/package.json", import.meta.url))(
  "@serenity-kit/opaque"
);
const work = process.argv[2];
const api = "http://127.0.0.1:39185";

async function register(username, password, setupToken) {
  async function post(path, body) {
    const reply = await fetch(`${api}/auth/opaque/register/${path}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
      redirect: "error",
    });
    if (!reply.ok) throw new Error(`Fixture registration ${path} failed (${reply.status}).`);
    return (await reply.json()).data;
  }
  const { clientRegistrationState, registrationRequest } = opaque.client.startRegistration({
    password,
  });
  const { registration, registrationResponse } = await post("start", {
    username,
    registrationRequest,
  });
  const { registrationRecord } = opaque.client.finishRegistration({
    clientRegistrationState,
    password,
    registrationResponse,
  });
  const { token } = await post("finish", {
    registration,
    registrationRecord,
    displayName: username,
    setupToken,
  });
  const reply = await fetch(`${api}/auth/logout`, {
    method: "POST",
    headers: { authorization: `Bearer ${token}` },
    redirect: "error",
  });
  if (!reply.ok) throw new Error("Could not close the registration session.");
}

await opaque.ready;
await register("first", process.env.FIRST, process.env.AUTH_SETUP_TOKEN);
await register("second", process.env.SECOND);

const tls = {
  key: readFileSync(join(work, "localhost.key")),
  cert: readFileSync(join(work, "localhost.pem")),
};
let checks = 0;
const server = createServer(tls, (incoming, outgoing) => {
  const { method, url: path, headers } = incoming;
  // Only count operations. No traffic, credentials or application content goes to disk.
  if (method === "POST" && path === "/auth/vault/open") writeFileSync(join(work, "opened"), "");
  const upstream = request(api, { method, path, headers }, (reply) => {
    if (method === "GET" && path === "/auth/me" && reply.statusCode === 200) {
      writeFileSync(join(work, "checked"), String(++checks));
    }
    outgoing.writeHead(reply.statusCode, reply.headers);
    reply.pipe(outgoing);
  });
  upstream.on("error", () => outgoing.destroy());
  incoming.pipe(upstream);
});
server.listen(8443, "127.0.0.1", () => writeFileSync(join(work, "ready"), ""));
