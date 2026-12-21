import type { OptionResponse } from "@chisel/contracts";
import { Panel } from "@web/components/Studio";
import { MiniPlan } from "@web/routes/home/HomeCard";
import { isEditing } from "@web/routes/home/Navigation";
import { useEffect, useRef, useState } from "react";

export function letter(position: number): string {
  const end = String.fromCharCode(65 + (position % 26));
  return position < 26 ? end : letter(Math.floor(position / 26) - 1) + end;
}
type Props = { options: OptionResponse[]; active: number; choose: (index: number) => void };

export function Options({ options, active, choose }: Props) {
  const [open, show] = useState(false);
  const rail = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      if (
        isEditing(event) ||
        document.querySelector("dialog[open]") ||
        event.ctrlKey ||
        event.metaKey ||
        event.altKey
      )
        return;
      if (event.key === "[" && active < options.length - 1) choose(active + 1);
      if (event.key === "]" && active > 0) choose(active - 1);
    };
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, [active, options.length, choose]);
  useEffect(() => {
    const current = rail.current?.children[options.length - active - 1] as
      | HTMLButtonElement
      | undefined;
    if (current && rail.current)
      rail.current.scrollLeft =
        current.offsetLeft - rail.current.clientWidth / 2 + current.offsetWidth / 2;
  }, [active, options.length]);
  return (
    <section className="options">
      <div className="row">
        <h2 className="eyebrow">Options</h2>
        <button type="button" className="link" onClick={() => show(true)}>
          See All
        </button>
      </div>
      <div className="rail" ref={rail}>
        {options
          .map((entry, i) => {
            const name = letter(options.length - i - 1);
            return (
              <button
                type="button"
                key={entry.id}
                title={entry.summary}
                aria-pressed={i === active}
                onClick={() => choose(i)}
                aria-label={`Option ${name}`}
              >
                {name}
              </button>
            );
          })
          .reverse()}
      </div>
      {open && (
        <Panel title="Every Option for the Home" wide close={() => show(false)}>
          <p className="mb-6">
            Open an option to keep working from it. Your other options stay saved.
          </p>
          <div className="option-sheet">
            {options
              .map((entry, i) => {
                const parent = options.findIndex((other) => other.id === entry.parent);
                return (
                  <button
                    key={entry.id}
                    type="button"
                    className="option-card"
                    aria-pressed={active === i}
                    onClick={() => {
                      choose(i);
                      show(false);
                    }}
                  >
                    <MiniPlan rooms={entry.layout.rooms} changes={entry.changes} />
                    <span className="eyebrow">
                      Option {letter(options.length - i - 1)} {i === active && "· Current"}
                    </span>
                    <span className="home-title">{entry.summary}</span>
                    <span className="caption">
                      {parent >= 0
                        ? `From option ${letter(options.length - parent - 1)}`
                        : "From your plan"}
                    </span>
                  </button>
                );
              })
              .reverse()}
          </div>
        </Panel>
      )}
    </section>
  );
}
