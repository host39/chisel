import type { HomeOption, LayoutDto } from "@chisel/contracts";
import { roomHeights } from "@chisel/wasm";
import { PageTitle } from "@web/components/Layout/PageTitle";
import { Photo } from "@web/components/Photo";
import { recipientName, useRecipients } from "@web/components/Recipients";
import { Icon } from "@web/components/Studio";
import { homeApi } from "@web/homes";
import { useHome } from "@web/routes/home/home";
import { Disclaimer, Navigation, Notice } from "@web/routes/home/Navigation";
import { sequence } from "@web/routes/home/options";
import { Plan } from "@web/routes/home/Plan";
import {
  meters,
  type NoteValue,
  needsReview,
  type PlanNote,
  planNotes,
  readLength,
  roomSize,
  settleNote,
} from "@web/routes/home/planNotes";
import { isSvg, readSvg } from "@web/routes/home/vector";
import path from "@web/routes/path";
import { lazy, type SubmitEvent, Suspense, useRef, useState } from "react";
import { Link, Navigate, useNavigate } from "react-router-dom";

const Scene = lazy(() => import("@web/routes/home/Scene"));

export function PlanPage() {
  const { home, current, options } = useHome();
  if (!current) return <Navigate to={path.home(home.id)} replace />;
  const root = needsReview(current) ? current : (sequence(current, options)[0] ?? current);
  return (
    <>
      <PageTitle page="Check Your Plan" />
      <Navigation back={home.name} to={needsReview(root) ? path.homes : path.home(home.id)} />
      <Notice />
      <Check key={root.id} root={root} />
    </>
  );
}

type Settled = {
  id: string;
  title: string;
  answer: string;
  apply?: (layout: LayoutDto) => LayoutDto;
};

function noteTitle(note: PlanNote) {
  if (note.kind === "question") return note.text;
  return note.kind === "room" ? "What is this room?" : "How wide is this room?";
}

/** Answers collect here and change only this page until the person builds the home. */
function usePlanAnswers(root: HomeOption) {
  const { home, plan, save } = useHome();
  const roles = useRecipients();
  const navigate = useNavigate();
  const [layout, setLayout] = useState<LayoutDto>(root.layout);
  const [answers, setAnswers] = useState<string[]>([]);
  const [settled, settle] = useState<Settled[]>([]);
  const [step, setStep] = useState("");
  const [error, setError] = useState("");
  const role = roles?.vision && plan && root.review?.photo === plan.id ? "vision" : "chat";

  async function work(label: string, task: () => Promise<void>) {
    setError("");
    setStep(label);
    try {
      await task();
      return true;
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Couldn’t check your plan.");
      return false;
    } finally {
      setStep("");
    }
  }
  function answer(note: PlanNote, text: string, sentence: string, value: NoteValue = {}) {
    const apply = settleNote(note, value);
    setAnswers((previous) => [...previous, sentence]);
    settle((previous) => [
      ...previous,
      { id: note.id, title: noteTitle(note), answer: text, apply },
    ]);
    setLayout(apply);
  }
  function correct(text: string, note?: PlanNote) {
    const updated = [...answers, note?.kind === "question" ? `${note.text} ${text}` : text];
    return work("Checking your answer…", async () => {
      const next: Settled = {
        id: `answer-${updated.length}`,
        title: note ? noteTitle(note) : "Your Correction",
        answer: text,
        apply: note && settleNote(note, {}),
      };
      const reading = await homeApi().correctPlan(home.id, root.id, { role, answers: updated });
      setAnswers(updated);
      settle([...settled, next]);
      setLayout(
        [...settled, next].reduce<LayoutDto>(
          (layout, { apply }) => apply?.(layout) ?? layout,
          reading
        )
      );
    });
  }
  function build(guesses: boolean) {
    return work("Building your home…", async () => {
      const decision =
        guesses || !answers.length ? { layout: null, answers: [] } : { layout, answers };
      save(await homeApi().confirmPlan(home.id, root.id, decision));
      navigate(path.home(home.id));
      window.scrollTo(0, 0);
    });
  }
  function reset() {
    setLayout(root.layout);
    setAnswers([]);
    settle([]);
    setError("");
  }
  return {
    layout,
    settled,
    step,
    error,
    recipient: roles?.[role],
    sendsPlan: role === "vision",
    work,
    answer,
    correct,
    build,
    reset,
  };
}

