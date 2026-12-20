import type { AiCapabilities, OptionResponse } from "@chisel/contracts";
import { renderRoom, roomPhoto } from "@web/api/routes/design";
import { useEffect, useState } from "react";

type Props = {
  image?: AiCapabilities["image"];
  options: OptionResponse[];
  project: string;
  current: OptionResponse;
  previous?: OptionResponse;
  room: number;
};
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
type View = Props & { side: string; mode: Mode };
type Pair = { before?: string; after: string };

function sequence(current: OptionResponse, options: OptionResponse[]) {
  const parents = new Map(options.map((entry) => [entry.id, entry.parent]));
  const steps: string[] = [];
  let id: string | null | undefined = current.id;
  while (id && steps.length < options.length) {
    steps.push(id);
    id = parents.get(id);
  }
  return id === null ? steps.reverse() : [];
}

type Camera = { project: string; room: number; side: string };
async function loadPhotos(
  camera: Camera,
  current: string,
  previous: string | undefined,
  request: string[] | undefined,
  signal: AbortSignal,
  progress: (text: string) => void
) {
  const view = (id: string, create: boolean) =>
    roomPhoto(camera.project, id, camera.room, camera.side, signal, create);
  if (!request) {
    const last = await view(current, false);
    const first = last && previous ? await view(previous, false) : undefined;
    return { first, last };
  }
  // Start at the most recent saved predecessor. Older views are immutable.
  let index = request.length - 1;
  let first: Blob | undefined;
  let last: Blob | undefined;
  while (index > 0) {
    last = await view(request[index - 1], false);
    if (last) break;
    index--;
  }
  for (; index < request.length; index++) {
    if (signal.aborted) break;
    progress(`Preparing photo ${index + 1} of ${request.length}…`);
    first = last;
    last = await view(request[index], true);
  }
  return { first, last };
}

function usePhotos({ project, current, previous, room, side }: View) {
  const parent = previous?.id;
  // Only an explicit click starts POSTs. Opening or changing a view can
  // retrieve saved photos without authorizing another provider call.
  const [request, setRequest] = useState<string[]>();
  const [photos, setPhotos] = useState<Pair>();
  const [showPhoto, setShowPhoto] = useState(false);
  const [progress, setProgress] = useState("Checking saved photos…");
  const [error, setError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    const urls: string[] = [];
    async function load() {
      const { first, last } = await loadPhotos(
        { project, room, side },
        current.id,
        parent,
        request,
        controller.signal,
        setProgress
      );
      if (!last || (parent && !first) || controller.signal.aborted) return;
      const after = URL.createObjectURL(last);
      urls.push(after);
      const before = first && URL.createObjectURL(first);
      if (before) urls.push(before);
      setPhotos({ before, after });
      setShowPhoto(!!request);
    }
    load()
      .catch((reason) => {
        if (!controller.signal.aborted) {
          setError(reason instanceof Error ? reason.message : "Couldn’t open a photo.");
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setProgress("");
      });
    return () => {
      controller.abort();
      for (const url of urls) URL.revokeObjectURL(url);
    };
  }, [project, current.id, parent, room, side, request]);
  function generate(steps: string[]) {
    setError("");
    setProgress("Preparing photos…");
    setRequest(steps);
  }
  return { photos, showPhoto, setShowPhoto, progress, error, generate };
}

function Frames(props: View) {
  const { project, current, previous, image, options, room, side } = props;
  const after = useFrame(project, current.id, room, side);
  const before = useFrame(project, previous?.id, room, side);
  const steps = sequence(current, options);
  const { photos, showPhoto, setShowPhoto, progress, error, generate } = usePhotos(props);
  const active = showPhoto ? photos : undefined;
  return (
    <div className="grid gap-3">
      <Picture {...props} after={active?.after ?? after} before={active?.before ?? before} />
      <p className="text-xs">
        {active
          ? "AI photo · Seams and small details may be inaccurate"
          : "Plain render · Fixed camera"}
        {" · "}Approximate shapes, finishes and colors. Check measurements, fit and code
        requirements separately.
      </p>
      {photos ? (
        <button
          type="button"
          className="pill justify-self-start"
          aria-pressed={showPhoto}
          onClick={() => setShowPhoto(!showPhoto)}
        >
          {showPhoto ? "Show Plain Render" : "Show Saved Photo"}
        </button>
      ) : image && steps.length > 0 ? (
        <>
          <p className="text-sm">
            {image.provider} · {image.model} receives this room’s renders, previous AI photos,
            change masks and relevant reference crops. Maximum model calls for this view and earlier
            options · {steps.length}. Saved photos are reused.
          </p>
          <button
            type="button"
            className="pill justify-self-start"
            disabled={!!progress || !after}
            onClick={() => generate(steps)}
          >
            Make AI Photo
          </button>
        </>
      ) : null}
      {progress && image && <p role="status">{progress}</p>}
      {error && <p role="alert">{error} Showing the plain render.</p>}
    </div>
  );
}

function Picture({
  after,
  before,
  previous,
  current,
  mode,
}: View & { after?: string; before?: string }) {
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
