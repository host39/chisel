import { roomPhoto } from "@web/api/routes/design";
import { fetchPhoto } from "@web/api/routes/photos";
import { useEffect, useState } from "react";

export function Photo({
  project,
  id,
  label,
  camera,
}: {
  project: string;
  id: string;
  label: string;
  camera?: { room: number; side: string };
}) {
  const [url, setUrl] = useState<string>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let owned: string | undefined;
    const controller = new AbortController();
    setUrl(undefined);
    setFailed(false);
    const load = camera
      ? roomPhoto(project, id, camera.room, camera.side, controller.signal, false)
      : fetchPhoto(project, id, controller.signal);
    load
      .then((blob) => {
        if (controller.signal.aborted) return;
        if (!blob) return setFailed(true);
        owned = URL.createObjectURL(blob);
        setUrl(owned);
      })
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true);
      });
    return () => {
      controller.abort();
      if (owned) URL.revokeObjectURL(owned);
    };
  }, [project, id, camera]);
  if (failed) return <span role="alert">Couldn’t load the image.</span>;
  return url ? (
    <img
      className={`h-full min-h-0 w-full min-w-0 ${camera ? "object-cover" : "object-contain"}`}
      src={url}
      alt={label}
    />
  ) : (
    <span role="status">Loading image…</span>
  );
}
