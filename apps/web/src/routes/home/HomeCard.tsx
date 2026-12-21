import type { ChangeDto, ProjectResponse } from "@chisel/contracts";
import type { Cover } from "@web/api/routes/covers";
import { Photo } from "@web/components/Photo";
import { Icon } from "@web/components/Studio";
import { useEffect, useRef, useState } from "react";

export function HomeCard({
  home,
  cover,
  open,
}: {
  home: ProjectResponse;
  cover?: Cover;
  open: () => void;
}) {
  const [visible, show] = useState(false);
  const card = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          show(true);
          observer.disconnect();
        }
      },
      { rootMargin: "200px" }
    );
    if (card.current) observer.observe(card.current);
    return () => observer.disconnect();
  }, []);
  return (
    <button ref={card} type="button" className="home-card text-left" onClick={open}>
      <span className="home-cover">
        {visible && cover?.savedView ? (
          <Photo
            project={home.id}
            id={cover.savedView.option}
            camera={cover.savedView}
            label="Saved room preview"
          />
        ) : visible && cover?.coverPhoto && !cover.rooms.length ? (
          <Photo project={home.id} id={cover.coverPhoto} label="" />
        ) : cover?.rooms.length ? (
          <MiniPlan rooms={cover.rooms} />
        ) : (
          <Icon name="home" size={40} />
        )}
      </span>
      <span className="home-caption">
        {cover && (
          <span className="eyebrow">
            {cover.savedView ? "AI room preview" : statusLabel(cover)}
          </span>
        )}
        <span className="home-title line-clamp-2 wrap-anywhere">{home.name}</span>
        {cover?.optionCount ? (
          <span>
            {cover.roomCount} {cover.roomCount === 1 ? "room" : "rooms"} · {cover.optionCount}{" "}
            {cover.optionCount === 1 ? "option" : "options"}
          </span>
        ) : (
          <span>Open home</span>
        )}
      </span>
    </button>
  );
}

// A small axonometric view of the actual footprint, without creating a WebGL context per card.
export function MiniPlan({
  rooms,
  changes = [],
}: {
  rooms: Cover["rooms"];
  changes?: ChangeDto[];
}) {
  const width = Math.max(...rooms.map((room) => room.x + room.width));
  const depth = Math.max(...rooms.map((room) => room.y + room.depth));
  const thickness = Math.max(width, depth) * 0.065;
  return (
    <svg
      aria-hidden="true"
      className="mini-plan"
      viewBox={`0 0 ${width + depth * 0.32} ${depth * 0.75 + width * 0.22 + thickness}`}
    >
      <g transform={`translate(0 ${width * 0.22}) matrix(1 -.22 .32 .75 0 0)`}>
        {rooms.map(({ x, y, width, depth }, i) => {
          const tint = changes
            .filter((item) => item.room === i && item.kind === "finish")
            .at(-1)?.color;
          return (
            <g key={`${x}-${y}`} transform={`translate(${x} ${y})`}>
              <rect
                y={thickness}
                width={width}
                height={depth}
                fill="#b9ac9d"
                stroke="#978570"
                strokeWidth="48"
              />
              <rect
                width={width}
                height={depth}
                fill={tint ?? "#f5e4ce"}
                stroke="#383530"
                strokeWidth="92"
              />
            </g>
          );
        })}
      </g>
    </svg>
  );
}

function statusLabel(cover: Cover) {
  if (cover.optionCount) return "Designed";
  if (cover.hasPlan) return "Plan uploaded";
  return cover.coverPhoto ? "Reference added" : "Getting started";
}
