import type { Camera, HomeOption } from "@chisel/contracts";
import { roomPhoto } from "@web/api/routes/design";
import { recipientName, useRecipients } from "@web/components/Recipients";
import { Icon } from "@web/components/Studio";
import { useHome } from "@web/routes/home/home";
import { hasPhoto, photoSteps } from "@web/routes/home/views";
import { useEffect, useRef, useState } from "react";

/** Asks the image model for photos of one spot. Only a click starts it. */
export function MakePhoto({ shown, camera }: { shown: HomeOption[]; camera: Camera }) {
  const { home, options, photographed } = useHome();
  const image = useRecipients()?.image;
  const [progress, setProgress] = useState("");
  const [error, setError] = useState("");
  const pending = useRef<AbortController>(null);
  useEffect(() => () => pending.current?.abort(), []);
  const steps = photoSteps(shown, options);
  if (!image || !steps.length || shown.every((option) => hasPhoto(option, camera))) return null;
  const missing = steps.filter(
    (id) => !options.some((option) => option.id === id && hasPhoto(option, camera))
  );

  async function make() {
    const controller = new AbortController();
    pending.current = controller;
    setError("");
    try {
      // Every photo edits the one before it. The server returns saved ones without a model call.
      for (const [index, id] of steps.entries()) {
        setProgress(`Making photo ${index + 1} of ${steps.length}…`);
        await roomPhoto(home.id, id, camera, controller.signal, true);
      }
      photographed(steps, camera);
    } catch (reason) {
      if (!controller.signal.aborted)
        setError(reason instanceof Error ? reason.message : "Couldn’t make this photo.");
    } finally {
      if (!controller.signal.aborted) setProgress("");
    }
  }
  return (
    <div className="make-photo">
      <button type="button" className="small-btn accent" disabled={!!progress} onClick={make}>
        <Icon name="spark" size={14} /> {progress || "Make AI Photo"}
      </button>
      <p className="caption">
        {recipientName(image)} receives pictures of this room and crops of your photos.{" "}
        {missing.length === 1 ? "One model call." : `Up to ${missing.length} model calls.`}
      </p>
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
