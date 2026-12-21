import { AnnotationMode, GlobalWorkerOptions, getDocument } from "pdfjs-dist";

// Bundle the worker with Chisel. Only the flattened page reaches upload.
GlobalWorkerOptions.workerSrc = new URL(
  "pdfjs-dist/build/pdf.worker.min.mjs",
  import.meta.url
).href;

export async function renderPlan(file: File): Promise<Blob> {
  if (file.size > 12 * 1024 * 1024) throw new Error("Choose a PDF under 12 MiB.");
  const task = getDocument({
    data: new Uint8Array(await file.arrayBuffer()),
    stopAtErrors: true,
    useWorkerFetch: false,
    useWasm: false,
    enableXfa: false,
    isOffscreenCanvasSupported: false,
    maxImageSize: 16_000_000,
    canvasMaxAreaInBytes: 64 * 1024 * 1024,
  });
  const canvas = document.createElement("canvas");
  const timer = window.setTimeout(() => void task.destroy(), 20_000);
  try {
    const pdf = await task.promise;
    if (pdf.numPages !== 1) throw new Error("Choose a single page.");
    const page = await pdf.getPage(1);
    const { width, height } = page.getViewport({ scale: 1 });
    const scale = 2800 / Math.max(width, height);
    if (!Number.isFinite(scale) || Math.min(width, height) * scale < 280)
      throw new Error("Unsupported page size.");
    const viewport = page.getViewport({ scale });
    canvas.width = Math.ceil(viewport.width);
    canvas.height = Math.ceil(viewport.height);
    await page.render({
      canvas,
      viewport,
      background: "white",
      annotationMode: AnnotationMode.DISABLE,
    }).promise;
    return await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob(
        (image) => (image ? resolve(image) : reject(new Error("Page conversion failed."))),
        "image/jpeg",
        0.94
      )
    );
  } catch {
    throw new Error("Choose an unlocked, single-page floor plan PDF or a screenshot.");
  } finally {
    window.clearTimeout(timer);
    canvas.width = canvas.height = 0;
    await task.destroy();
  }
}
