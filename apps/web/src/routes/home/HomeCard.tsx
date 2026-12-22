import type { ChangeDto, ProjectResponse, Side } from "@chisel/contracts";
import type { Cover } from "@web/api/routes/covers";
import { Photo } from "@web/components/Photo";
import { Icon } from "@web/components/Studio";
import { ago, plural } from "@web/routes/home/options";
import path from "@web/routes/path";
import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";

export function homeStatus(cover?: Cover) {
  if (!cover?.optionCount) return cover?.hasPlan ? "Plan Uploaded" : "Getting Started";
  if (!cover.openNotes) return "Ready";
  return cover.openNotes === 1 ? "1 Note To Answer" : `${cover.openNotes} Notes To Answer`;
}

function details(cover: Cover) {
  const changed = ago(cover.updatedAt);
  if (!cover.optionCount) return `Changed ${changed}`;
  return [plural(cover.roomCount, "room"), plural(cover.optionCount, "option"), changed].join(
    " · "
  );
}

export function HomeCard({ home, cover }: { home: ProjectResponse; cover?: Cover }) {
  const [visible, show] = useState(false);
  const card = useRef<HTMLAnchorElement>(null);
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
    <Link ref={card} className="home-card" to={path.home(home.id)}>
      <span className="home-cover">
        {visible && cover?.savedView ? (
          <Photo
            project={home.id}
            id={cover.savedView.option}
            camera={cover.savedView}
            label="Saved AI photo"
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
        {cover && <span className="eyebrow">{homeStatus(cover)}</span>}
        <span className="home-title line-clamp-2 wrap-anywhere">{home.name}</span>
        <span>{cover ? details(cover) : "Open home"}</span>
      </span>
    </Link>
  );
}

const headings = { north: 0, east: 90, south: 180, west: 270 };

// A small axonometric view of the actual footprint, without creating a WebGL context per card.
export function MiniPlan({
  rooms,
  changes = [],
  camera,
}: {
  rooms: Cover["rooms"];
  changes?: ChangeDto[];
  camera?: { room: number; side: Side };
}) {
  const width = Math.max(...rooms.map((room) => room.x + room.width));
  const depth = Math.max(...rooms.map((room) => room.y + room.depth));
  const thickness = Math.max(width, depth) * 0.065;
  const spot = camera && rooms[camera.room];
  const size = Math.max(width, depth) / 28;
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
        {spot && (
          <g
            fill="var(--color-accent)"
            transform={`translate(${spot.x + spot.width / 2} ${spot.y + spot.depth / 2}) rotate(${headings[camera.side]})`}
          >
            <path d={`M0 0L${-size * 2} ${-size * 3.5}H${size * 2}Z`} opacity=".35" />
            <circle r={size} stroke="#fff" strokeWidth={size / 3} />
          </g>
        )}
      </g>
    </svg>
  );
}
