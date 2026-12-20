import type { PhotoResponse, ProjectResponse } from "@chisel/contracts";
import { ApiError } from "@web/api/client";
import { addPhoto, listPhotos, type Purpose, removePhoto } from "@web/api/routes/photos";
import { Photo } from "@web/components/Photo";
import { Designs } from "@web/routes/home/Designs";
import { useEffect, useRef, useState } from "react";

type Props = { home: ProjectResponse; edit: () => void; back: () => void };
export function Workspace({ home, edit, back }: Props) {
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
      const body = await prepare(file);
      const photo = await addPhoto(home.id, purpose, body);
      setFiles((previous) => [photo, ...previous]);
    } catch (reason) {
      setError(
        reason instanceof ApiError
          ? reason.message
          : "Choose a JPEG or PNG and check your connection."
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
      <div className="mt-10 flex items-center justify-between gap-4">
        <button type="button" className="text-sm" disabled={busy} onClick={back}>
          ← Your Homes
        </button>
        <button type="button" className="pill" disabled={busy} onClick={edit}>
          Home Details
        </button>
      </div>
      <h1 className="display my-6 wrap-anywhere">{home.name}</h1>
      {home.context && (
        <p className="mb-6 max-w-prose whitespace-pre-wrap wrap-anywhere">{home.context}</p>
      )}
      {error && (
        <p role="alert" className="my-4 text-accent-pressed">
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
        <div className="grid items-start gap-8 lg:grid-cols-[2fr_1fr]">
          <section>
            <Designs references={references} project={home.id} plan={plan?.id} />
            {plan ? (
              <figure>
                <div className="flex h-[55svh] items-center justify-center overflow-hidden bg-white">
                  <Photo project={home.id} id={plan.id} label="Floor plan" />
                </div>
                <figcaption className="mt-3 flex justify-between text-sm">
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
          </section>
          <section>
            <h2 className="home-title mb-4">Reference Photos</h2>
            <Picker purpose="reference" upload={upload} busy={busy} />
            <div className="mt-5 grid grid-cols-2 gap-3">
              {references.map((file, i) => (
                <figure key={file.id}>
                  <div className="flex aspect-square items-center justify-center overflow-hidden bg-white">
                    <Photo project={home.id} id={file.id} label={`Reference ${i + 1}`} />
                  </div>
                  <button
                    type="button"
                    className="min-h-11 text-sm underline"
                    disabled={busy}
                    onClick={() => remove(file)}
                  >
                    Remove Photo
                  </button>
                </figure>
              ))}
            </div>
          </section>
        </div>
      )}
    </>
  );
}

type PickerProps = {
  purpose: Purpose;
  busy: boolean;
  upload: (file: File, purpose: Purpose) => Promise<void>;
};
function Picker({ purpose, busy, upload }: PickerProps) {
  const [over, setOver] = useState(false);
  const browse = useRef<HTMLInputElement>(null);
  const camera = useRef<HTMLInputElement>(null);
  const plan = purpose === "plan";
  function choose(input: HTMLInputElement) {
    const file = input.files?.[0];
    input.value = "";
    if (file && !busy) void upload(file, purpose);
  }
  return (
    <fieldset
      className={`grid place-content-center gap-4 border border-dashed px-4 py-8 text-center ${plan ? "min-h-[40svh]" : ""} ${over ? "border-accent bg-white" : "border-ink/60 bg-white/70"}`}
      onDragOver={(event) => {
        event.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(event) => {
        event.preventDefault();
        setOver(false);
        const file = event.dataTransfer.files[0];
        if (file && !busy) void upload(file, purpose);
      }}
    >
      {plan && <h2 className="home-title">Drop Your Floor Plan</h2>}
      <p className="text-sm">
        {plan
          ? "Use a photo of a printed plan or a screenshot."
          : "Add a fixture, finish or piece of furniture."}
      </p>
      <input
        hidden
        ref={browse}
        type="file"
        accept="image/jpeg,image/png"
        aria-label={plan ? "Choose floor plan" : "Choose reference"}
        onChange={(event) => choose(event.target)}
      />
      <input
        hidden
        ref={camera}
        type="file"
        accept="image/*"
        capture="environment"
        aria-label={plan ? "Photograph plan" : "Photograph reference"}
        onChange={(event) => choose(event.target)}
      />
      <div className="flex flex-wrap justify-center gap-3">
        <button
          className="pill"
          type="button"
          disabled={busy}
          onClick={() => browse.current?.click()}
        >
          Choose File
        </button>
        <button
          className="pill"
          type="button"
          disabled={busy}
          onClick={() => camera.current?.click()}
        >
          Take Photo
        </button>
      </div>
      <p className="text-xs">JPEG or PNG · Saved on your Chisel server</p>
    </fieldset>
  );
}

async function prepare(file: File): Promise<Blob> {
  if (
    !["image/jpeg", "image/png", "image/webp"].includes(file.type) ||
    file.size > 32 * 1024 * 1024
  )
    throw new Error("Unsupported image");
  const bitmap = await createImageBitmap(file);
  try {
    const scale = Math.min(1, 3200 / Math.max(bitmap.width, bitmap.height));
    if (scale === 1 && file.size <= 12 * 1024 * 1024 && file.type !== "image/webp") return file;
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Image conversion unavailable");
    context.fillStyle = "white";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    return await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob(
        (blob) => (blob ? resolve(blob) : reject(new Error("Image conversion failed"))),
        "image/jpeg",
        0.92
      )
    );
  } finally {
    bitmap.close();
  }
}
