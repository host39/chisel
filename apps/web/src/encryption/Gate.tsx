import { loadRules } from "@chisel/wasm";
import { isVaultError, keyId } from "@rsauth/vault";
import { ApiError } from "@web/api/client";
import type { Account } from "@web/api/routes/auth";
import { cancelEnding, clearRecords, encryptedState } from "@web/api/routes/encrypted";
import { PageTitle } from "@web/components/Layout/PageTitle";
import { Panel } from "@web/components/Studio";
import { DefaultLoading } from "@web/components/Suspense/DefaultLoading";
import { EncryptionContext } from "@web/encryption/context";
import {
  findUnsealed,
  resealRecords,
  restoreHomes,
  type Step,
  sealHomes,
} from "@web/encryption/convert";
import { Screen } from "@web/encryption/Screen";
import { aiNoticeRead, forgetEncryption, saveAiNotice, sawEncryption } from "@web/encryption/seen";
import { ConfirmEncryptionOff, Session } from "@web/encryption/session";
import { Store } from "@web/encryption/store";
import { Unlock } from "@web/encryption/Unlock";
import { openHomes, plainHomes } from "@web/homes";
import { log } from "@web/logging";
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";

type View =
  | { kind: "checking" | "locked" | "unproven" | "ending" | "unexpected" }
  | { kind: "failed"; message: string }
  | { kind: "working"; title: string; done: number; total: number }
  | { kind: "open"; store?: Store };

/** What to do with homes that the server should not have. Without an answer the person decides. */
type Unexpected = "add" | "leave";

/** Finishes what was started, here or on another device, and says what to show. */
async function prepare(
  session: Session,
  agree: () => Promise<boolean>,
  turnOff: boolean,
  unexpected: Unexpected | undefined,
  show: (view: View) => void
): Promise<View> {
  const step =
    (title: string): Step =>
    (done, total) =>
      show({ kind: "working", title, done, total });
  const standing = await session.check();
  if (standing === "off") {
    // The server deletes the sealed records with the vault. Any that stayed behind go now.
    if (session.offered && (await encryptedState()).ending === "copied") await clearRecords(false);
    return { kind: "open" };
  }
  if (standing === "locked" && !session.unlockWithPassword()) return { kind: "locked" };
  await loadRules();
  const { ending } = await encryptedState();
  if (turnOff) {
    if (ending !== "copied") {
      const { stale } = await findUnsealed(session);
      const store = new Store(session.keys, agree, new Set(stale));
      await restoreHomes(store, step("Writing Your Homes Back Without Encryption"));
    }
    await session.disable();
    return { kind: "open" };
  }
  if (ending) return { kind: "ending" };
  return seal(session, agree, unexpected, step);
}

/** Seals what isn't sealed with the current key yet, and asks before it touches surprises. */
async function seal(
  session: Session,
  agree: () => Promise<boolean>,
  unexpected: Unexpected | undefined,
  step: (title: string) => Step
): Promise<View> {
  if (session.complete && unexpected !== "add") {
    const { homes, stale } = await findUnsealed(session);
    if (!unexpected && (homes.length || stale.length)) return { kind: "unexpected" };
    return { kind: "open", store: new Store(session.keys, agree, new Set(stale)) };
  }
  await sealHomes(session, step("Encrypting Your Homes"));
  const stuck = await resealRecords(session, step("Encrypting With The New Key"));
  // A record that no key opens shows up under the damaged ones until the person deletes it.
  session.complete = stuck.size === 0;
  return { kind: "open", store: new Store(session.keys, agree, stuck) };
}

type GateProps = { account?: Account; signOut: () => void; children: ReactNode };

