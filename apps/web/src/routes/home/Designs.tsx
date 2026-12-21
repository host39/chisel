import type { AiCapabilities, OptionResponse, ProjectResponse } from "@chisel/contracts";
import { importLayout, listOptions, readPlan } from "@web/api/routes/design";
import { useRecipients } from "@web/components/Recipients";
import { Icon } from "@web/components/Studio";
import { Compare, type RoomCamera, useRoomCamera } from "@web/routes/home/Compare";
import { Conversation } from "@web/routes/home/Conversation";
import { type Board, MoodBoard } from "@web/routes/home/MoodBoard";
import { isEditing } from "@web/routes/home/Navigation";
import { letter, Options } from "@web/routes/home/Options";
import { Plan } from "@web/routes/home/Plan";
import { type PlanNotes, uncertain, usePlanNotes } from "@web/routes/home/PlanNotes";
import { needsPlanReview, PlanReview } from "@web/routes/home/PlanReview";
import { Proposals } from "@web/routes/home/Proposals";
import { readSvg } from "@web/routes/home/vector";
import { lazy, type ReactNode, Suspense, useEffect, useRef, useState } from "react";

const Scene = lazy(() => import("@web/routes/home/Scene"));

type Props = {
  home: ProjectResponse;
  edit: () => void;
  plan?: string;
  board: Board;
  children: ReactNode;
};

export function Designs({ home, edit, plan, board, children }: Props) {
  const project = home.id;
  const [options, setOptions] = useState<OptionResponse[]>([]);
  const [active, setActive] = useState(0);
  const [selected, select] = useState(-1);
  const camera = useRoomCamera();
  const [preview, setPreview] = useState<OptionResponse>();
  const [revision, refresh] = useState(0);
  const roles = useRecipients();
  const [load, status] = useState<"opening" | "ready" | "failed">("opening");

  useEffect(() => {
    if (load !== "opening") return;
    const controller = new AbortController();
    listOptions(project, controller.signal)
      .then((result) => {
        if (!controller.signal.aborted) {
          setOptions(result);
          if (result[0]?.source === "sample")
            select(result[0].layout.rooms.findIndex((room) => room.name === "Living"));
          status("ready");
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) status("failed");
      });
    return () => controller.abort();
  }, [project, load]);
  const current = options[active];
  function choose(index: number) {
    setPreview(undefined);
    setActive(index);
    if (options[index]?.source !== "sample" || current?.source !== "sample") select(-1);
  }
  function save(next: OptionResponse) {
    setOptions((previous) => [next, ...previous.filter((entry) => entry.id !== next.id)]);
    setPreview(undefined);
    setActive(0);
    select(next.changes.at(-1)?.room ?? -1);
  }
  const review = current && needsPlanReview(current);
  const shown = preview ?? current;
  const notes = usePlanNotes(current?.layout);
  const check = current && (
    <PlanReview
      notes={notes}
      key={current.id}
      project={project}
      plan={plan}
      option={current}
      roles={roles}
      save={save}
    />
  );
  const boardView = (
    <MoodBoard {...board} option={shown} project={project} context={home.context} select={select} />
  );
  return (
    <>
      <Heading
        home={home}
        current={current}
        position={options.length - active - 1}
        edit={edit}
        busy={board.busy}
      />
      {load === "opening" && <p role="status">Opening your designs…</p>}
      {load === "failed" && (
        <p role="alert">
          Couldn’t open saved options.{" "}
          <button className="link" type="button" onClick={() => status("opening")}>
            Try Again
          </button>
        </p>
      )}
      {current && (
        <>
          <SampleHint source={current.source} />
          <Proposals
            options={options}
            project={project}
            save={save}
            revision={revision}
            references={board.references}
            preview={preview}
            inspect={setPreview}
          />
          <div className="studio">
            <Review
              camera={camera}
              notes={review && !preview ? notes : undefined}
              key={shown.id}
              option={shown}
              selected={selected}
              select={select}
              preview={!!preview}
            />
            {review ? <aside className="plan-check">{check}</aside> : boardView}
            <Options options={options} active={active} choose={choose} />
            {!preview && (
              <RoomPreview
                camera={camera}
                project={project}
                options={options}
                active={active}
                selected={selected}
              />
            )}
            {roles?.chat && !review && (
              <Conversation
                project={project}
                option={current}
                roles={roles}
                room={selected}
                references={board.references}
                save={() => {
                  refresh((value) => value + 1);
                  window.scrollTo(0, 0);
                }}
              />
            )}
          </div>
          {review ? <div className="below-review">{boardView}</div> : check}
        </>
      )}
      {load === "ready" && (
        <div className={current ? "intake saved-plan" : "intake"}>
          <section>
            <h2 className="home-title mb-4">Your Floor Plan</h2>
            {children}
            <PlanInput project={project} roles={roles} plan={plan} save={save} />
          </section>
          {!current && boardView}
        </div>
      )}
    </>
  );
}

