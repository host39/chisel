import {
  authRoutes,
  bindToServer,
  opaqueLoginStartBodySchema,
  opaqueRegisterStartBodySchema,
  setupStatusBodySchema,
  signInBodySchema,
} from "@rsauth/contracts";
import { ApiError, apiFetch, currentBearer, setBearer } from "@web/api/client";
import { fetchCapabilities } from "@web/api/routes/ai";
import { API_ORIGIN } from "@web/config";
import { deviceToken, saveDevice } from "@web/encryption/seen";
import { z } from "zod";

export async function connection(signal: AbortSignal) {
  try {
    const { data } = await apiFetch(authRoutes.setup, setupStatusBodySchema, signal);
    return data.needsSetup ? ("setup" as const) : ("login" as const);
  } catch (error) {
    if (!(error instanceof ApiError && error.status === 404)) throw error;
    // Local bypass deliberately omits the entire provider router.
    await fetchCapabilities(signal);
    return "local" as const;
  }
}

export type Account = {
  id: string;
  username: string;
  name: string;
  /** Unlocks a vault that opens with the sign-in password. Never leaves this device. */
  exportKey: Uint8Array;
};

function bytes(base64url: string) {
  const text = atob(base64url.replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(text, (char) => char.charCodeAt(0));
}

export async function authenticate(
  username: string,
  password: string,
  setupToken?: string
): Promise<Account> {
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
      { method: "POST", body: { username, registrationRequest } }
    );
    const { registrationRecord, exportKey } = opaque.client.finishRegistration({
      clientRegistrationState,
      password,
      registrationResponse: data.registrationResponse,
    });
    const result = await apiFetch(authRoutes.opaqueRegisterFinish, signInBodySchema, undefined, {
      method: "POST",
      body: {
        registration: data.registration,
        displayName: username,
        setupToken,
        registrationRecord,
      },
    });
    setBearer(result.data.token);
    return signedIn(result.data.user, exportKey);
  }
  const { clientLoginState, startLoginRequest } = opaque.client.startLogin({ password });
  const { data } = await apiFetch(
    authRoutes.opaqueLoginStart,
    opaqueLoginStartBodySchema,
    undefined,
    {
      method: "POST",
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
    body: {
      login: data.login,
      credentialFinalization: login.finishLoginRequest,
      serverProof: await bindToServer(API_ORIGIN, login.sessionKey),
    },
  });
  if (result.data.device) saveDevice(username, result.data.device);
  setBearer(result.data.token);
  return signedIn(result.data.user, login.exportKey);
}

/** Signs in again, which RSAuth asks for before it creates a vault, and ends the older session. */
export async function confirmPassword(username: string, password: string) {
  const token = currentBearer();
  const account = await authenticate(username, password);
  await apiFetch(authRoutes.logout, z.undefined(), undefined, { method: "POST", token }).catch(
    () => undefined
  );
  return account;
}
export async function signOut() {
  try {
    await apiFetch(authRoutes.logout, z.undefined(), undefined, { method: "POST" });
  } finally {
    setBearer();
  }
}
