import type { HomeOption } from "@chisel/contracts";
import { PageTitle } from "@web/components/Layout/PageTitle";
import { Icon } from "@web/components/Studio";
import { useHome } from "@web/routes/home/home";
import { MakePhoto } from "@web/routes/home/MakePhoto";
import { Disclaimer, Navigation } from "@web/routes/home/Navigation";
import {
  comparable,
  difference,
  differingView,
  optionLetter,
  optionName,
  viewOf,
} from "@web/routes/home/options";
import { needsReview } from "@web/routes/home/planNotes";
import { readCamera, useViews, type View } from "@web/routes/home/views";
import path from "@web/routes/path";
import { type ReactNode, useState } from "react";
import { Navigate, useNavigate, useParams } from "react-router-dom";

export function ComparePage() {
  const { home, options } = useHome();
  const params = useParams();
  const before = options.find(({ id }) => id === params.before);
  const after = options.find(({ id }) => id === params.after);
  const camera = readCamera(params.room, params.side);
  if (
    !before ||
    !after?.layout.rooms[camera.room] ||
    needsReview(after) ||
    !comparable(after, options).includes(before)
  )
    return <Navigate to={path.home(home.id)} replace />;
  return <Pair before={before} after={after} {...camera} />;
}

type PairProps = { before: HomeOption; after: HomeOption } & ReturnType<typeof readCamera>;

function Pair({ before, after, room, side }: PairProps) {
  const { home, options } = useHome();
  const navigate = useNavigate();
  const [outlined, setOutlined] = useState(true);
  const [slider, setSlider] = useState(() => window.matchMedia("(max-width: 760px)").matches);
  const [position, setPosition] = useState(50);
  const [plain, showPlain] = useState(false);
  const camera = { room, side };
  const { kind, items, failed } = useViews([before, after], camera, plain);
  const [first, second] = items;
  const name = after.layout.rooms[room].name;
  // Each side outlines what the other one lacks. When only one side has it, both show that spot.
  const own = first ? changed(first, difference(before, after)) : [];
  const theirs = second ? changed(second, difference(after, before)) : [];
  const outlines = [own.length ? own : theirs, theirs.length ? theirs : own];
  const spots = [
    ...difference(after, before).map((index) => after.changes[index]),
    ...difference(before, after).map((index) => before.changes[index]),
  ];
  const elsewhere = spots.find((change) => change.room !== room || viewOf(change).side !== side);

  function swap(next: HomeOption, second: boolean) {
    // Choosing the option from the other side trades places with it.
    const traded = next === before || next === after;
    const pair = traded ? [after, before] : second ? [before, next] : [next, after];
    navigate(path.compare(home.id, pair, differingView(pair[0], pair[1])), { replace: true });
  }
  const picture = (view: View | undefined, option: HomeOption, index: number) => (
    <>
      {view ? (
        <img
          src={view.url}
          alt={`Option ${optionLetter(option, options)}, ${optionName(option, options)}`}
        />
      ) : (
        <span className="waiting" role="status">
          {failed ? "Couldn’t show this spot." : "Preparing…"}
        </span>
      )}
      {outlined && <Outline shapes={outlines[index]} />}
      <span className="letter">{optionLetter(option, options)}</span>
    </>
  );
  return (
    <>
      <PageTitle page="Compare Options" />
      <Navigation back={home.name} to={path.home(home.id)} />
      <div className="compare-heading">
        <div>
          <p className="eyebrow text-muted mb-2">{name} · Same Spot, Same Light</p>
          <h1 className="display">Which One Feels Like Home?</h1>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <label className="switch">
            <input
              type="checkbox"
              role="switch"
              aria-checked={outlined}
              checked={outlined}
              onChange={() => setOutlined(!outlined)}
            />
            Outline What Changed
          </label>
          <div className="toggle layout-choice">
            <button type="button" aria-pressed={!slider} onClick={() => setSlider(false)}>
              Side By Side
            </button>
            <button type="button" aria-pressed={slider} onClick={() => setSlider(true)}>
              Slider
            </button>
          </div>
          <button type="button" className="secondary" onClick={() => navigate(path.home(home.id))}>
            Done
          </button>
        </div>
      </div>
      {slider ? (
        <div className="slide">
          <div className="frame">{picture(first, before, 0)}</div>
          <div className="frame over" style={{ clipPath: `inset(0 0 0 ${position}%)` }}>
            {picture(second, after, 1)}
          </div>
          <span className="handle" style={{ left: `${position}%` }}>
            <Icon name="compare" />
          </span>
          <input
            type="range"
            min="0"
            max="100"
            aria-label={`Slide between Option ${optionLetter(before, options)} and Option ${optionLetter(after, options)}`}
            value={position}
            onChange={(event) => setPosition(Number(event.target.value))}
          />
        </div>
      ) : (
        <div className="pair">
          <div className="frame">{picture(first, before, 0)}</div>
          <div className="frame">{picture(second, after, 1)}</div>
        </div>
      )}
      <div className="pair captions">
        <Caption option={before} choose={(next) => swap(next, false)} />
        <Caption option={after} choose={(next) => swap(next, true)} />
      </div>
      <div className="mt-6 grid gap-3">
        <MakePhoto shown={[before, after]} camera={camera} />
        {elsewhere && !own.length && !theirs.length && (
          <p>
            Nothing differs in this view.{" "}
            <button
              type="button"
              className="link"
              onClick={() =>
                navigate(path.compare(home.id, [before, after], differingView(before, after)), {
                  replace: true,
                })
              }
            >
              Show What Changed
            </button>
          </p>
        )}
        <p className="caption">
          {kind === "photo" ? "AI photos. Seams and small details can be wrong. " : ""}
          The option you don’t keep stays with your other options.{" "}
          {(kind === "photo" || plain) && (
            <button type="button" className="link" onClick={() => showPlain(!plain)}>
              {plain ? "Show AI Photos" : "Show Plain Pictures"}
            </button>
          )}
        </p>
      </div>
      <Disclaimer />
    </>
  );
}

