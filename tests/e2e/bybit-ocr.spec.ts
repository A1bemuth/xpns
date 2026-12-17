import { newInvitation } from "./new-invitation";
import { expect, test } from "@playwright/test";

for (const fromPhotos of [false, true]) {
test(fromPhotos ? "Bybit: JPEG from Photos with PNG metadata and bitmap decoder rejection"
  : "Bybit: the actual picker and local worker read only complete, successful VND payments", async ({ page }) => {
  test.setTimeout(60_000);
  if (fromPhotos) {
    await page.addInitScript(() => {
      const read = File.prototype.arrayBuffer;
      File.prototype.arrayBuffer = function () {
        const input = document.querySelector<HTMLInputElement>('input[type="file"]');
        if (input?.files?.[0] !== this) return Promise.reject(new Error("Picker no longer holds the photo"));
        return read.call(this);
      };
      window.createImageBitmap = async (input) => {
        if (input instanceof Blob) document.documentElement.dataset.ocrMime = input.type;
        throw new DOMException("Test decoder failure", "InvalidStateError");
      };
    });
  }
  await page.goto("/");
  await page.getByLabel("Пригласительный код", { exact: true }).fill(await newInvitation());
  await page.getByRole("button", { name: "Создать групповой бюджет" }).click();
  await page.getByRole("button", { name: "Перейти в бюджет" }).click();
  const picker = page.getByRole("button", { name: "Добавить из скриншота" });
  await expect(picker).toBeEnabled();
  const manual = page.getByRole("button", { name: "Добавить расход", exact: true });
  const camera = await picker.boundingBox();
  const plus = await manual.boundingBox();
  expect(camera && plus).toBeTruthy();
  expect(camera!.y + camera!.height).toBeLessThan(plus!.y);
  expect(camera!.x + camera!.width / 2).toBeCloseTo(plus!.x + plus!.width / 2, 1);


  // Use bundled fonts and a synthetic phone screenshot, never real payment data.
  const image = await page.evaluate(async (jpeg) => {
    const canvas = document.createElement("canvas");
    canvas.width = 960;
    canvas.height = 850;
    const ctx = canvas.getContext("2d")!;
    ctx.fillStyle = "white";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    await document.fonts.load("500 30px Manrope", "TEST 123");
    await document.fonts.load("400 25px Manrope", "Успешно 123");
    function row(y: number, time: string, success = true) {
      ctx.font = "500 30px Manrope";
      ctx.fillStyle = "#18181b";
      ctx.textAlign = "left";
      ctx.fillText("TEST SHOP", 36, y);
      ctx.textAlign = "right";
      ctx.fillText("72,500.00 VND", 922, y);
      ctx.font = "400 25px Manrope";
      ctx.fillStyle = success ? "#00be70" : "#ff3c49";
      ctx.fillText(success ? "• Успешно" : "• Истёк срок", 922, y + 40);
      ctx.fillStyle = "#a0a4ab";
      ctx.textAlign = "left";
      ctx.fillText("Оплата по QR-коду 2025-03-15 " + time, 36, y + 44);
    }
    row(230, "19:21:34");
    row(365, "19:21:20", false);
    row(500, "19:20:51");
    row(847, "19:20:20"); // cropped before status
    return canvas.toDataURL(jpeg ? "image/jpeg" : "image/png", 0.94).split(",")[1];
  }, fromPhotos);

  const origin = new URL(page.url()).origin;
  const unexpected: string[] = [];
  page.on("request", (request) => {
    if (request.method() !== "GET" || new URL(request.url()).origin !== origin)
      unexpected.push(request.url());
  });
  async function choose() {
    const choosing = page.waitForEvent("filechooser");
    await picker.click();
    await (await choosing).setFiles({
      name: "test.png",
      mimeType: "image/png",
      buffer: Buffer.from(image, "base64"),
    });
  }
  // A failed first load must not leave the picker stuck on a progress bar.
  if (!fromPhotos) {
    await page.route("**/eng.traineddata.gz", (route) =>
      route.fulfill({ status: 503, body: "unavailable" }), { times: 1 });
    await choose();
    await expect(page.getByRole("alert")).toContainText("Не удалось запустить распознавание", { timeout: 10_000 });
  }
  await choose();
  const rows = page.locator(".import-card");
  await expect(rows).toHaveCount(2, { timeout: 20_000 });
  await expect(rows.locator("h2")).toHaveText(["72 500 ₫", "72 500 ₫"]);
  await expect(rows.first()).toContainText("TEST SHOP");
  await expect(rows.first().locator("time")).toHaveAttribute("datetime", "2025-03-15T19:21:34");
  await expect(rows.last().locator("time")).toHaveAttribute("datetime", "2025-03-15T19:20:51");
  if (fromPhotos) await expect(page.locator("html")).toHaveAttribute("data-ocr-mime", "image/jpeg");
  expect(unexpected).toEqual([]);
});
}
