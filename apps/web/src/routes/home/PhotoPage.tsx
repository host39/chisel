import type { HomeOption } from "@chisel/contracts";
import { PageTitle } from "@web/components/Layout/PageTitle";
import { recipientName, useRecipients } from "@web/components/Recipients";
import { Icon } from "@web/components/Studio";
import { MiniPlan } from "@web/routes/home/HomeCard";
import { useHome } from "@web/routes/home/home";
import { MakePhoto } from "@web/routes/home/MakePhoto";
import { Swatch } from "@web/routes/home/MoodBoard";
import { Disclaimer, Navigation } from "@web/routes/home/Navigation";
import {
  changeName,
  counterpart,
  inOrder,
  optionLetter,
  optionName,
  parentOf,
  wallName,
} from "@web/routes/home/options";
import { needsReview } from "@web/routes/home/planNotes";
import { hasPhoto, readCamera, sides, useViews, type View } from "@web/routes/home/views";
import path from "@web/routes/path";
import { useEffect, useState } from "react";
import { Link, Navigate, useNavigate, useParams } from "react-router-dom";

export function PhotoPage() {
  const { home, options } = useHome();
  const params = useParams();
  const option = options.find(({ id }) => id === params.option);
  const camera = readCamera(params.room, params.side);
  if (!option?.layout.rooms[camera.room] || needsReview(option))
    return <Navigate to={path.home(home.id)} replace />;
  return <Spot option={option} {...camera} />;
}

/** The first option in the line that already had this exact change. */
function origin(option: HomeOption, index: number, options: HomeOption[]) {
  const change = JSON.stringify(option.changes[index]);
  let first = option;
  let next = parentOf(option, options);
  while (next?.changes.some((item) => JSON.stringify(item) === change)) {
    first = next;
    next = parentOf(next, options);
  }
  return first;
}

function Spot({ option, room, side }: { option: HomeOption } & ReturnType<typeof readCamera>) {
  const { home, options, choose, select, write } = useHome();
  const recipients = useRecipients();
  const image = recipients?.image;
  const canEdit = !!recipients?.chat;
  const navigate = useNavigate();
  const [plain, showPlain] = useState(false);
  const camera = { room, side };
  const { kind, items, failed } = useViews([option], camera, plain);
  const view = items[0];
  const place = option.layout.rooms[room];
  const letter = optionLetter(option, options);
  // The home opens again with what this photo shows.
  useEffect(() => choose(option.id), [choose, option.id]);
  const marks = view?.marks ?? [];
  const names = marks.map(({ change }) => changeName(option.changes[change]));

  function ask(draft: string) {
    select(room);
    write(draft);
    navigate(path.home(home.id), { state: { compose: true } });
  }
  function change(index: number) {
    const item = option.changes[index];
    const thing = item.kind === "finish" ? wallName(item) : item.kind;
    ask(`Change the ${thing.toLowerCase()} to `);
  }
  return (
    <div className="photo-page">
      <PageTitle page={`${place.name}, Option ${letter}`} />
      <section className="picture" aria-label="Photo">
        {view && (
          <div className="frame">
            <img src={view.url} alt={`${place.name} facing ${side}, Option ${letter}`} />
            {canEdit &&
              marks.map((mark) => (
                <button
                  key={mark.change}
                  type="button"
                  className="map-pin"
                  style={{ left: `${mark.pin[0] / 10}%`, top: `${mark.pin[1] / 10}%` }}
                  aria-label={`Change ${changeName(option.changes[mark.change])}`}
                  title={changeName(option.changes[mark.change])}
                  onClick={() => change(mark.change)}
                >
                  {mark.change + 1}
                </button>
              ))}
          </div>
        )}
        {!view && !failed && <p role="status">Preparing the photo…</p>}
        {failed && <p role="alert">Couldn’t show this spot. Go back and try again.</p>}
        <Link className="secondary back-home" to={path.home(home.id)} aria-label="Back To The Home">
          <Icon name="back" /> <span className="hidden sm:inline">Back To The Home</span>
        </Link>
        <div className="plate">
          <p className="eyebrow">
            <span className="hidden sm:inline">{home.name} · </span>Option {letter} ·{" "}
            {optionName(option, options)}
          </p>
          <h1 className="display">
            {place.name}, Facing <span className="capitalize">{side}</span>
          </h1>
          <p className="plate-list">
            {names.length
              ? `${names.slice(0, 4).join(", ")}${names.length > 4 ? " and more" : ""}.`
              : "Nothing has changed in this view yet."}
          </p>
          <PhotoActions
            option={option}
            camera={camera}
            view={view}
            downloadName={`${home.name} ${place.name} Option ${letter}.png`}
            newLook={() => ask("")}
          />
          <MakePhoto shown={[option]} camera={camera} />
        </div>
      </section>
      <aside className="photo-facts" aria-label="In this photo">
        <Navigation />
        <h2 className="home-title">In This Photo</h2>
        <PhotoChanges option={option} marks={marks} edit={canEdit ? change : undefined} />
        {view && !marks.length && <p className="setting">Only the room itself.</p>}
        <h3 className="eyebrow text-muted mt-6 mb-2">Where It Was Taken</h3>
        <div className="h-44">
          <MiniPlan rooms={option.layout.rooms} changes={option.changes} camera={camera} />
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          <label className="pill">
            <span className="sr-only">Room</span>
            <select
              value={room}
              onChange={(event) =>
                navigate(
                  path.photo(home.id, option.id, { room: Number(event.target.value), side }),
                  { replace: true }
                )
              }
            >
              {option.layout.rooms.map((item, index) => (
                <option key={`${item.x}-${item.y}`} value={index}>
                  {item.name}
                </option>
              ))}
            </select>
          </label>
          <fieldset className="toggle">
            <legend className="sr-only">Facing</legend>
            {sides.map((next) => (
              <button
                key={next}
                type="button"
                aria-pressed={side === next}
                aria-label={`Facing ${next}`}
                title={`Facing ${next}`}
                onClick={() =>
                  navigate(path.photo(home.id, option.id, { room, side: next }), { replace: true })
                }
              >
                {next.charAt(0).toUpperCase()}
              </button>
            ))}
          </fieldset>
        </div>
        <p className="caption mt-4">
          {kind === "photo"
            ? `AI photo${image ? ` from ${recipientName(image)}` : ""}. Seams and small details can be wrong.`
            : "Plain picture from the 3D home, always from the same spot."}{" "}
          {hasPhoto(option, camera) && (
            <button type="button" className="link" onClick={() => showPlain(!plain)}>
              {plain ? "Show AI Photo" : "Show Plain Picture"}
            </button>
          )}
        </p>
        <Disclaimer />
      </aside>
    </div>
  );
}