function PlanInput({
  project,
  roles,
  plan,
  save,
}: {
  project: string;
  roles?: AiCapabilities;
  plan?: string;
  save: (next: OptionResponse) => void;
}) {
  const file = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function create(source?: File) {
    if (!source && !plan) return;
    setError("");
    setBusy(true);
    try {
      const next = source
        ? await importLayout(project, await readSvg(source))
        : await readPlan(project, String(plan));
      save(next);
      window.scrollTo(0, 0);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Couldn’t read this plan.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      {plan && roles?.vision && (
        <section className="row setting flex-wrap">
          <p className="max-w-prose text-sm">
            Reading sends this floor plan to {roles.vision.provider} · {roles.vision.model}.
          </p>
          <button type="button" className="primary" disabled={busy} onClick={() => create()}>
            Read My Plan
          </button>
        </section>
      )}
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <input
          hidden
          ref={file}
          type="file"
          aria-label="Vector plan"
          accept=".svg,image/svg+xml"
          onChange={(event) => {
            const next = event.target.files?.[0];
            event.target.value = "";
            if (next) void create(next);
          }}
        />
        <button
          type="button"
          className="pill"
          disabled={busy}
          onClick={() => file.current?.click()}
        >
          Import SVG
        </button>
        <p className="text-sm">For rectangular rooms drawn with straight wall lines.</p>
      </div>
      {busy && <p role="status">Reading your floor plan…</p>}
      {error && (
        <p role="alert" className="text-accent-pressed">
          {error}
        </p>
      )}
    </>
  );
}

function Review({
  camera,
  notes,
  option,
  selected: requested,
  select,
  preview,
}: {
  option: OptionResponse;
  selected: number;
  select: (i: number) => void;
  preview: boolean;
  camera: RoomCamera;
  notes?: PlanNotes;
}) {
  const [view, setView] = useState<"Plan" | "3D">(notes ? "Plan" : "3D");
  const [reset, fit] = useState(0);
  const { rooms } = option.layout;
  const picked = rooms[requested];
  const selected = picked ? requested : -1;
  const strip = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const rail = strip.current;
    const button = rail?.children[selected + 1];
    if (!rail || !button) return;
    // Reveal the selected room without moving the page or the 3D view.
    const item = button.getBoundingClientRect();
    rail.scrollLeft +=
      item.left - rail.getBoundingClientRect().left + (item.width - rail.clientWidth) / 2;
  }, [selected]);
  function chooseRoom(index: number) {
    select(index);
    if (!notes) return;
    const note = notes.items.findIndex((item) => item.room === index);
    if (note >= 0) notes.focus(note);
  }
  useEffect(() => {
    const hotkey = (event: KeyboardEvent) => {
      if (
        event.key !== "f" ||
        isEditing(event) ||
        event.metaKey ||
        event.ctrlKey ||
        event.altKey ||
        document.querySelector("dialog[open]")
      )
        return;
      select(-1);
      fit((value) => value + 1);
    };
    document.addEventListener("keydown", hotkey);
    return () => document.removeEventListener("keydown", hotkey);
  }, [select]);
  return (
    <section className="model" aria-label="Check Your Plan">
      <div className="stage">
        {preview && <p className="preview-tag">Preview · Not placed yet</p>}
        {view === "Plan" ? (
          <Plan rooms={rooms} selected={selected} notes={notes} />
        ) : (
          <Suspense fallback={<p role="status">Preparing your home…</p>}>
            <Scene
              previewCamera={preview ? undefined : camera}
              key={reset}
              changes={option.changes}
              rooms={rooms}
              selected={selected}
              select={select}
            />
          </Suspense>
        )}
      </div>
      <div className="room-tools">
        <div className="toggle">
          {(["3D", "Plan"] as const).map((mode) => (
            <button
              type="button"
              key={mode}
              aria-pressed={mode === view}
              onClick={() => setView(mode)}
            >
              {mode}
            </button>
          ))}
        </div>
        <div className="rooms" ref={strip}>
          <button
            type="button"
            className="pill"
            aria-pressed={selected < 0}
            onClick={() => {
              select(-1);
              fit((value) => value + 1);
            }}
          >
            <Icon name="fit" size={16} /> Whole Home
          </button>
          {rooms.map((room, i) => (
            <button
              type="button"
              key={`${room.x}-${room.y}`}
              className="pill"
              aria-pressed={selected === i}
              onClick={() => chooseRoom(i)}
            >
              {room.name}
              {uncertain(room) ? " ?" : ""}
            </button>
          ))}
        </div>
      </div>
      {picked && (
        <p className="caption mt-2">
          {picked.name} · {(picked.width / 1000).toFixed(2)} × {(picked.depth / 1000).toFixed(2)} m
          · {picked.openings.length} openings
        </p>
      )}
    </section>
  );
}

