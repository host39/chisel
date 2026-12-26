import type { HomeOption, LayoutDto, RoomDto } from "@chisel/contracts";

/** `id` stays the same while other notes are answered. */
export type PlanNote =
  | { id: string; kind: "room" | "scale"; room: number }
  | { id: string; kind: "question"; text: string };

export function uncertain(room: RoomDto) {
  return room.confidence < 65 || room.name.trim().toLowerCase() === "unknown";
}

export function planNotes({ rooms, questions, estimated }: LayoutDto): PlanNote[] {
  const notes: PlanNote[] = rooms.flatMap((room, index) =>
    uncertain(room) ? [{ id: `room-${index}`, kind: "room" as const, room: index }] : []
  );
  for (const text of new Set(questions)) notes.push({ id: text, kind: "question", text });
  if (estimated) {
    // The longest room gives the most precise scale.
    const longest = rooms.reduce(
      (best, room, index) => (room.width > rooms[best].width ? index : best),
      0
    );
    notes.push({ id: "scale", kind: "scale", room: longest });
  }
  return notes;
}

export function needsReview({ review, layout }: HomeOption) {
  return !review?.original && planNotes(layout).length > 0;
}

export function meters(value: number) {
  return `${(value / 1000).toFixed(2)} m`;
}

export function roomSize({ width, depth }: RoomDto) {
  return `${(width / 1000).toFixed(2)} × ${meters(depth)}`;
}

export function nameRoom(layout: LayoutDto, index: number, name: string): LayoutDto {
  return {
    ...layout,
    rooms: layout.rooms.map((room, i) => (i === index ? { ...room, name, confidence: 100 } : room)),
  };
}

export type NoteValue = { name?: string; width?: number };

/** An answer given with a tap. A later reading by the AI can lose it, so it applies again then. */
export function settleNote(note: PlanNote, value: NoteValue) {
  return (layout: LayoutDto): LayoutDto => {
    if (note.kind === "question") return settleQuestion(layout, note.text);
    const room = layout.rooms[note.room];
    if (note.kind === "room")
      return room && value.name && uncertain(room)
        ? nameRoom(layout, note.room, value.name)
        : layout;
    if (!room || !layout.estimated) return layout;
    return value.width ? scaleTo(layout, note.room, value.width) : { ...layout, estimated: false };
  };
}

export function settleQuestion(layout: LayoutDto, text: string): LayoutDto {
  return { ...layout, questions: layout.questions.filter((question) => question !== text) };
}

/** Make one room this wide and keep every proportion. Shared walls stay shared. */
export function scaleTo(layout: LayoutDto, index: number, width: number): LayoutDto {
  const factor = width / layout.rooms[index].width;
  const at = (value: number) => Math.round(value * factor);
  return {
    ...layout,
    estimated: false,
    rooms: layout.rooms.map((room) => {
      const x = at(room.x);
      const y = at(room.y);
      const width = at(room.x + room.width) - x;
      const depth = at(room.y + room.depth) - y;
      const openings = room.openings.map((opening) => {
        const origin = opening.side === "north" || opening.side === "south" ? room.x : room.y;
        const start = origin + opening.offset;
        const offset = at(start) - at(origin);
        return { ...opening, offset, width: at(start + opening.width) - at(start) };
      });
      return { ...room, x, y, width, depth, openings };
    }),
  };
}

/** Meters typed as "4.65", "4,65 m" or "465 cm", in millimeters. */
export function readLength(text: string) {
  const match = /^\s*(\d+(?:[.,]\d+)?)\s*(m|cm|mm)?\s*$/i.exec(text);
  if (!match) return;
  const value = Number(match[1].replace(",", "."));
  const unit = { mm: 1, cm: 10, m: 1000 }[(match[2] ?? "m").toLowerCase()] ?? 1000;
  const length = Math.round(value * unit);
  return length >= 400 && length <= 50_000 ? length : undefined;
}
