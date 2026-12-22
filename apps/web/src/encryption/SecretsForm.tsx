import { loadVault, newRecoveryKey } from "@rsauth/vault";
import { confirmPassword } from "@web/api/routes/auth";
import { isAndroidClient } from "@web/config";
import type { NewSecrets, Session } from "@web/encryption/session";
import { type SubmitEvent, useState } from "react";

const MIN_PASSPHRASE = 12;

type SecretsFormProps = {
  session: Session;
  action: string;
  /** Turning on needs a fresh sign-in, and so does a password that unlocks. */
  save: (secrets: NewSecrets) => Promise<void>;
};

/** Chooses the ways to unlock, and goes on only with a recovery key that was written down. */
export function SecretsForm({ session, action, save }: SecretsFormProps) {
  const [separate, setSeparate] = useState(false);
  const [secrets, setSecrets] = useState<NewSecrets>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function choose(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const passphrase = String(form.get("passphrase") ?? "");
    setError("");
    if (separate && [...passphrase].length < MIN_PASSPHRASE)
      return setError(`Use at least ${MIN_PASSPHRASE} characters for the passphrase.`);
    if (separate && passphrase !== form.get("again"))
      return setError("The two passphrases are different.");
    setBusy(true);
    try {
      const { exportKey } = await confirmPassword(
        session.account.username,
        String(form.get("password"))
      );
      session.account.exportKey = exportKey;
      await loadVault();
      setSecrets({
        recovery: newRecoveryKey(),
        password: !separate,
        ...(separate ? { passphrase } : {}),
      });
    } catch {
      setError("Couldn’t check your password. Try again.");
    } finally {
      setBusy(false);
    }
  }
  if (secrets)
    return <RecoveryKey recovery={secrets.recovery} action={action} save={() => save(secrets)} />;
  return (
    <form className="grid gap-5" onSubmit={choose}>
      <fieldset className="grid gap-3">
        <legend className="eyebrow mb-3">What Opens Your Homes</legend>
        <label className="flex items-start gap-3">
          <input
            type="radio"
            name="way"
            className="mt-1"
            checked={!separate}
            onChange={() => setSeparate(false)}
          />
          <span>
            <strong className="block font-medium">Your Sign-In Password</strong>
            <span className="caption">
              Signing in opens them. A person who controls the server can try to guess a weak
              password.
            </span>
          </span>
        </label>
        <label className="flex items-start gap-3">
          <input
            type="radio"
            name="way"
            className="mt-1"
            checked={separate}
            onChange={() => setSeparate(true)}
          />
          <span>
            <strong className="block font-medium">A Separate Passphrase</strong>
            <span className="caption">
              You enter it after each sign-in. The server never sees it.
            </span>
          </span>
        </label>
      </fieldset>
      {separate && (
        <>
          <label>
            New Passphrase
            <input
              className="field"
              type="password"
              name="passphrase"
              autoComplete="new-password"
              required
            />
          </label>
          <label>
            Passphrase Again
            <input
              className="field"
              type="password"
              name="again"
              autoComplete="new-password"
              required
            />
          </label>
        </>
      )}
      <label>
        Confirm Your Sign-In Password
        <input
          className="field"
          type="password"
          name="password"
          autoComplete="current-password"
          required
        />
      </label>
      {error && <p role="alert">{error}</p>}
      <button type="submit" className="primary justify-self-end" disabled={busy}>
        {busy ? "Checking…" : "Make My Recovery Key"}
      </button>
    </form>
  );
}

/** Shows a new recovery key once. The last group proves that it was saved. */
export function RecoveryKey({
  recovery,
  action,
  save,
}: {
  recovery: string;
  action: string;
  save: () => Promise<void>;
}) {
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const last = recovery.split("-").at(-1);

  async function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const typed = String(new FormData(event.currentTarget).get("last"));
    if (typed.trim().toUpperCase() !== last)
      return setError("This isn’t the last group of your recovery key.");
    setBusy(true);
    setError("");
    try {
      await save();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Couldn’t save this. Try again.");
      setBusy(false);
    }
  }
  function download() {
    const text = `Chisel recovery key\n\n${recovery}\n\nIt opens your encrypted homes. Keep it private.\n`;
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([text], { type: "text/plain" }));
    link.download = "chisel-recovery-key.txt";
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  }
  return (
    <form className="grid gap-5" onSubmit={submit}>
      <p>
        Save this recovery key somewhere safe, away from this device. It opens your homes when
        nothing else does, and it isn’t shown again.
      </p>
      <output className="recovery-key" aria-label="Recovery Key">
        {recovery}
      </output>
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          className="small-btn"
          onClick={() =>
            navigator.clipboard?.writeText(recovery).then(
              () => setCopied(true),
              () => setError("Couldn’t copy it. Write it down.")
            )
          }
        >
          {copied ? "Copied" : "Copy"}
        </button>
        {!isAndroidClient && (
          <button type="button" className="small-btn" onClick={download}>
            Download
          </button>
        )}
      </div>
      <label>
        Type The Last Group To Show You Saved It
        <input
          className="field"
          name="last"
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          required
        />
      </label>
      {error && <p role="alert">{error}</p>}
      <button type="submit" className="primary accent justify-self-end" disabled={busy}>
        {busy ? "Working…" : action}
      </button>
    </form>
  );
}
