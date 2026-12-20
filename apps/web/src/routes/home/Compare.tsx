import type { OptionResponse } from "@chisel/contracts";
import { renderRoom } from "@web/api/routes/design";
import { useEffect, useState } from "react";

type Props = { project: string; current: OptionResponse; previous?: OptionResponse; room: number };
type Mode = "Current" | "Slider" | "Side by Side";

export function Compare(props: Props) {
  const [open, setOpen] = useState(false);
  const [side, setSide] = useState("north");
  const [mode, setMode] = useState<Mode>("Current");
  const { current, previous, room } = props;
  if (!current.layout.rooms[room]) return null;
  return (
    <section className="grid gap-4">
      <div className="flex flex-wrap gap-3">
        <button className="pill" type="button" aria-expanded={open} onClick={() => setOpen(!open)}>
          {open ? "Close Preview" : "Room Preview"}
        </button>
        {open && (
          <label>
            Facing{" "}
            <select
              aria-label="Facing"
              className="pill"
              value={side}
              onChange={(event) => setSide(event.target.value)}
            >
              {["north", "east", "south", "west"].map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
      {open && (
        <>
          {previous && (
            <div className="flex flex-wrap gap-2">
              {(["Current", "Slider", "Side by Side"] as const).map((m) => (
                <button
                  type="button"
                  key={m}
                  className="pill aria-pressed:bg-ink aria-pressed:text-paper"
                  aria-pressed={mode === m}
                  onClick={() => setMode(m)}
                >
                  {m}
                </button>
              ))}
            </div>
          )}
          <Frames
            {...props}
            key={current.id + room + side}
            side={side}
            mode={previous ? mode : "Current"}
          />
          <p className="text-xs">Fixed camera · Approximate shapes and finishes</p>
        </>
      )}
    </section>
  );
}

function useFrame(project: string, option: string | undefined, room: number, side: string) {
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    if (!option) return;
    const controller = new AbortController();
    let owned: string | undefined;
    renderRoom(project, option, room, side, controller.signal)
      .then((blob) => {
        if (controller.signal.aborted) return;
        owned = URL.createObjectURL(blob);
        setUrl(owned);
      })
      .catch(() => {
        if (!controller.signal.aborted) setUrl("");
      });
    return () => {
      controller.abort();
      if (owned) URL.revokeObjectURL(owned);
    };
  }, [project, option, room, side]);
  return url;
}
function Frames({
  project,
  current,
  previous,
  room,
  side,
  mode,
}: Props & { side: string; mode: Mode }) {
  const after = useFrame(project, current.id, room, side);
  const before = useFrame(project, previous?.id, room, side);
  const [position, setPosition] = useState(50);
  if (after === "" || (mode !== "Current" && before === ""))
    return <p role="alert">Couldn’t render the room. Close the preview and try again.</p>;
  if (!after || (mode !== "Current" && !before)) return <p role="status">Rendering room…</p>;
  if (mode === "Current") return <img src={after} alt="Current room preview" className="w-full" />;
  if (mode === "Side by Side")
    return (
      <div className="grid gap-3 sm:grid-cols-2">
        <figure>
          <img src={before} alt="Previous room" />
          <figcaption>{previous?.summary}</figcaption>
        </figure>
        <figure>
          <img src={after} alt="Current room" />
          <figcaption>{current.summary}</figcaption>
        </figure>
      </div>
    );
  return (
    <div>
      <div className="relative">
        <img src={before} alt="Previous room" className="w-full" />
        <img
          src={after}
          alt="Current room"
          className="absolute inset-0 w-full"
          style={{ clipPath: `inset(0 0 0 ${position}%)` }}
        />
        <div
          className="absolute inset-y-0 w-0.5 bg-white shadow"
          style={{ left: `${position}%` }}
        />
      </div>
      <input
        aria-label="Compare previous and current"
        type="range"
        min="0"
        max="100"
        className="h-10 w-full accent-accent"
        value={position}
        onChange={(event) => setPosition(Number(event.target.value))}
      />
      <div className="flex justify-between text-sm">
        <span>Previous</span>
        <span>Current</span>
      </div>
    </div>
  );
}
