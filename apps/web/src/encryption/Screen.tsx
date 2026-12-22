import { PageTitle } from "@web/components/Layout/PageTitle";
import type { ReactNode } from "react";

/** One question or message in place of the pages. */
export function Screen({
  title,
  signOut,
  children,
}: {
  title: string;
  signOut?: () => void;
  children: ReactNode;
}) {
  return (
    <div className="mx-auto flex min-h-[calc(100svh-4rem)] max-w-sm flex-col justify-center gap-5">
      <PageTitle page={title} />
      <img src="/chisel-lockup.svg" alt="Chisel" width="118" height="38" className="mb-6 w-max" />
      <h1 className="display">{title}</h1>
      {children}
      {signOut && (
        <button type="button" className="link w-max" onClick={signOut}>
          Sign Out
        </button>
      )}
    </div>
  );
}
