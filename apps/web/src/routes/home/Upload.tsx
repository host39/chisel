import type { Purpose } from "@web/api/routes/photos";
import { Icon } from "@web/components/Studio";
import { useRef, useState } from "react";

type PickerProps = {
  purpose: Purpose;
  busy: boolean;
  upload: (file: File) => unknown;
};
export function Picker({ purpose, busy, upload }: PickerProps) {
  const [over, setOver] = useState(false);
  const browse = useRef<HTMLInputElement>(null);
  const camera = useRef<HTMLInputElement>(null);
  const plan = purpose === "plan";
  function choose(input: HTMLInputElement) {
    const file = input.files?.[0];
    input.value = "";
    if (file && !busy) void upload(file);
  }
  return (
    <fieldset
      className={`picker ${plan ? "py-8" : "py-5"} ${over ? "border-accent" : ""}`}
      onDragOver={(event) => {
        event.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(event) => {
        event.preventDefault();
        setOver(false);
        const file = event.dataTransfer.files[0];
        if (file && !busy) void upload(file);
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
      <p className="caption">
        {plan
          ? "A PDF page, an SVG drawing, a photo of a printed plan or a listing screenshot"
          : "Add a photo of a fixture, a finish or a piece of furniture"}
      </p>
      <input
        hidden
        ref={browse}
        type="file"
        accept={`image/jpeg,image/png,image/webp${plan ? ",application/pdf,.svg,image/svg+xml" : ""}`}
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
      <div className="flex flex-wrap justify-center gap-2">
        <button
          className="small-btn"
          type="button"
          disabled={busy}
          onClick={() => browse.current?.click()}
        >
          <Icon name="file" size={15} /> Choose File
        </button>
        <button
          className="small-btn"
          type="button"
          disabled={busy}
          onClick={() => camera.current?.click()}
        >
          <Icon name="camera" size={15} /> Take Photo
        </button>
      </div>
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
