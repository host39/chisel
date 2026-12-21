import type { LayoutDto, RoomDto } from "@chisel/contracts";
import { useState } from "react";

type Note = { text: string; room?: number };
export type PlanNotes = { items: Note[]; current: number; focus: (index: number) => void };

export function uncertain(room: RoomDto) {
  return room.confidence < 65 || room.name.trim().toLowerCase() === "unknown";
}

export function usePlanNotes(layout?: LayoutDto): PlanNotes {
  const [picked, pick] = useState<{ layout?: LayoutDto; index: number }>();
  const items: Note[] = [];
  layout?.rooms.forEach((room, index) => {
    if (uncertain(room))
      items.push({
        room: index,
        text: `Check the room marked “${room.name}”. The plan shows ${room.width / 1000} × ${room.depth / 1000} m.`,
      });
  });
  // The reader's free-text questions have no authoritative room coordinates.
  for (const text of new Set(layout?.questions)) items.push({ text });
  if (layout?.estimated)
    items.push({ text: "The scale is estimated. A known wall length can help." });
  return {
    items,
    current: picked && picked.layout === layout ? picked.index : 0,
    focus: (index) => pick({ layout, index }),
  };
}

export function Notes({ notes }: { notes: PlanNotes }) {
  const { items, current, focus } = notes;
  if (!items.length) return null;
  return (
    <section aria-label="Plan notes" className="grid gap-3">
      <div aria-live="polite" aria-atomic="true">
        <p className="eyebrow mb-2">
          Note {current + 1} of {items.length}
        </p>
        <p className="font-medium">{items[current].text}</p>
      </div>
      {items.length > 1 && (
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            className="small-btn"
            aria-label="Previous note"
            disabled={current === 0}
            onClick={() => focus(current - 1)}
          >
            Previous
          </button>
          <button
            type="button"
            className="small-btn"
            disabled={current === items.length - 1}
            onClick={() => focus(current + 1)}
          >
            Next Note
          </button>
        </div>
      )}
    </section>
  );
}
