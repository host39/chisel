import type { ChangeDto, OptionResponse, PhotoResponse } from "@chisel/contracts";
import type { Purpose } from "@web/api/routes/photos";
import { Photo } from "@web/components/Photo";
import { Icon, Panel } from "@web/components/Studio";
import { Picker } from "@web/routes/home/Upload";
import { useState } from "react";

function swatch({ color, accent, pattern }: ChangeDto) {
  if (!/^#[0-9a-f]{6}$/i.test(color)) return "#eee";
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

export type Board = {
  upload: (file: File, purpose: Purpose) => Promise<void>;
  remove: (file: PhotoResponse) => Promise<void>;
  busy: boolean;
  references: PhotoResponse[];
};

type Props = Board & {
  project: string;
  option?: OptionResponse;
  context: string;
  select: (room: number) => void;
};

export function MoodBoard({
  references,
  upload,
  remove,
  busy,
  project,
  option,
  context,
  select,
}: Props) {
  const [detail, show] = useState<PhotoResponse>();
  const [adding, add] = useState(false);
  const items = option?.changes ?? [];
  const empty = !items.length && !references.length && !context;
  return (
    <aside className="mood" aria-label="Mood board">
      <header className="row mb-3">
        <h2 className="home-title">Mood Board</h2>
        {!empty && (
          <button
            type="button"
            className="small-btn"
            aria-expanded={adding}
            onClick={() => add(!adding)}
          >
            <Icon name={adding ? "close" : "plus"} size={15} />
            {adding ? "Close" : "Add"}
          </button>
        )}
      </header>
      <div hidden={!empty && !adding}>
        <Picker
          purpose="reference"
          busy={busy}
          upload={async (file, purpose) => {
            await upload(file, purpose);
            add(false);
          }}
        />
      </div>
      <div className="swatches">
        {items.map((change, index) => {
          const room = option?.layout.rooms[change.room];
          const label =
            change.kind === "finish"
              ? change.side === "floor"
                ? "Floor finish"
                : "Wall finish"
              : change.kind;
          return (
            <button
              type="button"
              key={`${change.room}-${change.side}-${change.offset}-${change.kind}`}
              className="swatch"
              onClick={() => select(change.room)}
            >
              <span className="swatch-art" style={{ background: swatch(change) }}>
                <span className="badge">{index + 1}</span>
              </span>
              <strong className="capitalize">{change.pattern ?? label}</strong>
              <span className="caption">
                {room?.name} · {change.side}
              </span>
            </button>
          );
        })}
        {references.map((file, i) => (
          <div className="swatch" key={file.id}>
            <button type="button" className="w-full text-left" onClick={() => show(file)}>
              <span className="swatch-art">
                <Photo project={project} id={file.id} label={`Reference ${i + 1}`} />
              </span>
              <strong>Your Photo</strong>
              <span className="caption">Reference {i + 1}</span>
            </button>
            <button
              className="remove-photo"
              type="button"
              aria-label="Remove Photo"
              title="Remove Photo"
              disabled={busy}
              onClick={() => remove(file)}
            >
              <Icon name="close" size={15} />
            </button>
          </div>
        ))}
        {context && <p className="memo">{context}</p>}
      </div>
      {detail && (
        <Panel title="Your Photo" close={() => show(undefined)}>
          <div className="plan-image">
            <Photo project={project} id={detail.id} label="Reference photo" />
          </div>
          <button
            type="button"
            className="pill mt-4"
            disabled={busy}
            onClick={async () => {
              await remove(detail);
              show(undefined);
            }}
          >
            Remove Photo
          </button>
        </Panel>
      )}
    </aside>
  );
}
