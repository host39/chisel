import { fetchHealth } from "@web/api/routes/health";
import { PageTitle } from "@web/components/Layout/PageTitle";
import { Recipients } from "@web/components/Recipients";
import { useEffect, useState } from "react";

const messages = {
  checking: "Connecting to the server…",
  connected: "Connected to the server.",
  unavailable: "Couldn’t reach the server. Check your connection and try again.",
};

export default function HomePage() {
  const [status, setStatus] = useState<keyof typeof messages>("checking");

  useEffect(() => {
    if (status !== "checking") return;

    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      controller.abort();
      setStatus("unavailable");
    }, 10000);

    fetchHealth(controller.signal)
      .then((health) => {
        if (!controller.signal.aborted) {
          setStatus(health.status === "healthy" ? "connected" : "unavailable");
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) setStatus("unavailable");
      });

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [status]);

  return (
    <div className="flex min-h-[calc(100svh-4rem)] flex-col items-center justify-center">
      <PageTitle />
      <h1>
        <img src="/chisel-lockup.svg" alt="Chisel" width="199" height="64" />
      </h1>
      <div className="mt-8 w-full max-w-xs border-rule border-t pt-6 text-center">
        <p role="status" className="text-sm leading-6">
          {messages[status]}
        </p>
        <button
          type="button"
          className="mt-5 min-h-11 rounded-[3px] bg-accent px-5 text-sm font-medium text-white hover:bg-accent-pressed focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ink disabled:cursor-wait disabled:opacity-60"
          disabled={status === "checking"}
          onClick={() => setStatus("checking")}
        >
          {status === "unavailable" ? "Try Again" : "Check Connection"}
        </button>
        {status === "connected" && <Recipients />}
      </div>
    </div>
  );
}
