import { useHotkeys } from "@web/components/hotkeys";
import { useHome } from "@web/routes/home/home";
import {
  alternatives,
  changeName,
  latestChange,
  letter,
  optionLetter,
  optionName,
} from "@web/routes/home/options";
import { placeOf } from "@web/routes/home/Proposal";
import path from "@web/routes/path";
import { useEffect, useRef } from "react";
import { Link } from "react-router-dom";

/** Every option from the first to the newest, and other tries for the same spot. */
export function Timeline() {
  const { home, options, current, choose } = useHome();
  const rail = useRef<HTMLDivElement>(null);
  const ordered = [...options].reverse();
  const active = ordered.findIndex((option) => option.id === current?.id);
  useHotkeys({
    "[": () => active > 0 && choose(ordered[active - 1].id),
    "]": () => active < ordered.length - 1 && choose(ordered[active + 1].id),
  });
  useEffect(() => {
    const item = rail.current?.children[active] as HTMLElement | undefined;
    if (item && rail.current)
      rail.current.scrollLeft =
        item.offsetLeft - rail.current.clientWidth / 2 + item.offsetWidth / 2;
  }, [active]);
  if (!current) return null;
  const tries = alternatives(current, options);
  const change = latestChange(current, options);
  return (
    <section className="options">
      <div className="row">
        <h2 className="eyebrow">Options</h2>
        <Link className="link" to={path.options(home.id)}>
          See All
        </Link>
      </div>
      <div className="rail" ref={rail}>
        {ordered.map((option, index) => (
          <button
            type="button"
            key={option.id}
            title={optionName(option, options)}
            aria-pressed={index === active}
            onClick={() => choose(option.id)}
            aria-label={`Option ${letter(index)}`}
          >
            {letter(index)}
          </button>
        ))}
      </div>
      {tries.length > 1 && (
        <div className="tries">
          <span className="caption">{placeOf(change, current.layout.rooms)}</span>
          <div className="toggle">
            {tries.slice(0, 4).map((option) => (
              <button
                key={option.id}
                type="button"
                aria-pressed={option.id === current.id}
                onClick={() => choose(option.id)}
              >
                {optionLetter(option, options)} · {changeName(latestChange(option, options))}
              </button>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
