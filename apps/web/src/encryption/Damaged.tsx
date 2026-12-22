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
  const count = load === "ready" ? store?.damaged.length : 0;
  if (!store || !count) return null;
  async function remove() {
    if (!window.confirm("Delete the items that don’t open? This cannot be undone.")) return;
    setError("");
    try {
      await store?.deleteDamaged();
      retry();
    } catch {
      setError("Couldn’t delete them. Check your connection and try again.");
    }
  }
  return (
    <p role="alert" className="notice">
      {plural(count, "saved item")} didn’t open and {count === 1 ? "is" : "are"} left out. The
      server changed or damaged {count === 1 ? "it" : "them"}. A backup may still have a good copy.{" "}
      <button type="button" className="link" onClick={remove}>
        Delete {count === 1 ? "It" : "Them"}
      </button>
      {error && ` ${error}`}
    </p>
  );
}
