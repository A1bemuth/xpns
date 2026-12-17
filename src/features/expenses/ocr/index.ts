/// <reference types="vite/client" />
import { createWorker, OEM, PSM, type Worker } from "tesseract.js";
import workerPath from "tesseract.js/dist/worker.min.js?url";
import corePath from "tesseract.js-core/tesseract-core-lstm.wasm.js?url";
import modelUrl from "@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz?url";
import { ScreenshotImageError } from "../screenshotImage";
import { locateRows, type Row } from "./layout";
import { parsePayment, type Payment } from "./parse";

export type { Payment };
export type RecognitionOptions = {
  signal?: AbortSignal;
  onProgress?: (fraction: number) => void;
};

function canvas(width: number, height: number) {
  const element = document.createElement("canvas");
  element.width = width;
  element.height = height;
  const ctx = element.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new Error("Не удалось прочитать изображение.");
  return ctx;
}

// Build one compact page per column instead of running OCR on the whole
// screen. Each row has a fixed slot, so a missed line can't shift later rows.
async function readColumn(
  worker: Worker,
  source: HTMLCanvasElement,
  rows: Row[],
  key: keyof Row,
) {
  const pitch = Math.max(...rows.map((row) => row.amount.height)) + 14;
  const width = Math.max(...rows.map((row) => row[key].width)) + 20;
  const page = canvas(width, pitch * rows.length);
  page.fillStyle = "white";
  page.fillRect(0, 0, width, page.canvas.height);
  rows.forEach((row, i) => {
    const { x, y, width: w, height: h } = row[key];
    page.drawImage(source, x, y, w, h, 10, i * pitch + 6, w, h);
  });
  if (key === "timestamp") {
    // Enhance the faint grey date line independently of the black text.
    const pixels = page.getImageData(0, 0, width, page.canvas.height);
    const data = pixels.data;
    for (let i = 0; i < data.length; i += 4)
      data[i] = data[i + 1] = data[i + 2] = (data[i] - 165) * 2.85;
    page.putImageData(pixels, 0, 0);
  }

  const { data } = await worker.recognize(page.canvas, {}, { blocks: true });
  const result = rows.map(() => "");
  for (const block of data.blocks ?? []) {
    for (const paragraph of block.paragraphs) {
      for (const line of paragraph.lines) {
        const i = Math.floor(line.bbox.y0 / pitch);
        if (line.bbox.y1 > (i + 1) * pitch) continue;
        if (key === "amount" && line.confidence < 75) continue;
        result[i] += line.text.trim() + " ";
      }
    }
  }
  return result;
}

// Tesseract may call errorHandler without settling createWorker (e.g. a
// missing language file). Bound startup/recognition and terminate late workers.
async function withWorker<T>(signal: AbortSignal | undefined, run: (worker: Worker) => Promise<T>) {
  let worker: Worker | undefined;
  let stop!: (reason: unknown) => void;
  const interrupted = new Promise<never>((_, reject) => { stop = reject; });
  const abort = () => stop(signal?.reason);
  signal?.addEventListener("abort", abort, { once: true });
  const timeout = setTimeout(() => stop(new Error("Распознавание заняло слишком много времени.")), 90_000);

  // All three paths must be explicit: Tesseract defaults to a third-party CDN.
  const loading = createWorker("eng", OEM.LSTM_ONLY, {
    workerPath, corePath,
    langPath: modelUrl.slice(0, modelUrl.lastIndexOf("/")),
    workerBlobURL: false,
    cacheMethod: "none",
    errorHandler: stop,
  });
  try {
    worker = await Promise.race([loading, interrupted]);
    return await Promise.race([run(worker), interrupted]);
  } finally {
    clearTimeout(timeout);
    signal?.removeEventListener("abort", abort);
    if (worker) await worker.terminate();
    else void loading.then((late) => late.terminate(), () => {});
  }
}

function drawScreenshot(
  drawable: CanvasImageSource, width: number, height: number, signal?: AbortSignal,
) {
  signal?.throwIfAborted();
  if (width * height > 20_000_000)
    throw new ScreenshotImageError("Слишком большое изображение. Выберите обычный скриншот.");
  if (!width || !height) throw new ScreenshotImageError();
  const ctx = canvas(width, height);
  ctx.drawImage(drawable, 0, 0);
  return ctx;
}

async function screenshotCanvas(file: Blob, signal?: AbortSignal) {
  // The bitmap API can reject a file that the browser's image element can
  // still load. The blob URL stays local and is released on every outcome.
  const bitmap = typeof createImageBitmap === "function"
    ? await createImageBitmap(file).catch(() => undefined) : undefined;
  if (bitmap) {
    try {
      return drawScreenshot(bitmap, bitmap.width, bitmap.height, signal);
    } finally {
      bitmap.close();
    }
  }

  signal?.throwIfAborted();
  const url = URL.createObjectURL(file);
  const img = new Image();
  let abort = () => {};
  try {
    await new Promise<void>((resolve, reject) => {
      abort = () => reject(signal?.reason);
      signal?.addEventListener("abort", abort, { once: true });
      img.onload = () => resolve();
      img.onerror = () => reject(new ScreenshotImageError());
      img.src = url;
    });
    return drawScreenshot(img, img.naturalWidth, img.naturalHeight, signal);
  } finally {
    signal?.removeEventListener("abort", abort);
    img.onload = img.onerror = null;
    img.removeAttribute("src");
    URL.revokeObjectURL(url);
  }
}

export async function recognizeBybit(
  file: File,
  { signal, onProgress }: RecognitionOptions = {},
): Promise<{ payments: Payment[]; skipped: number }> {
  signal?.throwIfAborted();
  const source = await screenshotCanvas(file, signal);
  signal?.throwIfAborted();
  const { width, height } = source.canvas;
  const { rows, skipped } = locateRows(source.getImageData(0, 0, width, height));
  if (!rows.length) return { payments: [], skipped };

  onProgress?.(0.05);
  return withWorker(signal, async (worker) => {
    signal?.throwIfAborted();
    await worker.setParameters({ tessedit_pageseg_mode: PSM.SINGLE_BLOCK });
    onProgress?.(0.25);
    const amounts = await readColumn(worker, source.canvas, rows, "amount");
    signal?.throwIfAborted();
    onProgress?.(0.5);
    const dates = await readColumn(worker, source.canvas, rows, "timestamp");
    signal?.throwIfAborted();
    onProgress?.(0.75);
    const names = await readColumn(worker, source.canvas, rows, "merchant");
    signal?.throwIfAborted();
    const payments = rows
      .map((_, i) => parsePayment(amounts[i], dates[i], names[i]))
      .filter((p) => p !== null);
    onProgress?.(1);
    return { payments, skipped: skipped + rows.length - payments.length };
  });
}
