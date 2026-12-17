import { expect, it, vi } from "vitest";
import { copyScreenshot } from "./screenshotImage";

it.each([
  ["image/jpeg", [255, 216, 255, 224]],
  ["image/png", [137, 80, 78, 71, 13, 10, 26, 10]],
  ["image/webp", [82, 73, 70, 70, 0, 0, 0, 0, 87, 69, 66, 80]],
] as const)("copies a picker file as %s based on its signature", async (type, header) => {
  const bytes = new Uint8Array(header);
  const original = new File([bytes], "screen.PNG", { type: "image/png" });
  const result = await copyScreenshot(original);
  expect(result).not.toBe(original);
  expect(result).toMatchObject({ name: original.name, type });
  expect(new Uint8Array(await result!.arrayBuffer())).toEqual(bytes);
});

it("reports unreadable and unknown file data without attempting OCR", async () => {
  const unknown = new File(["not an image"], "screen.PNG", { type: "image/png" });
  expect(await copyScreenshot(unknown)).toBeNull();
  vi.spyOn(unknown, "arrayBuffer").mockRejectedValueOnce(new DOMException("Unavailable", "NotReadableError"));
  expect(await copyScreenshot(unknown)).toBeNull();
});