/** Decides whether the pages work with plaintext or sealed homes. Until then they see nothing. */
export function EncryptionGate({ account, signOut, children }: GateProps) {
  const session = useMemo(() => account && new Session(account), [account]);
  const [view, show] = useState<View>({ kind: "checking" });
  const [question, ask] = useState<(agreed: boolean) => void>();
  const run = useRef(0);
  const unexpected = useRef<Unexpected>(undefined);
  const open = view.kind === "open";

  const agree = useCallback(async () => {
    if (!account || aiNoticeRead(account.username)) return true;
    const agreed = await new Promise<boolean>((resolve) => ask(() => resolve));
    ask(undefined);
    if (agreed) saveAiNotice(account.username);
    return agreed;
  }, [account]);

  const start = useCallback(
    async (turnOff = false) => {
      const turn = ++run.current;
      const next = (view: View) => {
        if (turn !== run.current) return;
        if (view.kind === "open") openHomes(view.store ?? plainHomes);
        show(view);
      };
      openHomes(undefined);
      next({ kind: "checking" });
      // A server that suddenly asks nobody to sign in would get everything in plaintext.
      if (!session) return next({ kind: sawEncryption() ? "unproven" : "open" });
      try {
        const answer = unexpected.current;
        const result = await prepare(session, agree, turnOff, answer, next);
        // What was added once says nothing about what comes later.
        if (answer === "add") unexpected.current = undefined;
        next(result);
      } catch (error) {
        next(failure(error));
      }
    },
    [session, agree]
  );

  useEffect(() => {
    void start();
    return () => {
      run.current += 1;
      openHomes(undefined);
    };
  }, [start]);

  // Another device can turn encryption on or off, or replace the key, while this page is open.
  useEffect(() => {
    if (!open || !session) return;
    const restart = () => void start();
    async function look() {
      if (document.hidden || !session) return;
      const before = session.header?.kid;
      try {
        await session.check();
      } catch (error) {
        if (error instanceof ApiError || error instanceof TypeError) return;
        restart();
        return;
      }
      if (session.header?.kid !== before) restart();
    }
    window.addEventListener("chisel:encryption", restart);
    window.addEventListener("focus", look);
    return () => {
      window.removeEventListener("chisel:encryption", restart);
      window.removeEventListener("focus", look);
    };
  }, [open, session, start]);

  const store = view.kind === "open" ? view.store : undefined;
  const value = useMemo(
    () => ({ session, store, restart: () => void start(), turnOff: () => void start(true) }),
    [session, store, start]
  );

  if (view.kind === "open")
    return (
      <EncryptionContext.Provider value={value}>
        <div key={store && session ? keyId(session.keys) : "plain"} className="contents">
          {children}
        </div>
        {question && <AiNotice answer={question} />}
      </EncryptionContext.Provider>
    );
  if (view.kind === "checking")
    return (
      <>
        <PageTitle />
        <DefaultLoading />
      </>
    );
  if (view.kind === "locked" && session)
    return <Unlock session={session} done={() => start()} signOut={signOut} />;
  if (view.kind === "working")
    return (
      <Screen title={view.title}>
        <p>Keep this page open. If it closes, it continues the next time you sign in.</p>
        <progress className="w-full" value={view.done} max={view.total} />
        <p role="status">
          {view.done + 1} of {view.total}
        </p>
      </Screen>
    );
  if (view.kind === "unproven")
    return (
      <Screen title="Encryption Seems To Be Off" signOut={signOut}>
        <p>
          The server says your homes aren’t encrypted any more. This device can’t confirm it. If you
          turned encryption off on another device, continue. If not, sign out and ask the person who
          runs the server.
        </p>
        {session && (
          <button type="button" className="primary" onClick={() => start()}>
            Check Again
          </button>
        )}
        <button
          type="button"
          className="secondary"
          onClick={() => {
            if (session) session.forget();
            else forgetEncryption();
            void start();
          }}
        >
          I Turned It Off
        </button>
      </Screen>
    );
  if (view.kind === "unexpected")
    return (
      <Screen title="Unexpected Items On The Server" signOut={signOut}>
        <p>
          All your homes were encrypted with your current key. Now the server also has items without
          encryption or with an earlier key. A restored backup can cause this, but so can someone
          who tampers with the server. Add them only if you know why they are there.
        </p>
        <button
          type="button"
          className="primary"
          onClick={() => {
            unexpected.current = "leave";
            void start();
          }}
        >
          Leave Them Out
        </button>
        <button
          type="button"
          className="secondary"
          onClick={() => {
            unexpected.current = "add";
            void start();
          }}
        >
          Encrypt And Add Them
        </button>
      </Screen>
    );
  if (view.kind === "ending")
    return (
      <Screen title="Turning Encryption Off" signOut={signOut}>
        <p>
          The server says that you started this and it isn’t finished. If another device is working
          on it now, let it finish. If you didn’t start it, keep encryption. Continuing gives the
          server your homes without encryption.
        </p>
        <button type="button" className="secondary" onClick={() => start(true)}>
          Continue Turning Off
        </button>
        <button
          type="button"
          className="primary"
          onClick={() =>
            cancelEnding()
              .then(() => start())
              .catch((error) => show({ kind: "failed", message: problem(error) }))
          }
        >
          Keep Encryption
        </button>
      </Screen>
    );
  return (
    <Screen title="Couldn’t Open Your Homes" signOut={signOut}>
      <p role="alert">{view.kind === "failed" && view.message}</p>
      <button type="button" className="primary" onClick={() => start()}>
        Try Again
      </button>
    </Screen>
  );
}

function failure(error: unknown): View {
  if (error instanceof ConfirmEncryptionOff || isVaultError(error, "Unproven"))
    return { kind: "unproven" };
  log("warn", "web.encryption.start.failed", {
    name: error instanceof Error ? error.name : undefined,
  });
  return { kind: "failed", message: problem(error) };
}

function problem(error: unknown) {
  if (isVaultError(error, "Rollback") || isVaultError(error, "Seal"))
    return "The server sent an older or changed key for your encrypted homes. Nothing was sent. Ask the person who runs the server.";
  if (error instanceof ApiError) return error.message;
  if (error instanceof Error && !(error instanceof TypeError) && error.message.includes(" "))
    return error.message;
  return "Check your connection and try again. Nothing is lost.";
}

function AiNotice({ answer }: { answer: (agreed: boolean) => void }) {
  return (
    <Panel title="Before The AI Helps" close={() => answer(false)}>
      <div className="grid gap-4">
        <p>
          Your homes are encrypted, and an AI can’t read them that way. For each AI request, this
          device opens the photo, plan and layout that the request needs and sends them with it.
        </p>
        <p>
          Your Chisel server passes them to the AI connection shown next to the button and keeps
          nothing. The AI provider sees them. The answer is encrypted on this device before it is
          saved.
        </p>
        <div className="flex flex-wrap justify-end gap-3">
          <button type="button" className="secondary" onClick={() => answer(false)}>
            Send Nothing
          </button>
          <button type="button" className="primary accent" onClick={() => answer(true)}>
            Send It
          </button>
        </div>
      </div>
    </Panel>
  );
}
