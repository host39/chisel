import { useEffect, useEffectEvent } from "react";

function isEditing(event: KeyboardEvent) {
  return (
    event.target instanceof Element &&
    Boolean(event.target.closest("input,textarea,select,[contenteditable=true]"))
  );
}

/** Keys such as `f` or `Ctrl+k`. Plain keys wait while the person types. An open dialog wins. */
export function useHotkeys(actions: Record<string, () => void>) {
  const press = useEffectEvent((event: KeyboardEvent) => {
    if (event.altKey || document.querySelector("dialog[open]")) return;
    const control = event.ctrlKey || event.metaKey;
    if (!control && isEditing(event)) return;
    const action = actions[(control ? "Ctrl+" : "") + event.key.toLowerCase()];
    if (!action) return;
    event.preventDefault();
    action();
  });
  useEffect(() => {
    const listener = (event: KeyboardEvent) => press(event);
    document.addEventListener("keydown", listener);
    return () => document.removeEventListener("keydown", listener);
  }, []);
}