function changed(view: View, indexes: number[]) {
  return view.marks.filter((mark) => indexes.includes(mark.change)).map((mark) => mark.outline);
}

function Outline({ shapes }: { shapes: [number, number][][] }): ReactNode {
  return (
    <svg className="outline" viewBox="0 0 1000 1000" preserveAspectRatio="none" aria-hidden="true">
      {shapes.map((points) => (
        <polygon
          key={points.join()}
          points={points.map((point) => point.join()).join(" ")}
          vectorEffect="non-scaling-stroke"
        />
      ))}
    </svg>
  );
}

function Caption({ option, choose }: { option: HomeOption; choose: (option: HomeOption) => void }) {
  const { options, current, keep } = useHome();
  const [state, setState] = useState<"idle" | "saving" | "failed">("idle");
  const others = comparable(option, options);
  const letter = optionLetter(option, options);
  const kept =
    option.kept ||
    (option.id === current?.id &&
      !options.some((item) => item.kept) &&
      option.id === options[0].id);
  return (
    <div className="caption-row">
      <div className="min-w-0">
        <h2 className="home-title">{optionName(option, options)}</h2>
        <label className="caption">
          <span className="sr-only">Option on this side</span>
          <select
            value={option.id}
            onChange={(event) => {
              const next = others.find(({ id }) => id === event.target.value);
              if (next) choose(next);
            }}
          >
            {[option, ...others]
              .sort((a, b) => options.indexOf(b) - options.indexOf(a))
              .map((item) => (
                <option key={item.id} value={item.id}>
                  Option {optionLetter(item, options)} · {optionName(item, options)}
                </option>
              ))}
          </select>
        </label>
        {state === "failed" && <p role="alert">Couldn’t keep this option. Try again.</p>}
      </div>
      <button
        type="button"
        className={kept ? "primary accent" : "secondary"}
        aria-pressed={kept}
        disabled={state === "saving"}
        onClick={async () => {
          if (kept) return;
          setState("saving");
          try {
            await keep(option);
            setState("idle");
          } catch {
            setState("failed");
          }
        }}
      >
        <Icon name="star" size={16} /> {kept ? "Kept" : `Keep ${letter}`}
      </button>
    </div>
  );
}
