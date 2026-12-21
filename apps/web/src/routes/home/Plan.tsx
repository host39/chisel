import type { RoomDto } from "@chisel/contracts";
import { type PlanNotes, uncertain } from "@web/routes/home/PlanNotes";
import { useEffect, useRef, useState } from "react";

export function Plan({
  rooms,
  selected,
  notes,
}: {
  rooms: RoomDto[];
  selected: number;
  notes?: PlanNotes;
}) {
  const width = Math.max(...rooms.map((room) => room.x + room.width));
  const depth = Math.max(...rooms.map((room) => room.y + room.depth));
  return (
    <div className="relative h-full w-full">
      <svg className="h-full w-full bg-white" viewBox={`-200 -200 ${width + 400} ${depth + 400}`}>
        <title>Floor plan with rooms and openings</title>
        {rooms.map((room, i) => (
          <g key={`${room.x}-${room.y}`} transform={`translate(${room.x} ${room.y})`}>
            <rect
              width={room.width}
              height={room.depth}
              fill={uncertain(room) ? "#f5e6b9" : selected === i ? "#eed2b9" : "#fdfbf7"}
              stroke={notes?.items[notes.current]?.room === i ? "var(--color-accent)" : "#22201d"}
              strokeWidth="75"
            />
            <text
              x={room.width / 2}
              y={room.depth / 2}
              fontSize={Math.min(260, (room.width / (room.name.length + 1)) * 1.5)}
              textAnchor="middle"
            >
              {room.name}
            </text>
            {room.openings.map((mark) => (
              <PlanOpening key={mark.side + mark.offset} mark={mark} room={room} />
            ))}
          </g>
        ))}
      </svg>
      {notes && <Markers notes={notes} rooms={rooms} width={width + 400} height={depth + 400} />}
    </div>
  );
}

function PlanOpening({ room, mark }: { room: RoomDto; mark: RoomDto["openings"][number] }) {
  const horizontal = mark.side === "north" || mark.side === "south";
  const x = horizontal ? mark.offset : mark.side === "east" ? room.width : 0;
  const y = horizontal ? (mark.side === "south" ? room.depth : 0) : mark.offset;
  return (
    <line
      key={mark.side + mark.offset}
      x1={x}
      y1={y}
      x2={x + (horizontal ? mark.width : 0)}
      y2={y + (horizontal ? 0 : mark.width)}
      stroke={mark.kind === "window" ? "#83b5c6" : "#fff"}
      strokeWidth="90"
    />
  );
}

// Match the centered SVG viewBox while keeping tappable markers at CSS pixel size.
function Markers({
  notes,
  rooms,
  width,
  height,
}: {
  notes: PlanNotes;
  rooms: RoomDto[];
  width: number;
  height: number;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [scale, resize] = useState(0);
  useEffect(() => {
    const target = box.current;
    if (!target) return;
    const observer = new ResizeObserver(() => {
      resize(Math.min(target.clientWidth / width, target.clientHeight / height));
    });
    observer.observe(target);
    return () => observer.disconnect();
  }, [width, height]);
  return (
    <div ref={box} className="pointer-events-none absolute inset-0">
      {scale > 0 &&
        notes.items.map((note, index) => {
          if (note.room === undefined) return null;
          const room = rooms[note.room];
          const x = (room.x + room.width / 2 + 200 - width / 2) * scale;
          const y = (room.y + room.depth / 4 + 200 - height / 2) * scale;
          return (
            <button
              type="button"
              className="map-pin question-pin pointer-events-auto"
              key={note.room}
              style={{
                left: `clamp(16px,calc(50% + ${x}px),100% - 16px)`,
                top: `clamp(16px,calc(50% + ${y}px),100% - 16px)`,
              }}
              aria-pressed={notes.current === index}
              aria-label={`Note ${index + 1}, ${room.name}`}
              onClick={() => notes.focus(index)}
            >
              {notes.current === index ? index + 1 : "?"}
            </button>
          );
        })}
    </div>
  );
}
