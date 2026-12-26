import {
  authRoutes,
  bindToServer,
  opaqueLoginStartBodySchema,
  opaqueRegisterStartBodySchema,
  setupStatusBodySchema,
  signInBodySchema,
  userBodySchema,
} from "@rsauth/contracts";
import { forgetKept } from "@rsauth/vault/kept";
import { ApiError, apiFetch, currentBearer, savedBearer, setBearer } from "@web/api/client";

import { API_ADDRESS, API_ORIGIN } from "@web/config";
import { deviceToken, saveDevice } from "@web/encryption/seen";
import { z } from "zod";

export async function connection(signal: AbortSignal) {
  const { data } = await apiFetch(authRoutes.setup, setupStatusBodySchema, signal);
  return data.needsSetup ? ("setup" as const) : ("login" as const);
}

export async function endSession() {
  const removed = setBearer();
  try {
    await forgetKept(API_ADDRESS);
    return removed ? "" : "Clear site data before sharing this device.";
  } catch {
    return "This browser may still hold a key. Clear site data before sharing this device.";
  }
}

export type Account = {
  id: string;
  username: string;
  name: string;
  /** Unlocks a vault that opens with the sign-in password. Never leaves this device. */
  exportKey?: Uint8Array;
};

/** A saved token is only a candidate. Keep it through outages but never open a
 * workspace until the server confirms the account and the vault checks out. */
export async function resume(signal: AbortSignal): Promise<Account | undefined> {
  const saved = savedBearer();
  if (!saved) return;
  try {
    const { data } = await apiFetch(authRoutes.me, userBodySchema, signal, { token: saved.token });
    signal.throwIfAborted();
    if (
      data.disabled ||
      data.pending ||
      data.id !== saved.id ||
      data.username.toLowerCase() !== saved.username.toLowerCase()
    )
      return;
    setBearer(saved);
    // RSAuth's vault history belongs to the login name the person typed.
    return { id: saved.id, username: saved.username, name: data.displayName };
  } catch (error) {
    if (error instanceof ApiError && [401, 403].includes(error.status)) return;
    throw error;
  }
}

function bytes(base64url: string) {
  const text = atob(base64url.replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(text, (char) => char.charCodeAt(0));
}

async function credentials(username: string, password: string, setupToken?: string) {
  const signedIn = (user: { id: string; displayName: string }, exportKey: string) => ({
    id: user.id,
    username,
    name: user.displayName,
    exportKey: bytes(exportKey),
  });
  const opaque = await import("@serenity-kit/opaque");
  await opaque.ready;
  if (setupToken !== undefined) {
    const { clientRegistrationState, registrationRequest } = opaque.client.startRegistration({
      password,
    });
    const { data } = await apiFetch(
      authRoutes.opaqueRegisterStart,
      opaqueRegisterStartBodySchema,
      undefined,
      { method: "POST", token: null, body: { username, registrationRequest } }
    );
    const { registrationRecord, exportKey } = opaque.client.finishRegistration({
      clientRegistrationState,
      password,
      registrationResponse: data.registrationResponse,
    });
    const result = await apiFetch(authRoutes.opaqueRegisterFinish, signInBodySchema, undefined, {
      method: "POST",
      token: null,
      body: {
        registration: data.registration,
        displayName: username,
        setupToken,
        registrationRecord,
      },
    });
    return { token: result.data.token, account: signedIn(result.data.user, exportKey) };
  }
  const { clientLoginState, startLoginRequest } = opaque.client.startLogin({ password });
  const { data } = await apiFetch(
    authRoutes.opaqueLoginStart,
    opaqueLoginStartBodySchema,
    undefined,
    {
      method: "POST",
      token: null,
      body: { username, credentialRequest: startLoginRequest, device: deviceToken(username) },
    }
  );
  const login = opaque.client.finishLogin({
    clientLoginState,
    password,
    loginResponse: data.credentialResponse,
  });
  if (!login) throw new Error("Invalid credentials");
  const result = await apiFetch(authRoutes.opaqueLoginFinish, signInBodySchema, undefined, {
    method: "POST",
    token: null,
    body: {
      login: data.login,
      credentialFinalization: login.finishLoginRequest,
      serverProof: await bindToServer(API_ORIGIN, login.sessionKey),
    },
  });
  if (result.data.device) saveDevice(username, result.data.device);
  return { token: result.data.token, account: signedIn(result.data.user, login.exportKey) };
}

export async function authenticate(username: string, password: string, setupToken?: string) {
  const result = await credentials(username, password, setupToken);
  setBearer({ token: result.token, id: result.account.id, username: result.account.username });
  return result.account;
}

function revoke(token: string) {
  return apiFetch(authRoutes.logout, z.undefined(), AbortSignal.timeout(10000), {
    method: "POST",
    token,
  });
}

/** Refresh the password export key without reviving an ended or switched account. */
export async function confirmPassword(account: Account, password: string) {
  const previous = currentBearer();
  if (!previous) throw new Error("Sign in again.");
  const result = await credentials(account.username, password);
  if (previous !== currentBearer() || result.account.id !== account.id) {
    await revoke(result.token).catch(() => undefined);
    throw new Error("Your session changed. Sign in again.");
  }
  setBearer({ token: result.token, id: result.account.id, username: result.account.username });
  account.exportKey = result.account.exportKey;
  await revoke(previous).catch(() => undefined);
  if (currentBearer() !== result.token) throw new Error("Your session changed. Sign in again.");
}

export async function signOut() {
  const token = currentBearer() ?? savedBearer()?.token;
  const clearing = endSession();
  if (!token) return clearing;
  const request = revoke(token)
    .then(() => "")
    .catch(() => "Signed out here. Couldn’t confirm server revocation.");
  return [await clearing, await request].filter(Boolean).join(" ");
}
