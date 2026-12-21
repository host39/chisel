import type { Purpose } from "@web/api/routes/photos";
import { useRecipients } from "@web/components/Recipients";
import { Icon } from "@web/components/Studio";
import { useRef, useState } from "react";

type PickerProps = {
  purpose: Purpose;
  busy: boolean;
  upload: (file: File, purpose: Purpose) => Promise<void> | void;
  staged?: boolean;
};
export function Picker({ purpose, busy, upload, staged }: PickerProps) {
  const [over, setOver] = useState(false);
  const browse = useRef<HTMLInputElement>(null);
  const camera = useRef<HTMLInputElement>(null);
  const roles = useRecipients();
  const plan = purpose === "plan";
  function choose(input: HTMLInputElement) {
    const file = input.files?.[0];
    input.value = "";
    if (file && !busy) void upload(file, purpose);
  }
  return (
    <fieldset
      className={`grid place-content-center gap-4 border border-dashed px-4 py-8 text-center ${plan ? "min-h-56" : ""} ${over ? "border-accent bg-white" : "border-ink/60 bg-white/70"}`}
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
      {plan && (
        <>
          <span className="round mx-auto">
            <Icon name="upload" />
          </span>
          <h2 className="home-title">Drop Your Floor Plan</h2>
        </>
      )}
      <p className="text-sm">
        {plan
          ? "Use a photo of a printed plan or a screenshot."
          : "Add a fixture, finish or piece of furniture."}
      </p>
      <input
        hidden
        ref={browse}
        type="file"
        accept={
          plan
            ? "image/jpeg,image/png,image/webp,application/pdf"
            : "image/jpeg,image/png,image/webp"
        }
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
      <p className="text-xs">
        JPEG, PNG, WebP{plan ? " or one-page PDF" : ""} ·{" "}
        {staged ? "Uploaded when you create this home" : "Saved on your Chisel server"}
      </p>
      {roles?.vision && (plan || roles.chat) && (
        <p className="caption">
          {plan ? "If you choose Read My Plan" : "If you attach this photo to an edit"},{" "}
          {roles.vision.provider} · {roles.vision.model} receives{" "}
          {plan ? "the plan for room detection." : "the photo for identification."}
        </p>
      )}
      {!plan && roles?.image && (
        <p className="caption">
          If you generate a photo, {roles.image.provider} · {roles.image.model} may receive relevant
          crops.
        </p>
      )}
    </fieldset>
  );
}

export async function prepare(file: File, purpose: Purpose): Promise<Blob> {
  if (purpose === "plan" && (file.type === "application/pdf" || /\.pdf$/i.test(file.name))) {
    return (await import("@web/routes/home/pdf")).renderPlan(file);
  }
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