type Answers = ReturnType<typeof usePlanAnswers>;

function Check({ root }: { root: HomeOption }) {
  const { home } = useHome();
  const answers = usePlanAnswers(root);
  const { layout, settled, step, error, recipient } = answers;
  const [focus, setFocus] = useState(0);
  const review = needsReview(root);
  const correctable = !root.parent && !root.changes.length;
  const notes = correctable ? planNotes(layout) : [];
  const active = Math.min(focus, notes.length - 1);
  return (
    <>
      <div className="studio-title">
        <h1 className="display">{review ? "Let’s Check Your Plan" : "Correct Your Plan"}</h1>
        <p className="caption">
          {home.name}
          {review && ` · ${notes.length} of ${notes.length + settled.length} notes left`}
        </p>
      </div>
      <div className="plan-table">
        <Source root={root} layout={layout} />
        <section className="stickies" aria-label="Notes">
          {settled.map((item) => (
            <article className="sticky settled" key={item.id}>
              <h2>
                <span className="badge">
                  <Icon name="check" size={13} />
                </span>
                {item.title}
              </h2>
              <p>{item.answer}</p>
            </article>
          ))}
          {notes.map((note, index) => (
            <Note
              key={note.id}
              note={note}
              number={index + 1}
              active={index === active}
              layout={layout}
              busy={!!step}
              focus={() => setFocus(index)}
              answer={answers.answer}
              ask={recipient ? (text) => answers.correct(text, note) : undefined}
            />
          ))}
          {!notes.length && correctable && recipient && (
            <Correction busy={!!step} send={(text) => answers.correct(text)} />
          )}
          {!correctable && (
            <p className="caption">
              This home started with furniture in place, so its plan can’t be corrected here.
            </p>
          )}
          {settled.length > 0 && (
            <button
              type="button"
              className="link justify-self-start"
              disabled={!!step}
              onClick={answers.reset}
            >
              Start Over
            </button>
          )}
        </section>
        <Becomes root={root} layout={layout} notes={notes} focus={(index) => setFocus(index)} />
      </div>
      {recipient && correctable && (
        <p className="recipient">
          Typed answers go to {recipientName(recipient)} with this layout
          {answers.sendsPlan ? " and your plan." : "."} Taps stay on this device until you build the
          home.
        </p>
      )}
      {step && <p role="status">{step}</p>}
      {error && (
        <p role="alert" className="notice">
          {error}
        </p>
      )}
      <Actions
        answers={answers}
        review={review}
        skip={notes.length > 1 ? () => setFocus((active + 1) % notes.length) : undefined}
      />
      <Disclaimer />
    </>
  );
}

/** The plan this layout was read from. A drawing stands in when that image is gone or replaced. */
function Source({ root, layout }: { root: HomeOption; layout: LayoutDto }) {
  const { home, plan } = useHome();
  const read = plan && root.review?.photo === plan.id;
  return (
    <section className="paper" aria-label="Your plan">
      {read ? (
        <Photo
          project={home.id}
          id={plan.id}
          label="Your uploaded floor plan"
          className="contain-image"
        />
      ) : (
        <Plan rooms={layout.rooms} />
      )}
      <p className="eyebrow text-muted">{read ? "Your Plan" : "Your Drawing"}</p>
    </section>
  );
}

