import {
  isVaultError,
  loadVault,
  newRecoveryKey,
  newSlotId,
  passphraseSlot,
  recoverySlot,
  type Slot,
} from "@rsauth/vault";
import { ApiError } from "@web/api/client";
import { confirmPassword } from "@web/api/routes/auth";
import { Panel } from "@web/components/Studio";
import { useEncryption } from "@web/encryption/context";
import { RecoveryKey, SecretsForm } from "@web/encryption/SecretsForm";
import { type Session, slotNames, uncertainReply } from "@web/encryption/session";
import { keysWork, makeKeySlot } from "@web/encryption/webauthn";
import { type ReactNode, type SubmitEvent, useEffect, useState } from "react";

type Sheet = "devices" | "server" | "replace" | "recovery" | "passphrase" | "key";

/** Changes who can open the account. Every home stays encrypted. */
export function EncryptionSettings() {
  const { session, restart } = useEncryption();
  const [sheet, open] = useState<Sheet>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [, redraw] = useState(0);
  if (!session) return null;
  const server = session.serverSlot;
  async function allow(work: Promise<void>) {
    setBusy(true);
    setError("");
    try {
      await apply(work);
    } catch (reason) {
      if (session?.grantUncertain) restart();
      else setError(failure(reason));
    } finally {
      setBusy(false);
    }
  }
  const changed = () => {
    open(undefined);
    redraw((count) => count + 1);
  };
  /** Shows what the vault really holds now, also after an answer that got lost. */
  async function apply(work: Promise<void>) {
    try {
      await work;
    } catch (error) {
      if (!uncertainReply(error) && !session?.closingUnconfirmed) throw error;
    }
    restart();
  }
  return (
    <>
      <div className="row setting">
        <AccessDescription session={session} />
        <button
          type="button"
          className="small-btn"
          onClick={() => {
            setError("");
            open(server ? "devices" : "server");
          }}
        >
          Change
        </button>
      </div>
      {!session.complete && (
        <p role="status">
          Some records still need the new key. Check damaged items before continuing.
        </p>
      )}
      {server?.stale && (
        <div className="setting">
          <p>The server lost its copy of your key. Restore it with this unlocked device.</p>
          <button
            type="button"
            className="small-btn"
            disabled={busy}
            onClick={() => allow(session.repairServer())}
          >
            Restore Server Access
          </button>
          {error && <p role="alert">{error}</p>}
        </div>
      )}
      {session.header?.slots.some((slot) => slot.kind !== "server") && (
        <Ways session={session} open={open} changed={changed} />
      )}
      {sheet === "devices" && (
        <Panel title="Only My Devices Can Open It" close={() => open(undefined)}>
          <Consequences />
          <SecretsForm
            session={session}
            action="Use Only My Devices"
            save={(secrets) => apply(session.rotate(secrets))}
          />
        </Panel>
      )}
      {sheet === "replace" && (
        <Panel title="Replace The Key" close={() => open(undefined)}>
          <p className="mb-5">
            Use this when somebody may know what opens your homes. Everything is encrypted again
            with a new key. Your old passphrase, recovery key and security keys stop working, and
            you can add security keys again after it.
          </p>
          <SecretsForm
            session={session}
            action="Replace The Key"
            save={(secrets) => apply(session.rotate(secrets))}
          />
        </Panel>
      )}
      {sheet === "server" && (
        <Panel title="The Server Can Open My Data" close={() => open(undefined)}>
          <div className="grid gap-5">
            <p>
              This gives the server a copy of your key. The server can read all your saved homes,
              plans and photos, including after a password reset. Your data stays encrypted in
              storage. The server may receive the key even if this request fails.
            </p>
            <button
              type="button"
              className="primary justify-self-end"
              disabled={busy}
              onClick={() => allow(session.allowServer())}
            >
              Allow Server Access
            </button>
            {error && <p role="alert">{error}</p>}
          </div>
        </Panel>
      )}
      {sheet === "recovery" && <NewRecoveryKey session={session} close={open} done={changed} />}
      {sheet === "passphrase" && <Passphrase session={session} close={open} done={changed} />}
      {sheet === "key" && <SecurityKey session={session} close={open} done={changed} />}
    </>
  );
}

