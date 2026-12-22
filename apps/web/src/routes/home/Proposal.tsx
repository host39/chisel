import type { ChangeDto, HomeOption } from "@chisel/contracts";
import { Photo } from "@web/components/Photo";
import { Icon } from "@web/components/Studio";
import { useHome } from "@web/routes/home/home";
import { swatch } from "@web/routes/home/MoodBoard";
import {
  authorName,
  changeName,
  compareLabel,
  counterpart,
  difference,
  letter,
  optionLetter,
  parentOf,
  wallName,
} from "@web/routes/home/options";

export function proposedChange(draft: HomeOption, options: HomeOption[]) {
  const [index] = difference(draft, parentOf(draft, options));
  return index ?? draft.changes.length - 1;
}

export function centimeters(value: number) {
  return `${Math.round(value / 10)} cm`;
}

export function placeOf(change: ChangeDto, rooms: { name: string }[]) {
  return `${rooms[change.room]?.name}, ${wallName(change).toLowerCase()}`;
}

type ProposalProps = {
  draft: HomeOption;
  waiting: number;
  busy: boolean;
  hidden: boolean;
  hide: (hidden: boolean) => void;
  accept: () => void;
  reject: () => void;
};

/** One change to approve. Nothing is saved to the home before that. */
export function Proposal({ draft, waiting, busy, hidden, hide, accept, reject }: ProposalProps) {
  const { options } = useHome();
  const change = draft.changes[proposedChange(draft, options)];
  const parent = parentOf(draft, options);
  if (!change) return null;
  return (
    <section className="card proposal" aria-label="Proposed change">
      <span className="proposal-swatch" style={{ background: swatch(change) }} />
      <div className="min-w-0 grow">
        <p>
          <strong>{changeName(change)}</strong> · {placeOf(change, draft.layout.rooms)}
        </p>
        <p className="caption">
          {change.kind !== "finish" &&
            `${centimeters(change.width)} wide, ${centimeters(change.depth)} deep, ${centimeters(change.height)} high · `}
          {parent && `From Option ${optionLetter(parent, options)} · `}
          {authorName(draft)}
          {waiting > 0 && ` · ${waiting} more waiting`}
        </p>
        <div className="mt-2 flex flex-wrap gap-2">
          <button type="button" className="small-btn dark" disabled={busy} onClick={accept}>
            Save As Option {letter(options.length)}
          </button>
          <button type="button" className="small-btn" disabled={busy} onClick={reject}>
            Discard
          </button>
          <button type="button" className="small-btn" onClick={() => hide(!hidden)}>
            {hidden ? "Show Preview" : "Hide Preview"}
          </button>
        </div>
      </div>
    </section>
  );
}

type PlacementProps = {
  draft: HomeOption;
  busy: boolean;
  accept: () => void;
  move: () => void;
};

/** Something from the person's photo, before it is placed. */
export function Placement({ draft, busy, accept, move }: PlacementProps) {
  const { home, options } = useHome();
  const change = draft.changes[proposedChange(draft, options)];
  if (!change?.reference) return null;
  const [left, top, width, height] = (change.crop ?? []).map((value) => value / 10);
  return (
    <aside className="placement" aria-label="Put this here">
      <p className="eyebrow text-muted">Your Photo</p>
      <div className="relative">
        <Photo
          project={home.id}
          id={change.reference}
          label="Your photo"
          className="block w-full"
        />
        {change.crop && (
          <span
            className="crop"
            style={{ left: `${left}%`, top: `${top}%`, width: `${width}%`, height: `${height}%` }}
          >
            <span className="tag accent capitalize">{change.kind}</span>
          </span>
        )}
      </div>
      <h2 className="home-title">{changeName(change)}</h2>
      <dl>
        <div className="row setting">
          <dt>Size</dt>
          <dd>
            {centimeters(change.width)} wide, {centimeters(change.depth)} deep
          </dd>
        </div>
        <div className="row setting">
          <dt>Spot</dt>
          <dd>{placeOf(change, draft.layout.rooms)}</dd>
        </div>
      </dl>
      <div className="placement-actions">
        <button type="button" className="primary accent" disabled={busy} onClick={accept}>
          Place It
        </button>
        <button type="button" className="secondary" disabled={busy} onClick={move}>
          Different Spot
        </button>
      </div>
    </aside>
  );
}

type SavedProps = {
  option: HomeOption;
  compare: () => void;
  converse: () => void;
  close: () => void;
};

export function Saved({ option, compare, converse, close }: SavedProps) {
  const { options } = useHome();
  const other = counterpart(option, options);
  const name = optionLetter(option, options);
  const changes = other
    ? [...difference(option, other).map((i) => option.changes[i])].map((change) =>
        placeOf(change, option.layout.rooms)
      )
    : [];
  const letterOther = other && optionLetter(other, options);
  return (
    <section className="card proposal" role="status">
      <div className="min-w-0 grow">
        <p>
          Option {name} is ready.
          {changes.length === 1 && ` It differs from ${letterOther} at one spot: ${changes[0]}.`}
        </p>
        <div className="mt-2 flex flex-wrap gap-2">
          {other && (
            <button type="button" className="small-btn dark" onClick={compare}>
              <Icon name="compare" size={14} /> {compareLabel(option, other, options)}
            </button>
          )}
          <button type="button" className="small-btn" onClick={converse}>
            Show Conversation
          </button>
        </div>
      </div>
      <button type="button" className="icon-btn" aria-label="Close" onClick={close}>
        <Icon name="close" />
      </button>
    </section>
  );
}
