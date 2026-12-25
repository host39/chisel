import type { ChangeDto, HomeOption, PhotoResponse } from "@chisel/contracts";
import { Photo } from "@web/components/Photo";
import { useRecipients } from "@web/components/Recipients";
import { Icon, Panel } from "@web/components/Studio";
import { useHome } from "@web/routes/home/home";
import { changeName, wallName } from "@web/routes/home/options";
import { Picker } from "@web/routes/home/Upload";
import { useState } from "react";

export function swatch({ kind, color, accent, pattern }: ChangeDto) {
  if (!/^#[0-9a-f]{6}$/i.test(color)) return "#eee";
  if (kind === "art")
    return `radial-gradient(circle at 64% 32%,#ce643a 9%,transparent 10%),linear-gradient(172deg,transparent 56%,${color} 57%),#f4dcba`;
  if (!accent || !/^#[0-9a-f]{6}$/i.test(accent)) return color;
  switch (pattern) {
    case "checker":
      return `conic-gradient(${color} 25%,${accent} 0 50%,${color} 0 75%,${accent} 0) 0 0/40px 40px`;
    case "stripes":
      return `repeating-linear-gradient(90deg,${color} 0 10px,${accent} 10px 20px)`;
    case "tile":
      return `linear-gradient(${accent} 1px, transparent 1px) 0 0/24px 24px, linear-gradient(90deg,${accent} 1px, ${color} 1px) 0 0/24px 24px`;
    case "trellis":
      return `repeating-linear-gradient(45deg, ${accent} 0 2px, transparent 2px 22px), repeating-linear-gradient(-45deg, ${accent} 0 2px, ${color} 2px 22px)`;
    default:
      return color;
  }
}

/** Everything chosen for this option, the photos to pick from and the notes about the home. */
export function MoodBoard({ option }: { option?: HomeOption }) {
  const { home, references, upload, busy, select, current } = useHome();
  const [detail, show] = useState<PhotoResponse>();
  const [adding, add] = useState(false);
  const items = option?.changes ?? [];
  const placed = new Set(items.map((change) => change.reference));
  const photos = references.filter((file) => !placed.has(file.id));
  const empty = !items.length && !photos.length && !home.context;
  return (
    <aside className="mood" aria-label="Mood board">
      <header className="row mb-4">
        <h2 className="home-title">Mood Board</h2>
        <button
          type="button"
          className="small-btn"
          aria-expanded={adding}
          onClick={() => add(!adding)}
        >
          <Icon name={adding ? "close" : "plus"} size={15} />
          {adding ? "Close" : "Add"}
        </button>
      </header>
      {(empty || adding) && (
        <div className="mb-4">
          <Picker
            purpose="reference"
            busy={busy}
            upload={async (file) => {
              if (await upload(file, "reference")) add(false);
            }}
          />
        </div>
      )}
      <div className="swatches">
        {items.map((change, index) => (
          <button
            type="button"
            key={`${change.room}-${change.side}-${change.offset}-${change.kind}`}
            className="swatch"
            onClick={() => select(change.room)}
          >
            <Swatch change={change} badge={index + 1} />
            <strong>{changeName(change)}</strong>
            <span className="caption">
              {option?.layout.rooms[change.room]?.name} · {wallName(change)}
            </span>
          </button>
        ))}
        {home.context && (
          <p className="memo">
            {home.context}
            <span>Your notes</span>
          </p>
        )}
        {photos.map((file) => (
          <button type="button" className="swatch" key={file.id} onClick={() => show(file)}>
            <span className="swatch-art">
              <Photo project={home.id} id={file.id} label="" />
            </span>
            <strong>Your Photo</strong>
            <span className="caption">Not placed yet</span>
          </button>
        ))}
      </div>
      {detail && <PhotoDetail photo={detail} usable={!!current} close={() => show(undefined)} />}
    </aside>
  );
}

/** The color or pattern of a change, or the part of the photo it came from. */
export function Swatch({ change, badge }: { change: ChangeDto; badge?: number }) {
  const { home, references } = useHome();
  const photo = references.find((file) => file.id === change.reference);
  return (
    <span className="swatch-art" style={{ background: swatch(change) }}>
      {photo && <Photo project={home.id} id={photo.id} label="" />}
      {badge && <span className="badge">{badge}</span>}
    </span>
  );
}

function PhotoDetail({
  photo,
  usable,
  close,
}: {
  photo: PhotoResponse;
  usable: boolean;
  close: () => void;
}) {
  const { home, attach, remove, busy } = useHome();
  const recipients = useRecipients();
  return (
    <Panel title="Your Photo" close={close}>
      <div className="plan-image">
        <Photo project={home.id} id={photo.id} label="Your photo" className="contain-image" />
      </div>
      <div className="mt-4 flex flex-wrap gap-2">
        {usable && recipients?.chat && recipients.vision && (
          <button
            type="button"
            className="primary accent"
            onClick={() => {
              attach(photo.id);
              close();
            }}
          >
            Put This In The Home
          </button>
        )}
        <button
          type="button"
          className="secondary"
          disabled={busy}
          onClick={async () => {
            if (await remove(photo)) close();
          }}
        >
          Remove Photo
        </button>
      </div>
    </Panel>
  );
}