function AccessDescription({ session }: { session: Session }) {
  const server = session.serverSlot;
  return (
    <span>
      <strong className="block font-medium">
        {session.grantUncertain
          ? "Server access is uncertain"
          : server
            ? "The server can open my data"
            : "Only my devices can open it"}
      </strong>
      <span className="caption">
        {session.grantUncertain
          ? "The server may have your key. Choose Replace The Key below to protect future changes."
          : server
            ? "Your data is encrypted. The server can also read it, including after a password reset."
            : "Only your unlocked devices can read your saved homes."}
      </span>
    </span>
  );
}

function Consequences() {
  return (
    <div className="mb-6 grid gap-3">
      <p>
        Your devices replace the key and encrypt your homes again. This protects future changes. It
        cannot take back what the server already read or backed up. Previous unlock methods will be
        replaced.
      </p>
      <p>AI requests still share the selected content through your server with the provider.</p>
      <p>
        <strong className="font-medium">
          If you lose every way to open your homes, nobody can bring them back.
        </strong>
      </p>
    </div>
  );
}

function lastUsed(slot: Slot & { lastUsedAt?: string }) {
  if (!slot.lastUsedAt) return "Not used yet";
  const date = new Intl.DateTimeFormat("en", { dateStyle: "medium" });
  return `Last used ${date.format(new Date(slot.lastUsedAt))}`;
}

function failure(error: unknown) {
  if (isVaultError(error, "WeakPassphrase")) return "Use at least 12 characters.";
  if (error instanceof ApiError || (error instanceof Error && error.message.includes(" ")))
    return error.message;
  return "Couldn’t save this. Check your connection and try again.";
}

function Ways({
  session,
  open,
  changed,
}: {
  session: Session;
  open: (sheet: Sheet) => void;
  changed: () => void;
}) {
  const [keys, setKeys] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const slots = session.header?.slots.filter(({ kind }) => kind !== "server") ?? [];
  const has = (kind: Slot["kind"]) => slots.some((slot) => slot.kind === kind);
  useEffect(() => void keysWork().then(setKeys), []);

  async function run(work: Promise<void>) {
    setBusy(true);
    setError("");
    try {
      await work;
      changed();
    } catch (reason) {
      setError(failure(reason));
    } finally {
      setBusy(false);
    }
  }
  async function addPassword(password: string) {
    if (!session.account.exportKey) await confirmPassword(session.account, password);
    await session.savePassword();
  }
  function remove({ id, kind, label }: Slot) {
    if (window.confirm(`Stop “${label || slotNames[kind]}” from opening your homes?`))
      void run(session.change(() => ({ remove: [id] })));
  }
  return (
    <>
      <h3 className="eyebrow text-muted mt-6 mb-3">What Opens Your Homes</h3>
      {slots.map((slot) => (
        <div className="row setting" key={slot.id}>
          <span className="min-w-0">
            <strong className="block font-medium wrap-anywhere">
              {slot.label || slotNames[slot.kind]}
            </strong>
            <span className="caption">{lastUsed(slot)}</span>
          </span>
          {slot.kind === "recovery_key" ? (
            <button
              type="button"
              className="small-btn"
              disabled={busy}
              onClick={() => open("recovery")}
            >
              Make A New One
            </button>
          ) : (
            <button
              type="button"
              className="small-btn"
              disabled={busy}
              onClick={() => remove(slot)}
            >
              Remove
            </button>
          )}
        </div>
      ))}
      <div className="setting flex flex-wrap gap-2">
        {!has("password") && (
          <form
            className="grid gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              const password = String(new FormData(event.currentTarget).get("password") ?? "");
              event.currentTarget.reset();
              void run(addPassword(password));
            }}
          >
            {!session.account.exportKey && (
              <label>
                Sign-In Password
                <input
                  className="field"
                  name="password"
                  type="password"
                  autoComplete="current-password"
                  required
                />
              </label>
            )}
            <button type="submit" className="small-btn" disabled={busy}>
              Open With My Sign-In Password
            </button>
          </form>
        )}
        <button
          type="button"
          className="small-btn"
          disabled={busy}
          onClick={() => open("passphrase")}
        >
          {has("passphrase") ? "Change Passphrase" : "Add Passphrase"}
        </button>
        {keys && (
          <button type="button" className="small-btn" disabled={busy} onClick={() => open("key")}>
            Add Security Key
          </button>
        )}
        {!session.serverSlot && (
          <button
            type="button"
            className="small-btn"
            disabled={busy}
            onClick={() => open("replace")}
          >
            Replace The Key
          </button>
        )}
      </div>
      {error && <p role="alert">{error}</p>}
    </>
  );
}

