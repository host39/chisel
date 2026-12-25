import { useEncryption } from "@web/encryption/context";
import { useLibrary } from "@web/routes/home/Library";
import { plural } from "@web/routes/home/options";
import { useState } from "react";

/** Records that don’t open are left out of the homes, so the person has to hear about them. */
export function Damaged() {
  const { store } = useEncryption();
  // Read again once the homes are.
  const { load, retry } = useLibrary();
  const [error, setError] = useState("");
  const damaged = load === "ready" ? (store?.damaged ?? []) : [];
  const count = damaged.length;
  const removable = damaged.filter(({ kind }) => kind !== "home").length;
  if (!store || !count) return null;
  async function remove() {
    if (!window.confirm(`Delete ${plural(removable, "unreadable item")}? This cannot be undone.`))
      return;
    setError("");
    try {
      await store?.deleteDamaged();
      retry();
    } catch {
      setError("Some items could not be deleted. Refresh to see whether they changed.");
    }
  }
  return (
    <p role="alert" className="notice">
      {plural(count, "saved item")} didn’t open and {count === 1 ? "is" : "are"} left out. The
      server changed or damaged {count === 1 ? "it" : "them"}. A backup may still have a good copy.{" "}
      {count !== removable && "Unreadable homes are kept with their contents. "}
      {removable > 0 && (
        <button type="button" className="link" onClick={remove}>
          Delete {plural(removable, "Unreadable Item")}
        </button>
      )}
      {error && ` ${error}`}
    </p>
  );
}
