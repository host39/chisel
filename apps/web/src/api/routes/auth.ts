import {
  authRoutes,
  opaqueLoginStartBodySchema,
  opaqueRegisterStartBodySchema,
  setupStatusBodySchema,
  signInBodySchema,
} from "@rsauth/contracts";
import { ApiError, apiFetch, setBearer } from "@web/api/client";
import { fetchCapabilities } from "@web/api/routes/ai";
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

export async function authenticate(username: string, password: string, setupToken?: string) {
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
    const { registrationRecord } = opaque.client.finishRegistration({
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
    return result.data.user.displayName;
  }
  const { clientLoginState, startLoginRequest } = opaque.client.startLogin({ password });
  const { data } = await apiFetch(
    authRoutes.opaqueLoginStart,
    opaqueLoginStartBodySchema,
    undefined,
    { method: "POST", body: { username, credentialRequest: startLoginRequest } }
  );
  const login = opaque.client.finishLogin({
    clientLoginState,
    password,
    loginResponse: data.credentialResponse,
  });
  if (!login) throw new Error("Invalid credentials");
  const result = await apiFetch(authRoutes.opaqueLoginFinish, signInBodySchema, undefined, {
    method: "POST",
    body: { login: data.login, credentialFinalization: login.finishLoginRequest },
  });
  setBearer(result.data.token);
  return result.data.user.displayName;
}
export async function signOut() {
  try {
    await apiFetch(authRoutes.logout, z.undefined(), undefined, { method: "POST" });
  } finally {
    setBearer();
  }
}