function PhotoActions({
  option,
  camera,
  view,
  downloadName,
  newLook,
}: {
  option: HomeOption;
  camera: ReturnType<typeof readCamera>;
  view?: View;
  downloadName: string;
  newLook: () => void;
}) {
  const { home, options } = useHome();
  const other = counterpart(option, options);
  const chat = useRecipients()?.chat;
  return (
    <div className="flex flex-wrap items-center gap-2">
      {other && (
        <Link
          className="small-btn accent"
          to={path.compare(home.id, inOrder(option, other, options), camera)}
        >
          <Icon name="compare" size={14} /> Compare With {optionLetter(other, options)}
        </Link>
      )}
      {chat && (
        <button type="button" className="small-btn" onClick={newLook}>
          <Icon name="spark" size={14} /> New Look
        </button>
      )}
      {view && (
        <a
          className="small-btn"
          href={view.url}
          download={downloadName}
          aria-label="Download"
          title="Download"
        >
          <Icon name="download" size={15} />
        </a>
      )}
    </div>
  );
}

function PhotoChanges({
  option,
  marks,
  edit,
}: {
  option: HomeOption;
  marks: View["marks"];
  edit?: (index: number) => void;
}) {
  const { options } = useHome();
  const Fact = edit ? "button" : "div";
  return (
    <>
      {edit && marks.length > 0 && (
        <p className="caption mb-3">Tap a number to change that thing.</p>
      )}
      {marks.map((mark) => {
        const item = option.changes[mark.change];
        const from = origin(option, mark.change, options);
        return (
          <Fact
            key={mark.change}
            className="fact"
            {...(edit ? { type: "button" as const, onClick: () => edit(mark.change) } : {})}
          >
            <span className="badge">{mark.change + 1}</span>
            <span className="thumbnail">
              <Swatch change={item} />
            </span>
            <span className="min-w-0">
              <strong className="block">{changeName(item)}</strong>
              <span className="caption">
                {wallName(item)}
                {from.id !== option.id && ` · Kept from Option ${optionLetter(from, options)}`}
              </span>
            </span>
          </Fact>
        );
      })}
    </>
  );
}
