import type { HomeOption } from "@chisel/contracts";
import { recipientName, useRecipients } from "@web/components/Recipients";
import { Icon, Panel } from "@web/components/Studio";
import { useHome } from "@web/routes/home/home";
import { Swatch } from "@web/routes/home/MoodBoard";
import {
  authorName,
  changeName,
  compareLabel,
  counterpart,
  inOrder,
  latestChange,
  optionLetter,
  viewOf,
  wallName,
} from "@web/routes/home/options";
import { centimeters } from "@web/routes/home/Proposal";
import path from "@web/routes/path";
import { type ReactNode, useEffect, useRef } from "react";
import { Link } from "react-router-dom";

/** Every request that became an option, oldest first. */
export function Conversation({ close, children }: { close: () => void; children: ReactNode }) {
  const { home, options, current } = useHome();
  const roles = useRecipients();
  const end = useRef<HTMLDivElement>(null);
  const asked = options.filter((option) => latestChange(option, options)).reverse();
  useEffect(() => {
    // Newer browsers return a promise here, which must not become the cleanup.
    end.current?.scrollIntoView({ block: "end" });
  }, []);
  return (
    <Panel title="Conversation" close={close}>
      <p className="caption -mt-5 mb-5">
        {home.name}
        {roles?.chat && ` · Answers from ${recipientName(roles.chat)}`}
      </p>
      <div className="messages">
        {!asked.length && (
          <p className="setting">
            Describe one change at a time. Chisel shows it in the home first, and you decide if it
            becomes a new option.
          </p>
        )}
        {asked.map((option) => (
          <Answer key={option.id} option={option} current={option.id === current?.id} />
        ))}
        <div ref={end} />
      </div>
      {children}
    </Panel>
  );
}

function Answer({ option, current }: { option: HomeOption; current: boolean }) {
  const { home, options } = useHome();
  const change = latestChange(option, options);
  const room = option.layout.rooms[change.room]?.name;
  const other = current && counterpart(option, options);
  const name = optionLetter(option, options);
  const view = viewOf(change);
  return (
    <article className="grid gap-3">
      {option.request && <p className="request">{option.request}</p>}
      <div className="answer">
        <Swatch change={change} />
        <div className="min-w-0 grow">
          <p className="eyebrow mb-1">
            Option {name} · {changeName(change)}
          </p>
          <div className="row">
            <span>Where</span>
            <span>
              {room} · {wallName(change)}
            </span>
          </div>
          {change.kind === "finish" ? (
            <div className="row">
              <span>Color</span>
              <span>Approximate on screen</span>
            </div>
          ) : (
            <div className="row">
              <span>Size</span>
              <span>
                {centimeters(change.width)} × {centimeters(change.depth)}
              </span>
            </div>
          )}
          <div className="row">
            <span>Made By</span>
            <span>{authorName(option)}</span>
          </div>
        </div>
      </div>
      {current && (
        <div className="flex flex-wrap gap-2">
          {other && (
            <Link
              className="small-btn dark"
              to={path.compare(home.id, inOrder(option, other, options), view)}
            >
              <Icon name="compare" size={14} /> {compareLabel(option, other, options)}
            </Link>
          )}
          <Link className="small-btn" to={path.photo(home.id, option.id, view)}>
            Open Photo
          </Link>
        </div>
      )}
    </article>
  );
}
