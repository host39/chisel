import type { RoomDto } from "@chisel/contracts";
import { uncertain } from "@web/routes/home/planNotes";

export function Plan({ rooms, selected = -1 }: { rooms: RoomDto[]; selected?: number }) {
  const width = Math.max(...rooms.map((room) => room.x + room.width));
  const depth = Math.max(...rooms.map((room) => room.y + room.depth));
  return (
    <svg className="plan-drawing" viewBox={`-200 -200 ${width + 400} ${depth + 400}`}>
      <title>Floor plan with rooms and openings</title>
      <defs>
        <pattern
          id="hatch"
          width="180"
          height="180"
          patternUnits="userSpaceOnUse"
          patternTransform="rotate(45)"
        >
          <rect width="180" height="180" fill="#f2e2b0" />
          <rect width="30" height="180" fill="#b98232" />
        </pattern>
      </defs>
      {rooms.map((room, i) => (
        <g key={`${room.x}-${room.y}`} transform={`translate(${room.x} ${room.y})`}>
          <rect
            width={room.width}
            height={room.depth}
            fill={uncertain(room) ? "url(#hatch)" : selected === i ? "#eed2b9" : "#fdfbf7"}
            stroke="#22201d"
            strokeWidth="75"
          />
          <text
            x={room.width / 2}
            y={room.depth / 2}
            fontSize={Math.min(260, (room.width / (room.name.length + 1)) * 1.5)}
            textAnchor="middle"
            paintOrder="stroke"
            stroke="#fdfbf7"
            strokeWidth="60"
          >
            {room.name}
          </text>
          {room.openings.map((mark) => (
            <PlanOpening key={mark.side + mark.offset} mark={mark} room={room} />
          ))}
        </g>
      ))}
    </svg>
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
