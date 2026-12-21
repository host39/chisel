import type { AiCapabilities, LayoutDto, OptionResponse } from "@chisel/contracts";
import { confirmPlan, correctPlan } from "@web/api/routes/planReview";
import { Plan } from "@web/routes/home/Plan";
import { Notes, type PlanNotes, uncertain, usePlanNotes } from "@web/routes/home/PlanNotes";
import { useEffect, useRef, useState } from "react";

type Props = {
  project: string;
  notes: PlanNotes;
  option: OptionResponse;
  plan?: string;
  roles?: AiCapabilities;
  save: (next: OptionResponse) => void;
};

export function needsPlanReview(option: OptionResponse) {
  const { estimated, questions, rooms } = option.layout;
  return !option.review?.original && (estimated || questions.length > 0 || rooms.some(uncertain));
}

function Candidate({ layout }: { layout: LayoutDto }) {
  const notes = usePlanNotes(layout);
  return (
    <div className="candidate grid gap-3">
      <h3 className="font-semibold">Proposed layout · Check before saving</h3>
      <div className="h-64">
        <Plan rooms={layout.rooms} selected={-1} notes={notes} />
      </div>
      <Notes notes={notes} />
      <ul className="grid max-h-64 gap-2 overflow-auto">
        {layout.rooms.map((room) => (
          <li key={`${room.x}-${room.y}`}>
            <strong>{room.name}</strong> · {room.width / 1000} × {room.depth / 1000} m{" · "}
            {room.x / 1000} m right, {room.y / 1000} m down from plan origin
            <p>
              {room.openings.length
                ? room.openings
                    .map((o) => `${o.side} ${o.kind}, ${o.width} mm at ${o.offset} mm`)
                    .join(" · ")
                : "No openings shown"}
            </p>
          </li>
        ))}
      </ul>
      <p className="text-xs">Opening offsets start at the north or west end of each wall.</p>
    </div>
  );
}

export function PlanReview(props: Props) {
  const { option } = props;
  const required = needsPlanReview(option);
  if (option.parent || option.changes.length) {
    return required ? (
      <p>Choose the original plan in saved options to check its assumptions.</p>
    ) : null;
  }
  if (required)
    return (
      <section className="review-card p-4 text-sm">
        <h2 className="font-semibold">Check Your Floor Plan</h2>
        <ReviewForm {...props} required />
      </section>
    );
  return (
    <details className="grid gap-3 rounded-2xl border border-rule p-4 text-sm">
      <summary className="cursor-pointer font-semibold">Review or Correct Floor Plan</summary>
      <ReviewForm {...props} required={false} />
    </details>
  );
}

function message(reason: unknown) {
  return reason instanceof Error ? reason.message : "Couldn’t check your plan.";
}

function ReviewForm({
  notes,
  project,
  option,
  plan,
  roles,
  save,
  required,
}: Props & { required: boolean }) {
  const [answer, setAnswer] = useState("");
  const [answers, setAnswers] = useState<string[]>([]);
  const [draft, setDraft] = useState<LayoutDto>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => pending.current?.abort(), []);
  const role = roles?.vision && plan && option.review?.photo === plan ? "vision" : "chat";
  const recipient = roles?.[role];
  const history = [...(option.review?.answers ?? []), ...answers];

  async function submit(confirm: boolean) {
    const controller = new AbortController();
    pending.current = controller;
    setBusy(true);
    setError("");
    try {
      if (confirm) {
        const next = await confirmPlan(
          project,
          option.id,
          { layout: draft ?? null, answers },
          controller.signal
        );
        if (!controller.signal.aborted) save(next);
      } else {
        const updated = [...answers, answer.trim()];
        const candidate = await correctPlan(
          project,
          option.id,
          { role, answers: updated },
          controller.signal
        );
        if (controller.signal.aborted) return;
        setDraft(candidate);
        setAnswers(updated);
        setAnswer("");
      }
    } catch (reason) {
      if (!controller.signal.aborted) setError(message(reason));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mt-4 grid gap-3 wrap-anywhere">
      {required && <p>Check each note against your plan. Accepting applies to all notes.</p>}
      {option.review?.original && <p>Assumptions accepted. The original plan is still saved.</p>}
      {draft ? <Candidate layout={draft} /> : <Notes notes={notes} />}
      {history.length > 0 && (
        <p>
          <strong>Your answers</strong> · {history.join(" · ")}
        </p>
      )}
      {recipient && history.length < 20 && (
        <>
          <label>
            Describe a correction or answer a question
            <textarea
              className="mt-2 block w-full rounded-xl border border-rule bg-white p-3"
              maxLength={1000}
              disabled={busy}
              value={answer}
              onChange={(event) => setAnswer(event.target.value)}
              placeholder="The room north of the kitchen is a study, 3 m wide."
            />
          </label>
          <p>
            {recipient.provider} · {recipient.model} receives the layout, questions, and all answers
            {role === "vision" ? " with the original floor plan image." : " without an image."}
          </p>
          <button
            type="button"
            className="pill justify-self-start"
            disabled={busy || !answer.trim()}
            onClick={() => submit(false)}
          >
            Preview Correction
          </button>
        </>
      )}
      <Decision
        required={required}
        draft={!!draft}
        busy={busy}
        unsent={!!answer.trim()}
        accept={() => submit(true)}
        discard={() => {
          setDraft(undefined);
          setAnswers([]);
          setAnswer("");
          setError("");
        }}
      />
      {busy && <p role="status">Checking your plan…</p>}
      {error && <p role="alert">{error}</p>}
    </div>
  );
}

function Decision({
  required,
  draft,
  busy,
  unsent,
  accept,
  discard,
}: {
  required: boolean;
  draft: boolean;
  busy: boolean;
  unsent: boolean;
  accept: () => void;
  discard: () => void;
}) {
  if (!required && !draft) return null;
  return (
    <>
      <p>
        Accepting saves a separate layout with any remaining assumptions. Earlier options stay
        intact.
      </p>
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          className="pill bg-ink text-white"
          disabled={busy || unsent}
          onClick={accept}
        >
          {draft ? "Accept Corrected Layout" : "Accept Approximate Layout"}
        </button>
        {draft && (
          <button className="pill" type="button" disabled={busy} onClick={discard}>
            Discard Correction
          </button>
        )}
      </div>
    </>
  );
}
