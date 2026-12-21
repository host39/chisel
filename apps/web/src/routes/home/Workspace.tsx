import type { PhotoResponse, ProjectResponse } from "@chisel/contracts";
import { ApiError } from "@web/api/client";
import { addPhoto, listPhotos, type Purpose, removePhoto } from "@web/api/routes/photos";
import { Photo } from "@web/components/Photo";
import { Designs } from "@web/routes/home/Designs";
import { Picker, prepare } from "@web/routes/home/Upload";
import { useEffect, useState } from "react";

type Props = { home: ProjectResponse; edit: () => void };
export function Workspace({ home, edit }: Props) {
  const [files, setFiles] = useState<PhotoResponse[]>([]);
  const [load, setLoad] = useState<"loading" | "failed" | "ready">("loading");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    if (load !== "loading") return;
    const controller = new AbortController();
    listPhotos(home.id, controller.signal)
      .then((result) => {
        if (!controller.signal.aborted) {
          setFiles(result);
          setLoad("ready");
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) setLoad("failed");
      });
    return () => controller.abort();
  }, [home.id, load]);

  async function upload(file: File, purpose: Purpose) {
    setError("");
    setBusy(true);
    try {
      const body = await prepare(file, purpose);
      const photo = await addPhoto(home.id, purpose, body);
      setFiles((previous) => [photo, ...previous]);
    } catch (reason) {
      setError(
        reason instanceof ApiError
          ? reason.message
          : purpose === "plan"
            ? "Choose a JPEG, PNG, WebP or unlocked single-page PDF and check your connection."
            : "Choose a JPEG, PNG or WebP and check your connection."
      );
    } finally {
      setBusy(false);
    }
  }
  async function remove(file: PhotoResponse) {
    if (
      !window.confirm(
        file.purpose === "plan" ? "Remove this floor plan?" : "Remove this reference photo?"
      )
    )
      return;
    setBusy(true);
    setError("");
    try {
      await removePhoto(home.id, file.id);
      setFiles((previous) => previous.filter((f) => f.id !== file.id));
    } catch {
      setError("Couldn’t remove the image. Please try again.");
    } finally {
      setBusy(false);
    }
  }
  const plan = files.find((file) => file.purpose === "plan");
  const references = files.filter((file) => file.purpose === "reference");
  return (
    <>
      {error && (
        <p role="alert" className="notice">
          {error}
        </p>
      )}
      {busy && <p role="status">Saving…</p>}
      {load === "loading" && <p role="status">Opening home…</p>}
      {load === "failed" && (
        <button type="button" className="pill" onClick={() => setLoad("loading")}>
          Try Again
        </button>
      )}
      {load === "ready" && (
        <Designs
          home={home}
          edit={edit}
          plan={plan?.id}
          board={{ references, upload, remove, busy }}
        >
          {plan ? (
            <figure>
              <div className="plan-image">
                <Photo project={home.id} id={plan.id} label="Floor plan" />
              </div>
              <figcaption className="row py-3 text-sm">
                Floor plan
                <button
                  type="button"
                  className="underline"
                  disabled={busy}
                  onClick={() => remove(plan)}
                >
                  Remove Plan
                </button>
              </figcaption>
            </figure>
          ) : (
            <Picker purpose="plan" upload={upload} busy={busy} />
          )}
        </Designs>
      )}
    </>
  );
}