function RoomPreview({
  camera,
  project,
  options,
  active,
  selected,
}: {
  project: string;
  options: OptionResponse[];
  active: number;
  selected: number;
  camera: RoomCamera;
}) {
  const roles = useRecipients();
  const current = options[active];
  const parent = options.findIndex((entry) => entry.id === current.parent);
  return (
    <div className="preview">
      <Compare
        camera={camera}
        key={`${current.id}:${selected}`}
        options={options}
        image={needsPlanReview(current) ? null : roles?.image}
        project={project}
        current={current}
        room={Math.max(0, selected)}
        previous={options[parent]}
      />
      {selected < 0 && <span className="caption">{current.layout.rooms[0]?.name}</span>}
      <p className="disclaimer">
        A visual approximation, not a guarantee of size, fit, color or code compliance.
      </p>
    </div>
  );
}

function Heading({
  home,
  current,
  position,
  edit,
  busy,
}: {
  home: ProjectResponse;
  current?: OptionResponse;
  position: number;
  edit: () => void;
  busy: boolean;
}) {
  const count = current?.layout.rooms.length;
  return (
    <div className="row studio-title">
      <div className="min-w-0">
        <h1 className="display line-clamp-2 wrap-anywhere" title={home.name}>
          {home.name}
        </h1>
        {current && (
          <p className="caption mt-1" role="status">
            {count} {count === 1 ? "room" : "rooms"} · Option {letter(position)} · {current.summary}
          </p>
        )}
      </div>
      <button type="button" className="small-btn shrink-0" disabled={busy} onClick={edit}>
        Home Details
      </button>
    </div>
  );
}

function SampleHint({ source }: { source: string }) {
  if (source !== "sample") return null;
  return (
    <p className="mb-4 text-sm">
      Sample home · Open Room Preview facing north in Living or Main balcony. Compare the two wall
      colours in Living with the slider. The photos illustrate a furnished design.
    </p>
  );
}
