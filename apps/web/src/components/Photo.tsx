import type { Camera } from "@chisel/contracts";
import { homeApi } from "@web/homes";
import { useEffect, useState } from "react";

type PhotoProps = {
  project: string;
  /** An uploaded photo, or an option when `camera` is set. */
  id: string;
  label: string;
  camera?: Camera;
  className?: string;
};

export function Photo({ project, id, label, camera, className }: PhotoProps) {
  const [url, setUrl] = useState<string>();
  const [failed, setFailed] = useState(false);
  const { room, side } = camera ?? {};
  useEffect(() => {
    let owned: string | undefined;
    const controller = new AbortController();
    setUrl(undefined);
    setFailed(false);
    const load =
      room !== undefined && side
        ? homeApi()
            .roomPhoto(project, id, { room, side }, controller.signal, false)
            .then((view) => view?.blob)
        : homeApi().fetchPhoto(project, id, controller.signal);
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
  }, [project, id, room, side]);
  if (failed) return <span role="alert">Couldn’t load the image.</span>;
  return url ? (
    <img className={className ?? "cover-image"} src={url} alt={label} />
  ) : (
    <span role="status">Loading image…</span>
  );
}