/** The home as Chisel understands it, with the numbers of the open notes. */
function Becomes({
  root,
  layout,
  notes,
  focus,
}: {
  root: HomeOption;
  layout: LayoutDto;
  notes: PlanNote[];
  focus: (index: number) => void;
}) {
  // A room can have two notes. One pin per room is enough.
  const pins = notes.flatMap((note, index) => {
    if (note.kind === "question") return [];
    const first = notes.findIndex((other) => "room" in other && other.room === note.room);
    return first === index
      ? [{ room: note.room, label: String(index + 1), open: () => focus(index) }]
      : [];
  });
  return (
    <section className="becomes">
      <p className="eyebrow text-muted">Becomes</p>
      <div className="stage">
        <Suspense fallback={<p role="status">Preparing your home…</p>}>
          <Scene
            changes={root.changes}
            rooms={layout.rooms}
            selected={-1}
            select={(room) => {
              const index = notes.findIndex((note) => "room" in note && note.room === room);
              if (index >= 0) focus(index);
            }}
            notes={pins}
          />
        </Suspense>
      </div>
      <Facts layout={layout} />
    </section>
  );
}

function Facts({ layout }: { layout: LayoutDto }) {
  const { ceiling, door, sill } = roomHeights();
  return (
    <dl className="facts">
      <div>
        <dt className="eyebrow text-muted">Scale</dt>
        <dd>{layout.estimated ? "Estimated" : "From your plan"}</dd>
        <dd className="caption">
          {layout.rooms[0].name} is {roomSize(layout.rooms[0])}
        </dd>
      </div>
      <div>
        <dt className="eyebrow text-muted">Defaults Used</dt>
        <dd>Ceiling {meters(ceiling)}</dd>
        <dd className="caption">
          Doors {meters(door)} high, window sills {meters(sill)}
        </dd>
      </div>
      <div>
        <dt className="eyebrow text-muted">Hatched</dt>
        <dd>Not sure yet</dd>
        <dd className="caption">No changes or photos until you build the home</dd>
      </div>
    </dl>
  );
}

function Actions({
  answers: { build, settled, step, work },
  review,
  skip,
}: {
  answers: Answers;
  review: boolean;
  skip?: () => void;
}) {
  const { home, options } = useHome();
  return (
    <>
      <div className="plan-actions">
        <Replace busy={!!step} work={work} />
        {review ? (
          <>
            <button
              type="button"
              className="secondary guesses"
              disabled={!!step}
              onClick={() => build(true)}
            >
              Keep My Guesses
            </button>
            {skip && (
              <button type="button" className="secondary skip" onClick={skip}>
                Skip For Now
              </button>
            )}
          </>
        ) : (
          <Link className="secondary" to={path.home(home.id)}>
            Back To The Home
          </Link>
        )}
        {(review || settled.length > 0) && (
          <button
            type="button"
            className="primary accent"
            disabled={!!step}
            onClick={() => build(false)}
          >
            Build My Home
          </button>
        )}
      </div>
      {!review && settled.length > 0 && options.length > 1 && (
        <p className="caption">
          Building starts a new option from the corrected plan. Your other options stay as they are.
        </p>
      )}
    </>
  );
}

const roomNames = ["Study", "Bedroom", "Storage", "Dining"];

