import type { HomeOption } from "@chisel/contracts";
import { decide, proposals } from "@web/api/routes/design";
import { useEffect, useState } from "react";

/** Changes that wait for a decision. Outside assistants can add some at any time. */
export function useProposals(project: string) {
  const [drafts, setDrafts] = useState<HomeOption[]>([]);
  const [error, setError] = useState("");
  const [offline, setOffline] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (busy) return;
    const controller = new AbortController();
    async function refresh() {
      if (document.hidden) return;
      try {
        const pending = await proposals(project, controller.signal);
        if (controller.signal.aborted) return;
        setOffline(false);
        // A proposal never changes. Keep the known ones, so the 3D view is not built again.
        setDrafts((previous) =>
          pending.map((draft) => previous.find(({ id }) => id === draft.id) ?? draft)
        );
      } catch {
        if (!controller.signal.aborted) setOffline(true);
      }
    }
    void refresh();
    const timer = window.setInterval(refresh, 20_000);
    return () => {
      window.clearInterval(timer);
      controller.abort();
    };
  }, [project, busy]);
  async function settle(id: string, action: "accept" | "reject") {
    setBusy(true);
    setError("");
    try {
      const option = await decide(project, id, action);
      setDrafts((previous) => previous.filter((draft) => draft.id !== id));
      return option;
    } catch {
      setError("Couldn’t save this decision. The change may already have been reviewed.");
    } finally {
      setBusy(false);
    }
  }
  function add(draft: HomeOption) {
    setError("");
    setDrafts((previous) => [draft, ...previous.filter(({ id }) => id !== draft.id)]);
  }
  return {
    drafts,
    error: error || (offline ? "Couldn’t load proposed changes." : ""),
    busy,
    settle,
    add,
  };
}
