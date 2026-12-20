import type { AiCapabilities, OptionResponse, PhotoResponse, RoomDto } from "@chisel/contracts";
import { fetchCapabilities } from "@web/api/routes/ai";
import { importLayout, listOptions, readPlan } from "@web/api/routes/design";
import { Compare } from "@web/routes/home/Compare";
import { Conversation } from "@web/routes/home/Conversation";
import { Proposals } from "@web/routes/home/Proposals";
import { readSvg } from "@web/routes/home/vector";
import { lazy, Suspense, useEffect, useRef, useState } from "react";

const Scene = lazy(() => import("@web/routes/home/Scene"));

export function Designs({
  project,
  plan,
  references,
}: {
  project: string;
  plan?: string;
  references: PhotoResponse[];
}) {
  const [options, setOptions] = useState<OptionResponse[]>([]);
  const [active, setActive] = useState(0);
  const [revision, refresh] = useState(0);
  const [roles, setRoles] = useState<AiCapabilities>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const file = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const controller = new AbortController();
    listOptions(project, controller.signal)
      .then((result) => {
        if (!controller.signal.aborted) setOptions(result);
      })
      .catch(() => {
        if (!controller.signal.aborted) setError("Couldn’t open saved options.");
      });
    fetchCapabilities(controller.signal)
      .then((data) => {
        if (!controller.signal.aborted) setRoles(data);
      })
      .catch(() => {});
    return () => controller.abort();
  }, [project]);
  async function create(source?: File) {
    if (!source && !plan) return;
    setError("");
    setBusy(true);
    try {
      const next = source
        ? await importLayout(project, await readSvg(source))
        : await readPlan(project, String(plan));
      setOptions((previous) => [next, ...previous]);
      setActive(0);
      select(-1);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Couldn’t read this plan.");
    } finally {
      setBusy(false);
    }
  }
  const current = options[active];
  const [selected, select] = useState(-1);
  function save(next: OptionResponse) {
    setOptions((previous) => [next, ...previous]);
    setActive(0);
  }
  return (
    <div className="mb-6 grid gap-5">
      {current && (
        <>
          <Review selected={selected} select={select} option={current} />
          <p className="text-sm" role="status">
            {current.summary}
          </p>
          <Compare
            options={options}
            image={roles?.image}
            project={project}
            current={current}
            room={selected}
            previous={options.find((entry) => entry.id === current.parent)}
          />
          <Proposals
            options={options}
            project={project}
            save={save}
            revision={revision}
            references={references}
          />
          {roles?.chat && (
            <Conversation
              key={current.id + selected}
              option={current}
              roles={roles}
              project={project}
              room={selected}
              references={references}
              save={() => refresh((value) => value + 1)}
            />
          )}
        </>
      )}
      {options.length > 1 && (
        <label>
          Saved options{" "}
          <select
            className="pill max-w-full"
            value={active}
            onChange={(event) => setActive(Number(event.target.value))}
          >
            {options.map((entry, i) => (
              <option key={entry.id} value={i}>
                Option {options.length - i} · {entry.summary}
              </option>
            ))}
          </select>
        </label>
      )}
      {plan && roles?.vision && (
        <section className="flex flex-wrap items-center justify-between gap-3 border-rule border-y py-4">
          <p className="max-w-prose text-sm">
            Reading sends this floor plan to {roles.vision.provider} · {roles.vision.model}.
          </p>
          <button type="button" className="primary" disabled={busy} onClick={() => create()}>
            Read My Plan
          </button>
        </section>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <input
          hidden
          ref={file}
          type="file"
          aria-label="Vector plan"
          accept=".svg,image/svg+xml"
          onChange={(event) => {
            const f = event.target.files?.[0];
            event.target.value = "";
            if (f) void create(f);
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
    </div>
  );
}

function Review({
  option,
  selected,
  select,
}: {
  option: OptionResponse;
  selected: number;
  select: (i: number) => void;
}) {
  const [view, setView] = useState<"Plan" | "3D">("3D");
  const { rooms, questions, estimated } = option.layout;
  const picked = rooms[selected];
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="home-title">Check Your Plan</h2>
        <div className="flex gap-2">
          {(["Plan", "3D"] as const).map((mode) => (
            <button
              type="button"
              key={mode}
              className="pill aria-pressed:bg-ink aria-pressed:text-paper"
              aria-pressed={mode === view}
              onClick={() => setView(mode)}
            >
              {mode}
            </button>
          ))}
        </div>
      </div>
      {view === "Plan" ? (
        <Plan rooms={rooms} selected={selected} />
      ) : (
        <Suspense fallback={<p role="status">Preparing your home…</p>}>
          <Scene changes={option.changes} rooms={rooms} selected={selected} select={select} />
        </Suspense>
      )}
      <div className="flex flex-wrap gap-2">
        <button
          className="pill aria-pressed:bg-ink aria-pressed:text-paper"
          aria-pressed={selected < 0}
          type="button"
          onClick={() => select(-1)}
        >
          Whole Home
        </button>
        {rooms.map((room, i) => (
          <button
            type="button"
            className="pill max-w-full wrap-anywhere aria-pressed:bg-ink aria-pressed:text-paper"
            key={`${room.x}-${room.y}`}
            aria-pressed={selected === i}
            onClick={() => select(i)}
          >
            {room.name}
            {room.confidence < 65 ? " ?" : ""}
          </button>
        ))}
      </div>
      {picked && (
        <p className="text-sm">
          {picked.name} · {(picked.width / 1000).toFixed(2)} × {(picked.depth / 1000).toFixed(2)} m
          · {picked.openings.length} openings
        </p>
      )}
      {(questions.length > 0 || estimated || rooms.some((room) => room.confidence < 65)) && (
        <aside className="bg-[#f5e6b9] p-5 text-sm">
          <h3 className="mb-2 font-semibold">Please check these details</h3>
          {estimated && <p>The scale is estimated.</p>}
          {rooms
            .filter((room) => room.confidence < 65)
            .map((room) => (
              <p key={`${room.x}-${room.y}`}>{room.name} needs confirmation.</p>
            ))}
          {questions.map((q) => (
            <p key={q}>{q}</p>
          ))}
        </aside>
      )}
      <p className="text-xs">
        Visual approximation · Check measurements before ordering or building.
      </p>
    </>
  );
}

function Plan({ rooms, selected }: { rooms: RoomDto[]; selected: number }) {
  const width = Math.max(...rooms.map((room) => room.x + room.width));
  const depth = Math.max(...rooms.map((room) => room.y + room.depth));
  return (
    <svg className="h-[50svh] w-full bg-white" viewBox={`-200 -200 ${width + 400} ${depth + 400}`}>
      <title>Floor plan with rooms and openings</title>
      {rooms.map((room, i) => (
        <g key={`${room.x}-${room.y}`} transform={`translate(${room.x} ${room.y})`}>
          <rect
            width={room.width}
            height={room.depth}
            fill={room.confidence < 65 ? "#f5e6b9" : selected === i ? "#eed2b9" : "#fdfbf7"}
            stroke="#22201d"
            strokeWidth="75"
          />
          <text
            x={room.width / 2}
            y={room.depth / 2}
            fontSize={Math.min(260, (room.width / (room.name.length + 1)) * 1.5)}
            textAnchor="middle"
          >
            {room.name}
          </text>
          {room.openings.map((mark) => (
            <PlanOpening key={mark.side + mark.offset} mark={mark} room={room} />
          ))}
        </g>
      ))}
    </svg>
  );
}

function PlanOpening({ room, mark }: { room: RoomDto; mark: RoomDto["openings"][number] }) {
  const horizontal = mark.side === "north" || mark.side === "south";
  const x = horizontal ? mark.offset : mark.side === "east" ? room.width : 0;
  const y = horizontal ? (mark.side === "south" ? room.depth : 0) : mark.offset;
  return (
    <line
      key={mark.side + mark.offset}
      x1={x}
      y1={y}
      x2={x + (horizontal ? mark.width : 0)}
      y2={y + (horizontal ? 0 : mark.width)}
      stroke={mark.kind === "window" ? "#83b5c6" : "#fff"}
      strokeWidth="90"
    />
  );
}