function Note({
  note,
  number,
  active,
  layout,
  busy,
  focus,
  answer,
  ask,
}: {
  note: PlanNote;
  number: number;
  active: boolean;
  layout: LayoutDto;
  busy: boolean;
  focus: () => void;
  answer: Answers["answer"];
  ask?: (text: string) => Promise<boolean>;
}) {
  const [typing, type] = useState(false);
  const [problem, setProblem] = useState("");
  const room = note.kind === "question" ? undefined : layout.rooms[note.room];
  function name(text: string) {
    if (room)
      answer(note, text, `The room read as "${room.name}", ${roomSize(room)}, is: ${text}.`, {
        name: text,
      });
  }
  function measure(width?: number) {
    if (!room) return;
    const length = meters(width ?? room.width);
    answer(note, length, `${room.name} is ${length} wide${width ? "" : ", as read"}.`, { width });
  }
  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const text = String(new FormData(event.currentTarget).get("answer")).trim();
    if (!text) return;
    if (note.kind === "question") {
      void ask?.(text);
      return;
    }
    if (note.kind === "room") {
      name(text);
      return;
    }
    const length = readLength(text);
    if (length) measure(length);
    else setProblem("Type a length between 0.4 and 50 m, like 4.65.");
  }
  const chips = {
    room: roomNames.map((text) => ({ text, use: () => name(text) })),
    scale: [{ text: `Keep ${meters(room?.width ?? 0)}`, use: () => measure() }],
    question: [
      {
        text: "Keep As Read",
        use: () => answer(note, "Keep as read", `${noteTitle(note)} Keep it as read.`),
      },
    ],
  }[note.kind];
  const other = { room: "Other", scale: "Type The Length", question: "Type An Answer" }[note.kind];
  const placeholder = { room: "Laundry", scale: "4.65 m", question: "It is an opening" }[note.kind];
  return (
    <article className={active ? "sticky active" : "sticky"} onFocus={focus}>
      <h2>
        <span className="badge">{number}</span>
        {noteTitle(note)}
      </h2>
      {room && (
        <p>
          {note.kind === "room"
            ? `Your plan shows “${room.name}”, ${roomSize(room)}.`
            : `The scale is a guess. ${room.name} would be ${roomSize(room)}.`}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        {chips.map(({ text, use }) => (
          <button type="button" className="pill" key={text} disabled={busy} onClick={use}>
            {text}
          </button>
        ))}
        {(note.kind !== "question" || ask) && !typing && (
          <button type="button" className="pill" disabled={busy} onClick={() => type(true)}>
            {other}
          </button>
        )}
      </div>
      {typing && (
        <form className="flex gap-2" onSubmit={submit}>
          <input
            // biome-ignore lint/a11y/noAutofocus: the person just asked for this field.
            autoFocus
            name="answer"
            className="field"
            maxLength={note.kind === "question" ? 500 : 80}
            aria-label={other}
            placeholder={placeholder}
            disabled={busy}
          />
          <button type="submit" className="small-btn" disabled={busy}>
            {note.kind === "question" ? "Send" : "Use"}
          </button>
        </form>
      )}
      {problem && <p role="alert">{problem}</p>}
    </article>
  );
}

function Correction({ busy, send }: { busy: boolean; send: (text: string) => Promise<boolean> }) {
  return (
    <form
      className="sticky active"
      onSubmit={async (event) => {
        event.preventDefault();
        const form = event.currentTarget;
        const text = String(new FormData(form).get("correction")).trim();
        if (!text) return;
        if (await send(text)) form.reset();
      }}
    >
      <h2>Anything Else To Fix?</h2>
      <textarea
        className="field"
        name="correction"
        rows={2}
        maxLength={1000}
        disabled={busy}
        aria-label="Describe a correction"
        placeholder="The room north of the kitchen is 3 m wide"
      />
      <button type="submit" className="small-btn justify-self-start" disabled={busy}>
        Show The Correction
      </button>
    </form>
  );
}

/** A failed replacement leaves the previous source upload available. */
function Replace({ busy, work }: { busy: boolean; work: Answers["work"] }) {
  const { home, plan, upload, save } = useHome();
  const vision = useRecipients()?.vision;
  const file = useRef<HTMLInputElement>(null);
  const navigate = useNavigate();
  async function read(next: File) {
    if (isSvg(next)) {
      save(await homeApi().importLayout(home.id, await readSvg(next)));
    } else {
      const photo = await upload(next, "plan", plan);
      if (!photo) return;
      if (!vision) throw new Error("Plan saved. This server has no AI connection to read it.");
      save(await homeApi().readPlan(home.id, photo.id));
    }
    navigate(path.plan(home.id), { replace: true });
  }
  return (
    <>
      <input
        hidden
        ref={file}
        type="file"
        aria-label="Replace plan"
        accept="image/jpeg,image/png,image/webp,application/pdf,.svg,image/svg+xml"
        onChange={(event) => {
          const next = event.target.files?.[0];
          event.target.value = "";
          if (!next) return;
          void work("Reading your new plan…", () => read(next));
        }}
      />
      <button
        type="button"
        className="secondary replace"
        disabled={busy}
        title={vision ? `${recipientName(vision)} reads the new plan` : undefined}
        onClick={() => file.current?.click()}
      >
        <Icon name="upload" /> Replace Plan
      </button>
    </>
  );
}
