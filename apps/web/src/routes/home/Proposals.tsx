import type { OptionResponse, PhotoResponse } from "@chisel/contracts";
import { decide, proposals } from "@web/api/routes/design";
import { useEffect, useEffectEvent, useState } from "react";

type Props = {
  project: string;
  options: OptionResponse[];
  references: PhotoResponse[];
  save: (option: OptionResponse) => void;
  revision: number;
  preview?: OptionResponse;
  inspect: (draft?: OptionResponse) => void;
};
export function Proposals({
  project,
  options,
  references,
  save,
  revision,
  preview,
  inspect,
}: Props) {
  const [drafts, setDrafts] = useState<OptionResponse[]>([]);
  const [error, setError] = useState("");
  const [decisionError, refuse] = useState("");
  const [busy, setBusy] = useState(false);
  const received = useEffectEvent((pending: OptionResponse[]) => {
    if (preview && !pending.some((item) => item.id === preview.id)) inspect(undefined);
    setDrafts(pending);
    setError("");
  });
  useEffect(() => {
    if (busy) return;
    const controller = new AbortController();
    async function refresh() {
      if (document.hidden) return;
      try {
        const pending = await proposals(project, controller.signal);
        if (!controller.signal.aborted) received(pending);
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
  }, [project, revision, busy]);
  async function review(id: string, action: "accept" | "reject") {
    setBusy(true);
    refuse("");
    try {
      const result = await decide(project, id, action);
      setDrafts((previous) => previous.filter((item) => item.id !== id));
      if (preview?.id === id) inspect(undefined);
      if (action === "accept") save(result);
    } catch {
      refuse("Couldn’t apply this decision. The change may already have been reviewed.");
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
          <section className="proposal" key={draft.id}>
            <h3 className="home-title">Review Change</h3>
            <div>
              <p>
                From {parent?.summary ?? "another option"} · {room.name} · {change.side} ·{" "}
                {change.pattern ?? change.kind} · {change.color}
                {change.accent && ` and ${change.accent}`}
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
            </div>
            <div className="flex flex-wrap gap-3">
              <button
                type="button"
                className="small-btn"
                aria-pressed={preview?.id === draft.id}
                onClick={() => inspect(preview?.id === draft.id ? undefined : draft)}
              >
                {preview?.id === draft.id ? "Hide Draft" : "Preview"}
              </button>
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
      {(decisionError || error) && <p role="alert">{decisionError || error}</p>}
    </>
  );
}
