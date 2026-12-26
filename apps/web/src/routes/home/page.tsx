import { opaqueRegisterStartRequestSchema } from "@rsauth/contracts";
import { ApiError, savedBearer } from "@web/api/client";
import {
  type Account,
  authenticate,
  clearAnonymousSession,
  connection,
  endSession,
  endTabSession,
  listenForSignOut,
  resume,
  signOut,
} from "@web/api/routes/auth";
import { PageTitle } from "@web/components/Layout/PageTitle";
import { DefaultLoading } from "@web/components/Suspense/DefaultLoading";
import { API_URL, isAndroidClient } from "@web/config";
import { EncryptionGate } from "@web/encryption/Gate";
import { Library } from "@web/routes/home/Library";
import { type SubmitEvent, useEffect, useRef, useState } from "react";
import { Outlet } from "react-router-dom";

type Status = "checking" | "unavailable" | "setup" | "login" | "connected";
/** Shows the pages to a signed-in person and the sign-in form to everyone else. */
export default function SignInGate() {
  const [status, setStatus] = useState<Status>("checking");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [account, setAccount] = useState<Account>();
  const startup = useRef<AbortController>(null);
  const submitting = useRef<AbortController>(null);
  useEffect(() => {
    const locked = () => {
      startup.current?.abort();
      submitting.current?.abort();
      setStatus("login");
      setAccount(undefined);
      setMessage("Your session ended. Sign in again.");
    };
    const expired = () => {
      locked();
      void endSession().then((warning) => {
        if (warning) setMessage(warning);
      });
    };
    const otherTab = () => {
      locked();
      void endTabSession().then((warning) => {
        if (warning) setMessage(warning);
      });
    };
    const stopListening = listenForSignOut(otherTab);
    const reauthenticate = () => {
      locked();
      setMessage("Sign in again before making this change.");
      void endTabSession().then((warning) => {
        if (warning) setMessage(warning);
      });
    };
    window.addEventListener("chisel:locked", otherTab);
    window.addEventListener("chisel:expired", expired);
    window.addEventListener("chisel:reauth", reauthenticate);
    return () => {
      window.removeEventListener("chisel:expired", expired);
      stopListening();
      window.removeEventListener("chisel:locked", otherTab);
      window.removeEventListener("chisel:reauth", reauthenticate);
      submitting.current?.abort();
    };
  }, []);
  useEffect(() => {
    if (status !== "checking") return;
    const controller = new AbortController();
    startup.current = controller;
    const timeout = window.setTimeout(() => {
      controller.abort();
      setStatus("unavailable");
    }, 10000);
    const { signal } = controller;
    async function check() {
      const restored = await resume(signal);
      if (signal.aborted) return;
      if (restored) {
        setAccount(restored);
        setStatus("connected");
        return;
      }
      const warning = await clearAnonymousSession(signal);
      if (signal.aborted) return;
      if (warning) setMessage(warning);
      const result = await connection(signal);
      if (!signal.aborted) setStatus(result);
    }
    check()
      .catch(() => {
        if (!controller.signal.aborted) setStatus("unavailable");
      })
      .finally(() => window.clearTimeout(timeout));
    return () => {
      controller.abort();
      startup.current = null;
      window.clearTimeout(timeout);
    };
  }, [status]);
  const setup = status === "setup";
  async function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const username = String(form.get("username")).trim();
    if (setup) {
      const parsed = opaqueRegisterStartRequestSchema.shape.username.safeParse(username);
      if (!parsed.success) {
        setMessage(parsed.error.issues[0].message);
        return;
      }
    }
    const controller = new AbortController();
    submitting.current = controller;
    setBusy(true);
    setMessage("");
    try {
      const signedIn = await authenticate(
        username,
        String(form.get("password")),
        setup ? String(form.get("setupToken")).trim() : undefined,
        controller.signal
      );
      controller.signal.throwIfAborted();
      setAccount(signedIn);
      setStatus("connected");
    } catch (error) {
      if (!controller.signal.aborted) setMessage(authError(error, setup));
    } finally {
      submitting.current = null;
      setBusy(false);
    }
  }
  async function logout() {
    setAccount(undefined);
    setStatus("login");
    setMessage("");
    setBusy(true);
    try {
      setMessage(await signOut());
    } catch {
      setMessage("Signed out here. Couldn’t confirm server revocation.");
    } finally {
      setBusy(false);
    }
  }
  if (account && status === "connected")
    return (
      <EncryptionGate account={account} signOut={logout}>
        <Library account={{ name: account.name, logout, busy }}>
          <Outlet />
        </Library>
      </EncryptionGate>
    );
  if (status === "checking") {
    return (
      <>
        <PageTitle />
        <DefaultLoading />
      </>
    );
  }
  return (
    <div className="mx-auto flex min-h-[calc(100svh-4rem)] max-w-sm flex-col justify-center">
      <PageTitle />
      <img src="/chisel-lockup.svg" alt="Chisel" width="118" height="38" className="mb-12" />
      {isAndroidClient && (
        <p className="mb-5 text-sm wrap-anywhere">{API_URL} · Use Back to change servers.</p>
      )}
      {(setup || status === "login") && <LoginForm setup={setup} busy={busy} submit={submit} />}
      {status === "unavailable" && (
        <>
          <p role="alert">Couldn’t reach the server. Check your connection and try again.</p>
          <button className="primary mt-6" type="button" onClick={() => setStatus("checking")}>
            Try Again
          </button>
          {savedBearer() && (
            <button type="button" className="secondary mt-3" onClick={logout}>
              Sign Out
            </button>
          )}
        </>
      )}
      {message && (
        <p className="mt-4 text-accent-pressed" role="alert">
          {message}
        </p>
      )}
    </div>
  );
}

function authError(error: unknown, setup: boolean) {
  if (error instanceof ApiError && error.status >= 500)
    return "The server couldn’t complete the request. Try again or contact your administrator.";
  if (error instanceof ApiError && error.status === 429)
    return "Too many attempts. Wait a minute and try again.";
  return setup
    ? "Couldn’t create the account. Check your username and setup token."
    : "Couldn’t sign in. Check your username and password.";
}

function LoginForm({
  setup,
  busy,
  submit,
}: {
  setup: boolean;
  busy: boolean;
  submit: (event: SubmitEvent<HTMLFormElement>) => Promise<void>;
}) {
  return (
    <form onSubmit={submit} className="grid gap-5">
      <h1 className="display">{setup ? "Set Up Chisel" : "Sign In"}</h1>
      <div>
        <label>
          Username
          <input
            className="field"
            autoComplete="username"
            autoCapitalize="none"
            spellCheck={false}
            name="username"
            required
            aria-describedby={setup ? "username-format" : undefined}
          />
        </label>
        {setup && (
          <p id="username-format" className="caption">
            Use 3 to 32 characters from A–Z, 0–9 or underscores.
          </p>
        )}
      </div>
      <label>
        Password
        <input
          className="field"
          autoComplete={setup ? "new-password" : "current-password"}
          name="password"
          type="password"
          required
          minLength={setup ? 12 : undefined}
        />
      </label>
      {setup && (
        <label>
          Server Setup Token
          <input className="field" autoComplete="off" name="setupToken" type="password" required />
        </label>
      )}
      <button type="submit" className="primary" disabled={busy}>
        {busy ? "Please wait…" : setup ? "Create Owner Account" : "Sign In"}
      </button>
    </form>
  );
}
