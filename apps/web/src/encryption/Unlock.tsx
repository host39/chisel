import { isVaultError } from "@rsauth/vault";
import { ApiError } from "@web/api/client";
import { confirmPassword } from "@web/api/routes/auth";
import { Screen } from "@web/encryption/Screen";
import type { Session } from "@web/encryption/session";
import { keysWork } from "@web/encryption/webauthn";
import { type SubmitEvent, useEffect, useState } from "react";

type Way = "passphrase" | "recovery_key" | "password";
const labels = {
  password: "Sign-In Password",
  passphrase: "Passphrase",
  recovery_key: "Recovery Key",
};

type UnlockProps = {
  session: Session;
  done: () => void;
  signOut: () => void;
};

export function Unlock({ session, done, signOut }: UnlockProps) {
  const kinds = new Set(session.header?.slots.map(({ kind }) => kind));
  const alternatives: Way[] = [];
  if (kinds.has("password") && !session.account.exportKey) alternatives.push("password");
  if (kinds.has("passphrase")) alternatives.push("passphrase");
  alternatives.push("recovery_key");
  const [way, choose] = useState<Way>(alternatives[0] ?? "recovery_key");
  const [reset, setReset] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [keys, setKeys] = useState(false);
  const recovery = way === "recovery_key";
  useEffect(() => {
    if (session.keysHere) void keysWork().then(setKeys);
  }, [session]);

  async function attempt(work: () => Promise<void>) {
    setBusy(true);
    setError("");
    try {
      await work();
      done();
    } catch (reason) {
      setError(unlockError(reason, recovery));
      setBusy(false);
    }
  }
  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const text = String(new FormData(event.currentTarget).get("secret"));
    if (way === "password") {
      event.currentTarget.reset();
      void attempt(async () => {
        await confirmPassword(session.account, text);
        if (!(await session.unlockWithPassword())) {
          choose(alternatives[1] ?? "recovery_key");
          throw new Error(
            "Your current sign-in password doesn’t open your homes. Use another method."
          );
        }
      });
      return;
    }
    void attempt(() =>
      session.unlock(
        recovery
          ? { kind: "recovery_key", recovery: text }
          : { kind: "passphrase", passphrase: text }
      )
    );
  }
  if (reset)
    return (
      <StartOver
        kid={reset}
        session={session}
        done={done}
        signOut={signOut}
        cancel={() => setReset(undefined)}
      />
    );
  return (
    <Screen title="Unlock Your Homes" signOut={signOut}>
      <p>
        Your homes are encrypted.{" "}
        {kinds.has("password") &&
          session.account.exportKey &&
          "Your sign-in password was changed, so it doesn’t open them yet. "}
        Enter your {labels[way].toLowerCase()}.
      </p>
      <form className="grid gap-5" onSubmit={submit} key={way}>
        <label>
          {labels[way]}
          <input
            className="field"
            name="secret"
            type={recovery ? "text" : "password"}
            autoComplete={way === "password" ? "current-password" : "off"}
            autoCapitalize={recovery ? "characters" : "none"}
            spellCheck={false}
            required
          />
        </label>
        <button type="submit" className="primary" disabled={busy}>
          {busy ? "Unlocking…" : "Unlock"}
        </button>
      </form>
      {keys && (
        <button
          type="button"
          className="secondary"
          disabled={busy}
          onClick={() => attempt(() => session.unlockWithKey())}
        >
          Use A Security Key
        </button>
      )}
      {alternatives
        .filter((kind) => kind !== way)
        .map((kind) => (
          <button
            key={kind}
            type="button"
            className="link w-max"
            disabled={busy}
            onClick={() => {
              setError("");
              choose(kind);
            }}
          >
            Use Your {labels[kind]}
          </button>
        ))}
      {error && <p role="alert">{error}</p>}
      {!session.serverSlot && (
        <div className="grid gap-2">
          <p>Lost every way to unlock your homes?</p>
          <button
            type="button"
            className="link w-max"
            disabled={busy}
            onClick={() => {
              setError("");
              setReset(session.header?.kid);
            }}
          >
            Start Over
          </button>
        </div>
      )}
    </Screen>
  );
}

function unlockError(reason: unknown, recovery: boolean) {
  if (isVaultError(reason, "RecoveryTypo"))
    return "This recovery key has a typing mistake. Check each group.";
  if (isVaultError(reason, "WrongSecret"))
    return recovery
      ? "This recovery key doesn’t open your homes. Use the newest one you saved."
      : "This passphrase doesn’t open your homes.";
  if (isVaultError(reason, "Rollback") || isVaultError(reason, "Seal"))
    return "The server sent an older or changed key for your homes. Nothing was sent.";
  if (reason instanceof ApiError) return reason.message;
  return reason instanceof Error ? reason.message : "Couldn’t unlock. Try again.";
}

function StartOver({
  kid,
  session,
  done,
  signOut,
  cancel,
}: UnlockProps & { kid: string; cancel: () => void }) {
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function start() {
    setBusy(true);
    setError("");
    try {
      await session.startOver(kid);
      done();
    } catch (reason) {
      setError(
        reason instanceof ApiError
          ? reason.message
          : "Couldn’t confirm the reset. Sign out and sign in again to check."
      );
      setConfirmed(false);
      setBusy(false);
    }
  }

  return (
    <Screen title="Start Over" signOut={busy ? undefined : signOut}>
      <p>
        This permanently deletes all your homes, plans, photos and designs on this account. No
        device or recovery key can bring them back. You’ll leave all sharing groups.
      </p>
      <p>
        Your account stays. The server will be able to open your new homes until you change this in
        Settings.
      </p>
      <p className="wrap-anywhere">
        Vault key ID <code>{kid}</code>
      </p>
      <label className="flex items-start gap-3">
        <input
          type="checkbox"
          className="mt-1"
          checked={confirmed}
          disabled={busy}
          onChange={(event) => setConfirmed(event.target.checked)}
        />
        I understand that everything in this vault will be lost for good.
      </label>
      <button type="button" className="primary" disabled={busy} onClick={cancel}>
        Cancel
      </button>
      <button type="button" className="secondary" disabled={!confirmed || busy} onClick={start}>
        {busy ? "Starting Over…" : "Delete Everything And Start Over"}
      </button>
      {error && <p role="alert">{error}</p>}
    </Screen>
  );
}
