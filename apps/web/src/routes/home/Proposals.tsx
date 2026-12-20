import type { OptionResponse, PhotoResponse } from "@chisel/contracts";
import { decide, proposals } from "@web/api/routes/design";
import { useEffect, useState } from "react";

type Props = {
  project: string;
  options: OptionResponse[];
  references: PhotoResponse[];
  save: (option: OptionResponse) => void;
  revision: number;
};
export function Proposals({ project, options, references, save, revision }: Props) {
  const [drafts, setDrafts] = useState<OptionResponse[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    async function refresh() {
      if (document.hidden) return;
      try {
        const pending = await proposals(project, controller.signal);
        if (!controller.signal.aborted) setDrafts(pending);
      } catch {
        if (!controller.signal.aborted) setError("Couldn’t load proposed edits.");
      }
    }
    if (revision >= 0) void refresh();
    const timer = window.setInterval(refresh, 20000);
    return () => {
      window.clearInterval(timer);
      controller.abort();
    };
  }, [project, revision]);
  async function review(id: string, action: "accept" | "reject") {
    setBusy(true);
    setError("");
    try {
      const result = await decide(project, id, action);
      setDrafts((previous) => previous.filter((item) => item.id !== id));
      if (action === "accept") save(result);
    } catch {
      setError("Couldn’t apply this decision. The change may already have been reviewed.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      {drafts.map((draft) => {
        const change = draft.changes.at(-1);
        if (!change) return null;
        const room = draft.layout.rooms[change.room];
        const parent = options.find((entry) => entry.id === draft.parent);
        const reference = references.findIndex((f) => f.id === change.reference);
        return (
          <section className="grid gap-3 bg-[#f4e7bf] p-5" key={draft.id}>
            <h3 className="home-title">Review Change</h3>
            <p>
              From {parent?.summary ?? "another option"} · {room.name} · {change.side} ·{" "}
              {change.kind} · {change.color}
            </p>
            {change.kind !== "finish" && (
              <p>
                Width {change.width} mm · Depth {change.depth} mm · Height {change.height} mm ·
                Offset {change.offset} mm
              </p>
            )}
            {change.reference && (
              <p>
                {reference >= 0 ? `Reference ${reference + 1}` : "Reference removed"} · Crop{" "}
                {change.crop?.join(", ")} (thousandths)
              </p>
            )}
            <div className="flex flex-wrap gap-3">
              <button
                type="button"
                className="primary"
                disabled={busy}
                onClick={() => review(draft.id, "accept")}
              >
                Save Option
              </button>
              <button
                type="button"
                className="pill"
                disabled={busy}
                onClick={() => review(draft.id, "reject")}
              >
                Discard
              </button>
            </div>
          </section>
        );
      })}
      {error && <p role="alert">{error}</p>}
    </>
  );
}
