import { createContext, type RefObject, useContext, useEffect, useState } from "react";

// The search sheet and the composer share this handle only while the home is open.
// Moving text into the draft never submits it or replaces an existing request.
export const Composer = createContext<RefObject<HTMLInputElement | null> | null>(null);

function available(input?: HTMLInputElement | null) {
  return input && !input.disabled && !input.value && input.getClientRects().length
    ? input.dataset.room
    : undefined;
}

export function EditDraft({ query, close }: { query: string; close: () => void }) {
  const composer = useContext(Composer);
  const [room, show] = useState<string>();
  useEffect(() => show(available(composer?.current)), [composer]);
  const text = query.trim();
  if (!room || !text || text.length > 2000) return null;
  function transfer() {
    const input = composer?.current;
    if (!input || available(input) !== room) return;
    input.value = text;
    close();
    requestAnimationFrame(() => input.focus());
  }
  return (
    <div className="setting">
      <button type="button" className="link" onClick={transfer}>
        Draft an Edit for {room}
      </button>
      <p className="caption">Review your request before sending it to the AI.</p>
    </div>
  );
}
