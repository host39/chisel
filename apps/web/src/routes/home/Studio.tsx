import type { HomeOption, RoomDto, Side } from "@chisel/contracts";
import { importLayout, readPlan } from "@web/api/routes/design";
import { useHotkeys } from "@web/components/hotkeys";
import { PageTitle } from "@web/components/Layout/PageTitle";
import { Photo } from "@web/components/Photo";
import { recipientName, useRecipients } from "@web/components/Recipients";
import { Icon } from "@web/components/Studio";
import { Composer } from "@web/routes/home/Composer";
import { Conversation } from "@web/routes/home/Conversation";
import { useHome } from "@web/routes/home/home";
import { useLibrary } from "@web/routes/home/Library";
import { MoodBoard } from "@web/routes/home/MoodBoard";
import { Disclaimer, Navigation, Notice } from "@web/routes/home/Navigation";
import {
  counterpart,
  differingView,
  inOrder,
  latestChange,
  optionLetter,
  optionName,
  plural,
  viewOf,
} from "@web/routes/home/options";
import { Placement, Proposal, proposedChange, Saved } from "@web/routes/home/Proposal";
import { needsReview, uncertain } from "@web/routes/home/planNotes";
import { useProposals } from "@web/routes/home/proposals";
import type { SceneView } from "@web/routes/home/Scene";
import { Timeline } from "@web/routes/home/Timeline";
import { Picker } from "@web/routes/home/Upload";
import { isSvg, readSvg } from "@web/routes/home/vector";
import path from "@web/routes/path";
import { lazy, type RefObject, Suspense, useEffect, useMemo, useRef, useState } from "react";
import { Navigate, useLocation, useNavigate } from "react-router-dom";

const Scene = lazy(() => import("@web/routes/home/Scene"));

export function Studio() {
  const { home, current } = useHome();
  if (current && needsReview(current)) return <Navigate to={path.plan(home.id)} replace />;
  return (
    <>
      <PageTitle page={home.name} />
      <Navigation />
      <Notice />
      {current ? <Room option={current} /> : <Intake />}
    </>
  );
}

function Heading({ detail }: { detail: string }) {
  const { home } = useHome();
  const { edit } = useLibrary();
  return (
    <div className="row studio-title">
      <div className="min-w-0">
        <h1 className="display line-clamp-2 wrap-anywhere">{home.name}</h1>
        <p className="caption">{detail}</p>
      </div>
      <button
        type="button"
        className="small-btn shrink-0"
        aria-label="Home Details"
        onClick={() => edit({ kind: "edit", home })}
      >
        <Icon name="settings" size={15} />
        <span className="hidden sm:inline">Home Details</span>
      </button>
    </div>
  );
}

/** The direction for the next photo: the wall that changed last in this room. */
function cameraFor(option: HomeOption, options: HomeOption[], room: number) {
  const latest = latestChange(option, options);
  if (room < 0) return viewOf(latest);
  if (latest?.room === room) return viewOf(latest);
  const change = option.changes.filter((item) => item.room === room).at(-1);
  return change ? viewOf(change) : { room, side: "north" as Side };
}

function describe(option: HomeOption, options: HomeOption[], closeUp?: RoomDto) {
  const letter = `Option ${optionLetter(option, options)}`;
  if (closeUp) return `${closeUp.name}, close up · ${letter}`;
  const { rooms } = option.layout;
  return `${plural(rooms.length, "room")} · ${letter} · ${optionName(option, options)}`;
}

/** What a waiting change shows in the home. */
function preview(draft: HomeOption | undefined, options: HomeOption[], hidden: boolean) {
  const index = draft && proposedChange(draft, options);
  const change = draft?.changes[index ?? -1];
  const previewed = change && !hidden ? draft : undefined;
  return {
    draft,
    index,
    change,
    previewed,
    placing: previewed && change?.reference ? change : undefined,
  };
}

