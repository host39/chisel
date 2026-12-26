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
  let abandoning;
  let revocations = 0;
  globalThis.fetch = async (url, { body } = {}) => {
    const { origin, pathname } = new URL(url);
    assert.equal(origin, "http://localhost:3000");
    if (pathname === "/auth/logout") {
      revocations += 1;
      return new Response(null, { status: 204 });
    }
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
    abandoning?.abort();
    return Response.json({ data: { token: "token", user, expiresAt: now, ...device } });
  };
  const values = storage();
  for (const username of ["owner", "Owner", "other"]) {
    await web.authenticate(username, password);
    assert.deepEqual(JSON.parse(values.get(key)), { token: "token", id: user.id, username });
    await web.signOut();
  }
  assert.deepEqual(devices, [undefined, "device-1", undefined]);
  abandoning = new AbortController();
  await assert.rejects(web.authenticate("owner", password, undefined, abandoning.signal), {
    name: "AbortError",
  });
  assert.equal(web.currentBearer(), undefined);
  assert.equal(values.has(key), false);
  assert.equal(revocations, 4);
});

function storage() {
  const values = new Map();
  window.isSecureContext = true;
  window.sessionStorage = {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: (key) => values.delete(key),
  };
  return values;
}

const key = "chisel.session.http://localhost:3000/";
const entry = JSON.stringify({ token: "fixture", id: user.id, username: "Owner" });

test("the server must confirm a saved sign-in before the account or token is used", async () => {
  const values = storage();
  const controller = new AbortController();
  const other = `${key}other-api`;
  values.set(other, entry);
  globalThis.fetch = () => assert.fail("no saved session for this API");
  assert.equal(await web.resume(controller.signal), undefined);
  values.set(key, entry);
  globalThis.fetch = async () => {
    throw new TypeError("Offline");
  };
  await assert.rejects(web.resume(controller.signal), /Offline/);
  assert.equal(web.currentBearer(), undefined);
  assert.equal(values.get(key), entry);
  globalThis.fetch = async (url, options) => {
    assert.equal(url, "http://localhost:3000/auth/me");
    assert.equal(options.headers.Authorization, "Bearer fixture");
    assert.equal(options.redirect, "error");
    assert.equal(web.currentBearer(), undefined);
    return Response.json({ data: user });
  };
  assert.deepEqual(await web.resume(controller.signal), {
    id: user.id,
    username: "Owner",
    name: user.displayName,
  });
  assert.equal(web.currentBearer(), "fixture");
  assert.equal(values.get(key), entry);
  globalThis.fetch = async () => new Response(null, { status: 204 });
  await web.signOut();
  assert.equal(web.currentBearer(), undefined);
  assert.deepEqual([...values], [[other, entry]]);
});

test("cancelled and revoked sessions never become active", async () => {
  const values = storage();
  values.set(key, entry);
  const pending = new AbortController();
  globalThis.fetch = async () => {
    pending.abort();
    return Response.json({ data: user });
  };
  await assert.rejects(web.resume(pending.signal), { name: "AbortError" });
  assert.equal(web.currentBearer(), undefined);
  globalThis.fetch = async () => new Response(null, { status: 401 });
  assert.equal(await web.resume(new AbortController().signal), undefined);
  await web.endSession();
  assert.equal(web.currentBearer(), undefined);
  assert.equal(values.size, 0);
});

test("unavailable storage and insecure contexts skip session restoration", async () => {
  const values = storage();
  values.set(key, entry);
  const signal = new AbortController().signal;
  globalThis.fetch = () => assert.fail("storage must not be used");
  window.isSecureContext = false;
  assert.equal(await web.resume(signal), undefined);
  window.isSecureContext = true;
  window.sessionStorage.getItem = () => {
    throw new DOMException("Site data disabled", "SecurityError");
  };
  assert.equal(await web.resume(signal), undefined);
  await web.endSession();
});

test("an unreadable or mismatched account cannot select another vault history", async () => {
  const values = storage();
  const signal = new AbortController().signal;
  values.set(key, "incomplete");
  globalThis.fetch = () => assert.fail("ignore unusable storage");
  assert.equal(await web.resume(signal), undefined);
  values.set(key, entry);
  for (const changed of [
    { username: "Another" },
    { id: "00000000-0000-4000-8000-000000000002" },
    { disabled: true },
    { pending: true },
  ]) {
    globalThis.fetch = async () => Response.json({ data: { ...user, ...changed } });
    assert.equal(await web.resume(signal), undefined);
    assert.equal(web.currentBearer(), undefined);
  }
  await web.endSession();
});

test("sign-out clears a saved sign-in immediately even when the server is unavailable", async () => {
  const values = storage();
  values.set(key, entry);
  const waiting = Promise.withResolvers();
  let signal;
  globalThis.fetch = (url, options) => {
    assert.equal(url, "http://localhost:3000/auth/logout");
    signal = options.signal;
    return waiting.promise;
  };
  const logout = web.signOut();
  assert.ok(signal instanceof AbortSignal);
  assert.equal(web.currentBearer(), undefined);
  assert.equal(values.size, 0);
  waiting.reject(new TypeError("Unavailable"));
  assert.match(await logout, /revocation/);
});

test("a 401 from an active session clears the tab's saved sign-in", async () => {
  const values = storage();
  values.set(key, entry);
  globalThis.fetch = async () => Response.json({ data: user });
  await web.resume(new AbortController().signal);
  assert.equal(web.currentBearer(), "fixture");
  globalThis.fetch = async () => new Response(null, { status: 401 });
  const expired = Promise.withResolvers();
  window.addEventListener("chisel:expired", expired.resolve, { once: true });
  await assert.rejects(web.request("/encrypted"), { status: 401 });
  assert.equal(values.has(key), false);
  assert.equal(web.currentBearer(), undefined);
  await expired.promise;
});
