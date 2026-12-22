import { loadRules } from "@chisel/wasm";
import { isVaultError, keyId } from "@rsauth/vault";
import { ApiError } from "@web/api/client";
import type { Account } from "@web/api/routes/auth";
import { cancelEnding, clearRecords, encryptedState } from "@web/api/routes/encrypted";
import { PageTitle } from "@web/components/Layout/PageTitle";
import { Panel } from "@web/components/Studio";
import { DefaultLoading } from "@web/components/Suspense/DefaultLoading";
import { EncryptionContext } from "@web/encryption/context";
import { resealRecords, restoreHomes, type Step, sealHomes } from "@web/encryption/convert";
import { Screen } from "@web/encryption/Screen";
import { aiNoticeRead, saveAiNotice } from "@web/encryption/seen";
import { Session } from "@web/encryption/session";
import { Store } from "@web/encryption/store";
import { Unlock } from "@web/encryption/Unlock";
import { openHomes, plainHomes } from "@web/homes";
import { log } from "@web/logging";
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";

type View =
  | { kind: "checking" | "locked" | "unproven" | "ending" }
  | { kind: "failed"; message: string }
  | { kind: "working"; title: string; done: number; total: number }
  | { kind: "open"; store?: Store };

/** Finishes what was started, here or on another device, and says what to show. */
async function prepare(
  session: Session,
  agree: () => Promise<boolean>,
  turnOff: boolean,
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
      const store = new Store(session.keys, agree);
      await restoreHomes(store, step("Writing Your Homes Back Without Encryption"));
    }
    await session.disable();
    return { kind: "open" };
  }
  if (ending) return { kind: "ending" };
  await sealHomes(session, step("Encrypting Your Homes"));
  const stuck = await resealRecords(session, step("Encrypting With The New Key"));
  return { kind: "open", store: new Store(session.keys, agree, stuck) };
}

type GateProps = { account?: Account; signOut: () => void; children: ReactNode };

/** Decides whether the pages work with plaintext or sealed homes. Until then they see nothing. */
export function EncryptionGate({ account, signOut, children }: GateProps) {
  const session = useMemo(() => account && new Session(account), [account]);
  const [view, show] = useState<View>({ kind: "checking" });
  const [question, ask] = useState<(agreed: boolean) => void>();
  const run = useRef(0);
  const open = view.kind === "open";

  const agree = useCallback(async () => {
    if (!account || aiNoticeRead(account.id)) return true;
    const agreed = await new Promise<boolean>((resolve) => ask(() => resolve));
    ask(undefined);
    if (agreed) saveAiNotice(account.id);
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
      if (!session) return next({ kind: "open" });
      try {
        next(await prepare(session, agree, turnOff, next));
      } catch (error) {
        if (isVaultError(error, "Unproven")) return next({ kind: "unproven" });
        log("warn", "web.encryption.start.failed", {
          name: error instanceof Error ? error.name : undefined,
        });
        next({ kind: "failed", message: problem(error) });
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
          The server says this account isn’t encrypted any more. This device can’t confirm it. If
          you turned encryption off on another device, continue. If not, sign out and ask the person
          who runs the server.
        </p>
        <button
          type="button"
          className="primary"
          onClick={() => {
            session?.forget();
            void start();
          }}
        >
          I Turned It Off
        </button>
      </Screen>
    );
  if (view.kind === "ending")
    return (
      <Screen title="Turning Encryption Off" signOut={signOut}>
        <p>
          This was started and isn’t finished. Nothing is lost. If another device is working on it
          now, let it finish.
        </p>
        <button type="button" className="primary" onClick={() => start(true)}>
          Continue Turning Off
        </button>
        <button
          type="button"
          className="secondary"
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
