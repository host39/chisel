import { once } from "node:events";
import {
  authRoutes,
  bindToServer,
  opaqueLoginStartBodySchema,
  signInBodySchema,
} from "@rsauth/contracts";
import * as opaque from "@serenity-kit/opaque";

function apiOrigin(value: string) {
  const url = new URL(value);
  if (url.username || url.password || url.search || url.hash || url.pathname !== "/")
    throw new Error();
  if (url.protocol === "http:" && url.hostname === "localhost") url.hostname = "127.0.0.1";
  if (
    url.protocol !== "https:" &&
    !(url.protocol === "http:" && ["127.0.0.1", "[::1]"].includes(url.hostname))
  )
    throw new Error();
  return url.origin;
}

const shutdown = new AbortController();
async function post(
  origin: string,
  path: string,
  body?: unknown,
  token?: string,
  version?: string
) {
  const mcp = path === "/mcp";
  const timeout = AbortSignal.timeout(mcp ? 30_000 : 8_000);
  const response = await fetch(origin + path, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(version ? { "MCP-Protocol-Version": version } : {}),
    },
    body: JSON.stringify(body),
    redirect: "error",
    signal: mcp ? AbortSignal.any([timeout, shutdown.signal]) : timeout,
  });
  if (!response.ok) throw new Error();
  if (response.status === 202 || response.status === 204) {
    await response.body?.cancel();
    return;
  }
  // A comparison can contain two base64 PNGs. Authentication replies are small.
  const limit = mcp ? 48 * 1024 * 1024 : 65536;
  const reader = response.body?.getReader();
  if (!reader) throw new Error();
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > limit) {
      await reader.cancel();
      throw new Error();
    }
    chunks.push(value);
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

/** `server` is the address people open Chisel's API at. The sign-in is made for it. */
async function login(origin: string, server: string) {
  const { CHISEL_MCP_USERNAME: username, CHISEL_MCP_PASSWORD: password } = process.env;
  delete process.env.CHISEL_MCP_PASSWORD;
  delete process.env.CHISEL_MCP_USERNAME;
  if (!username || !password) throw new Error();
  await opaque.ready;
  const { clientLoginState, startLoginRequest } = opaque.client.startLogin({ password });
  const start = await post(origin, authRoutes.opaqueLoginStart, {
    username,
    credentialRequest: startLoginRequest,
  });
  const { data } = opaqueLoginStartBodySchema.parse(start);
  const proof = opaque.client.finishLogin({
    clientLoginState,
    password,
    loginResponse: data.credentialResponse,
  });
  if (!proof) throw new Error();
  const finish = await post(origin, authRoutes.opaqueLoginFinish, {
    login: data.login,
    credentialFinalization: proof.finishLoginRequest,
    serverProof: await bindToServer(server, proof.sessionKey),
  });
  const {
    data: { token },
  } = signInBodySchema.parse(finish);
  if (!token) throw new Error();
  return token;
}

// Process one complete JSON-RPC message at a time. Match Chisel's 64 KiB limit.
async function* messages() {
  let partial = "";
  for await (const chunk of process.stdin.setEncoding("utf8")) {
    const lines = (partial + chunk).split("\n");
    partial = lines.pop() ?? "";
    if (Buffer.byteLength(partial) > 65536) throw new Error();
    for (const line of lines) {
      if (Buffer.byteLength(line) > 65536) throw new Error();
      const request = JSON.parse(line);
      if (request?.jsonrpc !== "2.0" || typeof request.method !== "string") throw new Error();
      yield request;
    }
  }
  if (partial.trim()) throw new Error();
}

function stop() {
  shutdown.abort();
  process.stdin.destroy();
}

function checkReply(reply: Record<string, unknown>, id: unknown, token: string) {
  if (reply?.jsonrpc !== "2.0" || reply.id !== id || !("result" in reply || "error" in reply))
    throw new Error();
  const line = JSON.stringify(reply);
  if (line.includes(token)) throw new Error();
  return line;
}

async function relay(origin: string, token: string) {
  let version: string | undefined;
  for await (const request of messages()) {
    if (shutdown.signal.aborted) break;
    const reply = await post(origin, "/mcp", request, token, version);
    if (request.id === undefined) continue;
    const line = checkReply(reply, request.id, token);
    if (request.method === "initialize") version = reply.result?.protocolVersion;
    if (!process.stdout.write(`${line}\n`))
      await once(process.stdout, "drain", { signal: shutdown.signal });
  }
}

function failure(message: string) {
  process.stderr.write(`Chisel MCP: ${message}\n`);
  process.exitCode = 1;
}

async function main() {
  if (process.argv.length !== 2 || process.env.NODE_TLS_REJECT_UNAUTHORIZED === "0")
    throw new Error();
  const url = process.env.CHISEL_MCP_URL ?? "";
  const origin = apiOrigin(url);
  for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) process.on(signal, stop);
  process.stdout.on("error", stop);
  const token = await login(origin, process.env.CHISEL_MCP_PUBLIC_URL || url);
  try {
    if (!shutdown.signal.aborted) await relay(origin, token);
  } catch {
    if (!shutdown.signal.aborted)
      failure("Request failed. Verify the server and restart the client.");
  } finally {
    try {
      await post(origin, authRoutes.logout, undefined, token);
    } catch {
      failure("Sign-out failed. Revoke this session in RSAuth.");
    }
  }
}
main().catch(() => failure("Unable to sign in. Check configuration and password access."));