type SheetProps = { session: Session; close: (sheet?: Sheet) => void; done: () => void };

function NewRecoveryKey({ session, close, done }: SheetProps) {
  const [recovery, setRecovery] = useState<string>();
  useEffect(() => void loadVault().then(() => setRecovery(newRecoveryKey())), []);
  async function save(recovery: string) {
    try {
      // The new one is added and the old one removed in one step.
      await session.change((keys, header) => ({
        insert: [recoverySlot(keys, newSlotId(), slotNames.recovery_key, recovery)],
        remove: header.slots.filter(({ kind }) => kind === "recovery_key").map(({ id }) => id),
      }));
    } catch (error) {
      throw new Error(failure(error));
    }
    done();
  }
  return (
    <Panel title="New Recovery Key" close={() => close()}>
      {recovery && (
        <RecoveryKey
          recovery={recovery}
          action="Use This Recovery Key"
          save={() => save(recovery)}
        />
      )}
    </Panel>
  );
}

function Form({
  title,
  action,
  close,
  save,
  children,
}: {
  title: string;
  action: string;
  close: () => void;
  save: (form: FormData) => Promise<void>;
  children: ReactNode;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setError("");
    try {
      await save(form);
    } catch (reason) {
      setError(failure(reason));
      setBusy(false);
    }
  }
  return (
    <Panel title={title} close={close}>
      <form className="grid gap-5" onSubmit={submit}>
        {children}
        {error && <p role="alert">{error}</p>}
        <button type="submit" className="primary justify-self-end" disabled={busy}>
          {busy ? "Working…" : action}
        </button>
      </form>
    </Panel>
  );
}

function Passphrase({ session, close, done }: SheetProps) {
  async function save(form: FormData) {
    const passphrase = String(form.get("passphrase"));
    if (passphrase !== form.get("again")) throw new Error("The two passphrases are different.");
    await session.change((keys, header) => {
      const old = header.slots.find(({ kind }) => kind === "passphrase");
      const slot = passphraseSlot(keys, old?.id ?? newSlotId(), slotNames.passphrase, passphrase);
      return old ? { replace: [slot] } : { insert: [slot] };
    });
    done();
  }
  return (
    <Form title="Passphrase" action="Save Passphrase" close={() => close()} save={save}>
      <label>
        New Passphrase
        <input
          className="field"
          type="password"
          name="passphrase"
          autoComplete="new-password"
          minLength={12}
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
      <p className="caption">
        A replaced passphrase still opens copies of the old key that somebody made. Replace the key
        if you think that happened.
      </p>
    </Form>
  );
}

function SecurityKey({ session, close, done }: SheetProps) {
  async function save(form: FormData) {
    const label = String(form.get("label")).trim() || slotNames.security_key;
    const slots = session.header?.slots.filter(({ kind }) => kind !== "server") ?? [];
    const slot = await makeKeySlot(session.keys, slots, session.account, label);
    await session.change(() => ({ insert: [slot] }));
    done();
  }
  return (
    <Form title="Security Key" action="Add Security Key" close={() => close()} save={save}>
      <p>
        Your browser asks for the key twice. It opens your homes on this address only, and you still
        sign in with your password.
      </p>
      <label>
        Name
        <input className="field" name="label" maxLength={60} placeholder="Blue key on my keyring" />
      </label>
    </Form>
  );
}