function Room({ option }: { option: HomeOption }) {
  const { home, options, save, room, select, write, attach, draft: text } = useHome();
  const proposals = useProposals(home.id);
  const { drafts, busy, settle, add } = proposals;
  const [hidden, hide] = useState(false);
  const [saved, announce] = useState<string>();
  const [talking, talk] = useState(false);
  const [picking, pick] = useState(false);
  const scene = useRef<SceneView>(null);
  const field = useRef<HTMLInputElement>(null);
  const navigate = useNavigate();
  const { state } = useLocation();
  useEffect(() => {
    if (state?.compose) field.current?.focus();
  }, [state]);

  const { draft, index, change, previewed, placing } = preview(drafts[0], options, hidden);
  const shown = previewed ?? option;
  const focus = previewed && change ? change.room : room;
  const camera = cameraFor(option, options, room);
  const other = counterpart(option, options);

  function takePhoto() {
    navigate(path.photo(home.id, option.id, camera));
  }
  function compare() {
    if (!other) return;
    const pair = inOrder(option, other, options);
    navigate(path.compare(home.id, pair, differingView(pair[0], pair[1])));
  }
  async function accept() {
    if (!draft) return;
    const next = await settle(draft.id, "accept");
    if (!next) return;
    save(next);
    announce(next.id);
    if (change) select(change.room);
  }
  async function move() {
    if (!draft || !change?.reference) return;
    const photo = change.reference;
    if (!(await settle(draft.id, "reject"))) return;
    attach(photo);
    write(text || (draft.request ?? ""));
    requestAnimationFrame(() => field.current?.focus());
  }
  function fit() {
    select(-1);
    scene.current?.fit();
  }
  useHotkeys({
    f: fit,
    p: takePhoto,
    c: compare,
    "/": () => field.current?.focus(),
    "Ctrl+u": () => pick(true),
  });
  const composer = (
    <Composer
      option={option}
      field={field}
      picking={picking}
      pick={pick}
      converse={talking ? undefined : () => talk(true)}
      proposed={(next) => {
        hide(false);
        announce(undefined);
        talk(false);
        add(next);
        window.scrollTo(0, 0);
      }}
    />
  );
  const { rooms } = shown.layout;
  const notes = useMemo(
    () =>
      rooms.flatMap((item, room) =>
        uncertain(item) ? [{ room, label: "?", open: () => navigate(path.plan(home.id)) }] : []
      ),
    [rooms, home.id, navigate]
  );
  return (
    <>
      <Heading detail={describe(option, options, placing && rooms[focus])} />
      <div className={placing ? "studio placing" : "studio"}>
        {placing && draft && <Placement draft={draft} busy={busy} accept={accept} move={move} />}
        <section className="stage" aria-label="Your home">
          <Suspense fallback={<p role="status">Preparing your home…</p>}>
            <Scene
              view={scene}
              camera={previewed ? undefined : { ...camera, open: takePhoto }}
              changes={shown.changes}
              rooms={rooms}
              selected={focus}
              select={select}
              highlight={previewed ? index : undefined}
              notes={previewed ? undefined : notes}
            />
          </Suspense>
          {!previewed && <RoomChoice rooms={rooms} />}
        </section>
        {!placing && <MoodBoard option={shown} />}
        <Timeline />
        <div className="dock">
          <Decision
            proposals={proposals}
            hidden={hidden}
            hide={hide}
            placing={!!placing}
            accept={accept}
            saved={saved === option.id ? option : undefined}
            compare={compare}
            converse={() => talk(true)}
            close={() => announce(undefined)}
          />
          {!talking && composer}
        </div>
        <ViewTools scene={scene} fit={fit} takePhoto={takePhoto} />
      </div>
      <Disclaimer />
      {talking && <Conversation close={() => talk(false)}>{composer}</Conversation>}
    </>
  );
}

