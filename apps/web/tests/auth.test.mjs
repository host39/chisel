import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import opaque from "@serenity-kit/opaque";
import { loadEncryption } from "./support/bundle.mjs";

const web = await loadEncryption();
const password = "correct horse battery staple";
const now = "2026-01-02T03:04:05Z";
const user = {
  id: "00000000-0000-4000-8000-000000000001",
  username: "owner",
  displayName: "Owner",
  role: "user",
  disabled: false,
  pending: false,
  createdAt: now,
  updatedAt: now,
};

test("a sign-in is made for one server, which knows this browser the next time", async () => {
  await opaque.ready;
  const serverSetup = opaque.server.createSetup();
  const { clientRegistrationState, registrationRequest } = opaque.client.startRegistration({
    password,
  });
  const userIdentifier = "owner";
  const { registrationResponse } = opaque.server.createRegistrationResponse({
    serverSetup,
    userIdentifier,
    registrationRequest,
  });
  const { registrationRecord } = opaque.client.finishRegistration({
    clientRegistrationState,
    registrationResponse,
    password,
  });
  const devices = [];
  let login;
  globalThis.fetch = async (url, { body } = {}) => {
    const { origin, pathname } = new URL(url);
    assert.equal(origin, "http://localhost:3000");
    if (pathname === "/auth/logout") return new Response(null, { status: 204 });
    const sent = JSON.parse(body);
    if (pathname === "/auth/opaque/login/start") {
      devices.push(sent.device);
      login = opaque.server.startLogin({
        serverSetup,
        registrationRecord,
        userIdentifier,
        startLoginRequest: sent.credentialRequest,
      });
      const data = { login: "login", credentialResponse: login.loginResponse, expiresAt: now };
      return Response.json({ data });
    }
    const { sessionKey } = opaque.server.finishLogin({
      serverLoginState: login.serverLoginState,
      finishLoginRequest: sent.credentialFinalization,
    });
    const proof = createHash("sha256").update(`${origin}\n${sessionKey}`).digest("base64url");
    assert.equal(sent.serverProof, proof);
    const device = devices.at(-1) ? {} : { device: `device-${devices.length}` };
    return Response.json({ data: { token: "token", user, expiresAt: now, ...device } });
  };
  for (const username of ["owner", "Owner", "other"]) {
    await web.authenticate(username, password);
    await web.signOut();
  }
  assert.deepEqual(devices, [undefined, "device-1", undefined]);
});
