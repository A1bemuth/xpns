export class ScreenshotImageError extends Error {}

export async function copyScreenshot(file: File): Promise<File | null> {
  try {
    const bytes = await file.arrayBuffer();
    const header = new Uint8Array(bytes, 0, Math.min(12, bytes.byteLength));
    const at = (offset: number, signature: number[]) =>
      signature.every((byte, i) => header[offset + i] === byte);
    // Photos can supply JPEG bytes with a PNG name/MIME, or omit the MIME.
    const type = at(0, [0xff, 0xd8, 0xff]) ? "image/jpeg"
      : at(0, [137, 80, 78, 71, 13, 10, 26, 10]) ? "image/png"
      : at(0, [82, 73, 70, 70]) && at(8, [87, 69, 66, 80]) ? "image/webp"
      : "";
    return type ? new File([bytes], file.name, { type }) : null;
  } catch {
    return null;
  }
}