/** The change to decide on, or what the last decision made. */
function Decision({
  proposals: { drafts, error, busy, settle },
  hidden,
  hide,
  placing,
  accept,
  saved,
  compare,
  converse,
  close,
}: {
  proposals: ReturnType<typeof useProposals>;
  hidden: boolean;
  hide: (hidden: boolean) => void;
  placing: boolean;
  accept: () => void;
  saved?: HomeOption;
  compare: () => void;
  converse: () => void;
  close: () => void;
}) {
  const { reference } = useHome();
  const draft = drafts[0];
  return (
    <>
      {error && (
        <p className="card notice" role="alert">
          {error}
        </p>
      )}
      {draft && !placing && (
        <Proposal
          draft={draft}
          waiting={drafts.length - 1}
          busy={busy}
          hidden={hidden}
          hide={hide}
          accept={accept}
          reject={() => settle(draft.id, "reject")}
        />
      )}
      {saved && !draft && !reference && (
        <Saved option={saved} compare={compare} converse={converse} close={close} />
      )}
    </>
  );
}

function RoomChoice({ rooms }: { rooms: RoomDto[] }) {
  const { room, select } = useHome();
  return (
    <label className="pill room-choice">
      <span className="sr-only">Room</span>
      <select value={room} onChange={(event) => select(Number(event.target.value))}>
        <option value={-1}>Whole Home</option>
        {rooms.map((item, index) => (
          <option key={`${item.x}-${item.y}`} value={index}>
            {item.name}
          </option>
        ))}
      </select>
    </label>
  );
}

function ViewTools({
  scene,
  fit,
  takePhoto,
}: {
  scene: RefObject<SceneView | null>;
  fit: () => void;
  takePhoto: () => void;
}) {
  return (
    <div className="view-tools">
      <button
        type="button"
        className="round"
        aria-label="Turn Left"
        title="Turn Left"
        onClick={() => scene.current?.turn(-Math.PI / 4)}
      >
        <Icon name="turnLeft" />
      </button>
      <button
        type="button"
        className="round"
        aria-label="Turn Right"
        title="Turn Right"
        onClick={() => scene.current?.turn(Math.PI / 4)}
      >
        <Icon name="turnRight" />
      </button>
      <button
        type="button"
        className="round"
        aria-label="Fit Whole Home"
        title="Fit Whole Home"
        onClick={fit}
      >
        <Icon name="fit" />
      </button>
      <button type="button" className="primary accent" onClick={takePhoto}>
        <Icon name="camera" /> Take A Photo Here
      </button>
    </div>
  );
}

/** A home without rooms yet. */
function Intake() {
  const { home, plan, save, upload, remove, busy } = useHome();
  const vision = useRecipients()?.vision;
  const [step, setStep] = useState("");
  const [error, setError] = useState("");
  async function read(work: () => Promise<HomeOption>) {
    setError("");
    setStep("Reading your floor plan…");
    try {
      save(await work());
      window.scrollTo(0, 0);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Couldn’t read this plan.");
    } finally {
      setStep("");
    }
  }
  return (
    <>
      <Heading detail="Start with a floor plan" />
      <div className="intake">
        <section>
          {plan ? (
            <>
              <div className="plan-image">
                <Photo
                  project={home.id}
                  id={plan.id}
                  label="Floor plan"
                  className="contain-image"
                />
              </div>
              <p className="caption my-4">
                {vision
                  ? `${recipientName(vision)} receives this plan when you choose Read My Plan.`
                  : "This server has no AI connection for reading plans. Replace the plan with an SVG drawing to read it in your browser."}
              </p>
              <div className="flex flex-wrap gap-2">
                {vision && (
                  <button
                    type="button"
                    className="primary accent"
                    disabled={!!step || busy}
                    onClick={() => read(() => readPlan(home.id, plan.id))}
                  >
                    Read My Plan
                  </button>
                )}
                <button
                  type="button"
                  className="secondary"
                  disabled={!!step || busy}
                  onClick={() => remove(plan)}
                >
                  Remove Plan
                </button>
              </div>
            </>
          ) : (
            <Picker
              purpose="plan"
              busy={!!step || busy}
              upload={(file) =>
                isSvg(file)
                  ? read(async () => importLayout(home.id, await readSvg(file)))
                  : upload(file, "plan")
              }
            />
          )}
          {step && (
            <p role="status" className="mt-4">
              {step}
            </p>
          )}
          {error && (
            <p role="alert" className="notice mt-4">
              {error}
            </p>
          )}
        </section>
        <MoodBoard />
      </div>
    </>
  );
}
