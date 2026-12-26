import { loadRules } from "@chisel/wasm";
import { isVaultError, keyId } from "@rsauth/vault";
import { ApiError } from "@web/api/client";
import type { Account } from "@web/api/routes/auth";
import { PageTitle } from "@web/components/Layout/PageTitle";
import { Panel } from "@web/components/Studio";
import { DefaultLoading } from "@web/components/Suspense/DefaultLoading";
import { EncryptionContext } from "@web/encryption/context";
import { findUnsealed, resealRecords, type Step } from "@web/encryption/convert";
import { Screen } from "@web/encryption/Screen";
import { aiNoticeRead, saveAiNotice } from "@web/encryption/seen";
import { Session } from "@web/encryption/session";
import { Store } from "@web/encryption/store";
import { Unlock } from "@web/encryption/Unlock";
import { openHomes } from "@web/homes";
import { log } from "@web/logging";
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";

type View =
  | { kind: "checking" | "locked" | "unexpected" | "startedOver" }
  | { kind: "failed"; message: string }
  | { kind: "working"; title: string; done: number; total: number }
  | { kind: "open"; store: Store };

/** What to do with homes that the server should not have. Without an answer the person decides. */
type Unexpected = "add" | "leave";

/** Finishes what was started, here or on another device, and says what to show. */
async function prepare(
  session: Session,
  agree: () => Promise<boolean>,
  unexpected: Unexpected | undefined,
  show: (view: View) => void
): Promise<View> {
  const step =
    (title: string): Step =>
    (done, total) =>
      show({ kind: "working", title, done, total });
  const standing = await session.check();
  if (standing === "locked" && !(await session.unlockWithPassword())) return { kind: "locked" };
  await loadRules();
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
    const stale = (await findUnsealed(session)).map(({ id }) => id);
    if (!unexpected && stale.length) return { kind: "unexpected" };
    return { kind: "open", store: new Store(session.keys, agree, new Set(stale)) };
  }

  const stuck = await resealRecords(session, step("Encrypting With The New Key"));
  // A record that no key opens shows up under the damaged ones until the person deletes it.
  session.complete = stuck.size === 0;
  return { kind: "open", store: new Store(session.keys, agree, stuck) };
}

type GateProps = { account: Account; signOut: () => void; children: ReactNode };

/** Open the workspace only after verifying the vault. */
export function EncryptionGate({ account, signOut, children }: GateProps) {
  const session = useMemo(() => new Session(account), [account]);
  const [view, show] = useState<View>({ kind: "checking" });
  const [question, ask] = useState<(agreed: boolean) => void>();
  const run = useRef(0);
  const unexpected = useRef<Unexpected>(undefined);
  const open = view.kind === "open";

  const agree = useCallback(async () => {
    if (aiNoticeRead(account.username)) return true;
    const agreed = await new Promise<boolean>((resolve) => ask(() => resolve));
    ask(undefined);
    if (agreed) saveAiNotice(account.username);
    return agreed;
  }, [account]);

  const start = useCallback(async () => {
    const turn = ++run.current;
    const next = (view: View) => {
      if (turn !== run.current) return;
      if (view.kind === "open") openHomes(view.store);
      show(view);
    };
    openHomes(undefined);
    next({ kind: "checking" });
    try {
      const answer = unexpected.current;
      const result = await prepare(session, agree, answer, next);
      // What was added once says nothing about what comes later.
      if (answer === "add") unexpected.current = undefined;
      next(result);
    } catch (error) {
      next(failure(error));
    }
  }, [session, agree]);

  useEffect(() => {
    let active = true;
    let started = false;
    queueMicrotask(() => {
      if (!active) return;
      started = true;
      void start();
    });
    return () => {
      active = false;
      run.current += 1;
      // Strict Mode cleans up once before the microtask can start this session.
      if (started) session.close();
      openHomes(undefined);
    };
  }, [start, session]);

  // Another device can change access or replace the key, while this page is open.
  useEffect(() => {
    if (!open) return;
    const restart = () => void start();
    async function look() {
      if (document.hidden) return;
      const before = session.header?.epoch;
      try {
        await session.check();
      } catch (error) {
        if (error instanceof TypeError) return;
        restart();
        return;
      }
      if (session.header?.epoch !== before) restart();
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
    () => ({ session, store, restart: () => void start() }),
    [session, store, start]
  );

  if (view.kind === "open")
    return (
      <EncryptionContext.Provider value={value}>
        <div key={keyId(session.keys)} className="contents">
          {session.grantUncertain && (
            <p className="p-3 text-center" role="alert">
              The server may have received your key even though access wasn’t confirmed. In
              Settings, choose Replace The Key to protect future changes.
            </p>
          )}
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
  if (view.kind === "locked")
    return <Unlock session={session} done={() => start()} signOut={signOut} />;
  if (view.kind === "startedOver")
    return (
      <Screen title="Did You Start Over?" signOut={signOut}>
        <p role="alert">
          The server says your account started over and your previous homes are gone. If you didn’t
          do this, sign out and contact your server administrator.
        </p>
        <p>
          Confirm only if you started over. This device will forget the old vault and the server may
          be able to open your new homes.
        </p>
        <button
          type="button"
          className="secondary"
          onClick={() => {
            try {
              session.confirmReset();
              void start();
            } catch (error) {
              show(failure(error));
            }
          }}
        >
          I Started Over
        </button>
      </Screen>
    );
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
  if (view.kind === "unexpected")
    return (
      <Screen title="Unexpected Items On The Server" signOut={signOut}>
        <p>
          All your homes were encrypted with your current key. Now the server also has items with an
          earlier key. A restored backup can cause this, but so can someone who tampers with the
          server. Add them only if you know why they are there.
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
  return (
    <Screen title="Couldn’t Open Your Homes" signOut={signOut}>
      {session.grantUncertain && (
        <p role="alert">
          The server may have received your key. After signing in, check Settings and choose Replace
          The Key to protect future changes.
        </p>
      )}
      {session.canKeepServer ? (
        <>
          <p role="alert">
            We couldn’t confirm the switch to device-only access. The server still reports the
            previous key. Try again first. Keeping previous access lets the server open your data.
          </p>
          <button
            type="button"
            className="secondary"
            onClick={() => {
              session.keepServer();
              void start();
            }}
          >
            Keep Previous Server Access
          </button>
        </>
      ) : (
        <p role="alert">{view.kind === "failed" && view.message}</p>
      )}
      <button type="button" className="primary" onClick={() => start()}>
        Try Again
      </button>
    </Screen>
  );
}

function failure(error: unknown): View {
  if (isVaultError(error, "StartedOver")) return { kind: "startedOver" };
  log("warn", "web.encryption.start.failed", {
    name: error instanceof Error ? error.name : undefined,
  });
  return { kind: "failed", message: problem(error) };
}

function problem(error: unknown) {
  if (error instanceof ApiError && error.code === "SERVER_KEY_LOST")
    return "The server can’t open its copy of your key. Use an unlocked device to restore server access.";
  if (
    isVaultError(error, "Unproven") ||
    isVaultError(error, "OnlyMyDevices") ||
    isVaultError(error, "Rollback") ||
    isVaultError(error, "Seal")
  )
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
