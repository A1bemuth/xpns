import { newInvitation } from "./e2e/new-invitation";
import { expect, test, type Page } from "@playwright/test";

const sample = {
  date: "2021-01-01", amount: 10100, merchant: "REFERENCE ONLY", time: "08:00:00",
};
const history = {
  date: sample.date, amount: sample.amount, category: "cafe", description: "Уже записано",
};

// Only replace the slow OCR boundary for deterministic review/retry tests.
// The real OCR engine has its own browser spec; D1 here is always real and isolated.
async function open(page: Page, payments: typeof sample[]) {
  await page.route("**/src/features/expenses/ocr/index.ts*", (route) => route.fulfill({
    contentType: "application/javascript",
    body: `export async function recognizeBybit(file) {
      if (file.name === 'bad.png') throw new Error('unreadable');
      return { payments: ${JSON.stringify(payments)}, skipped: 0 };
    }`,
  }));
  await page.goto("/");
  await page.getByLabel("Пригласительный код", { exact: true }).fill(await newInvitation());
  await page.getByRole("button", { name: "Создать групповой бюджет" }).click();
  await page.getByRole("button", { name: "Перейти в бюджет" }).click();
  await expect(page.getByRole("button", { name: "Добавить из скриншота" })).toBeVisible();
}
async function addExisting(page: Page, amount = sample.amount) {
  const origin = new URL(page.url()).origin;
  const result = await page.request.post(origin + "/api/expenses", {
    headers: { Origin: origin },
    data: { operationId: "existing-" + amount, ...history, amount },
  });
  expect(result.status()).toBe(201);
}
async function pick(page: Page, name = "test.png") {
  const picker = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Добавить из скриншота" }).click();
  await (await picker).setFiles({ name, mimeType: "image/png", buffer: Buffer.from("mock") });
}
async function list(page: Page) {
  return (await (await page.request.get(new URL("/api/expenses", page.url()).href)).json()).expenses;
}

test("mobile review: full-history matching, unlink, edit, delete and shared atomic save", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 680 });
  await open(page, [
    sample, { ...sample, amount: 20000 }, { ...sample, time: "09:00:00" },
    { ...sample, date: "2021-02-01" }, { ...sample, merchant: "REMOVED", amount: 444 },
  ]);
  await addExisting(page);
  await addExisting(page, 20000);
  await pick(page);
  const rows = page.getByRole("listitem");
  await expect(rows).toHaveCount(5);
  expect(await page.evaluate(() => document.body.scrollWidth)).toBe(320);
  const linked = page.locator(".matched");
  await expect(linked).toHaveCount(2);
  await expect(linked.first()).toContainText("Уже записано");
  await expect(linked.first()).toContainText(sample.merchant);
  await expect(linked.first().getByRole("button")).toHaveCount(1);
  await expect(linked.first().getByRole("textbox")).toHaveCount(0);
  await linked.nth(1).getByRole("button", { name: "Убрать связь" }).click();
  await expect(linked).toHaveCount(1);
  const unlinked = rows.nth(1);
  await expect(unlinked.getByRole("textbox")).toHaveValue("");
  await expect(unlinked.locator("input, select")).toHaveCount(2);
  await unlinked.getByLabel("Название").fill("  Кофе  ");
  await unlinked.getByLabel("Категория").selectOption("cafe");
  await rows.nth(2).getByRole("button", { name: "Редактировать" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.locator("input, select")).toHaveCount(2);
  await dialog.getByLabel("Название").fill("Такси");
  await dialog.getByLabel("Категория").selectOption("transport");
  await dialog.getByRole("button", { name: "Сохранить изменения" }).click();
  await expect(rows.nth(2).getByLabel("Название")).toHaveValue("Такси");
  await rows.nth(3).getByLabel("Название").fill("Другое");
  await rows.last().getByRole("button", { name: "Удалить из списка" }).click();
  await expect(rows).toHaveCount(4);
  await expect(page.locator(".import-total")).toContainText("К добавлению: 3 из 4");
  expect(await list(page)).toHaveLength(2);
  const request = page.waitForRequest("**/api/expenses/import");
  await page.getByRole("button", { name: "Сохранить весь список" }).click();
  const payload = (await request).postDataJSON();
  expect(payload).toEqual({ operationId: expect.any(String), expenses: [
    { date: sample.date, description: "Кофе", amount: 20000, category: "cafe" },
    { date: sample.date, description: "Такси", amount: sample.amount, category: "transport" },
    { date: "2021-02-01", description: "Другое", amount: sample.amount, category: "other" },
  ] });
  await expect(page.locator(".expense-row")).toHaveCount(5);
  expect(await list(page)).toHaveLength(5);
  await pick(page);
  await expect(page.locator(".matched")).toHaveCount(4);
  await rows.last().getByRole("button", { name: "Удалить из списка" }).click();
  await expect(page.getByRole("button", { name: "Сохранить весь список" })).toBeDisabled();
  expect(await list(page)).toHaveLength(5);
});

test("another participant changes matching during review; uncertain save is retried unchanged", async ({ page }) => {
  await open(page, [sample, { ...sample, amount: 12000 }]);
  await pick(page);
  await page.getByRole("textbox").last().fill("Свежие фрукты");
  await addExisting(page);
  const save = page.getByRole("button", { name: "Сохранить весь список" });
  await save.click();
  await expect(page.getByRole("alert")).toContainText("История группы изменилась");
  await expect(page.locator(".matched")).toHaveCount(1);
  expect(await list(page)).toHaveLength(1);
  const bodies: string[] = [];
  await page.route("**/api/expenses/import", async (route) => {
    bodies.push(route.request().postData()!);
    const response = await route.fetch();
    expect(response.status()).toBe(201);
    return bodies.length === 1 ? route.abort() : route.fulfill({ response });
  });
  await save.click();
  const retry = page.getByRole("button", { name: "Повторить отправку" });
  await expect(retry).toBeVisible();
  await expect(page.getByRole("textbox")).toBeDisabled();
  await expect(page.getByRole("button", { name: "Убрать связь" })).toBeDisabled();
  await retry.click();
  await expect(page.locator(".expense-row")).toHaveCount(2);
  expect(bodies).toHaveLength(2);
  expect(bodies[1]).toBe(bodies[0]);
  expect(await list(page)).toHaveLength(2);
});

test("unreadable image and discard never write an expense", async ({ page }) => {
  await open(page, [sample]);
  await pick(page, "bad.png");
  await expect(page.getByRole("alert")).toContainText("Не удалось прочитать");
  await pick(page);
  await page.getByRole("textbox").fill("Черновик");
  await page.getByRole("button", { name: "Назад" }).click();
  await page.getByRole("button", { name: "Закрыть без сохранения" }).click();
  await expect(page.getByRole("button", { name: "Добавить из скриншота" })).toBeVisible();
  expect(await list(page)).toHaveLength(0);
});

test("browser Back during preflight never starts the import after leaving", async ({ page }) => {
  await open(page, [sample]);
  await pick(page);
  const save = page.getByRole("button", { name: "Сохранить весь список" });
  await expect(save).toBeEnabled();
  const waiting = page.waitForRequest("**/api/expenses");
  let resume!: () => void;
  const paused = new Promise<void>((resolve) => { resume = resolve; });
  await page.route("**/api/expenses", async (route) => {
    await paused;
    await route.continue();
  });
  await save.click();
  await waiting;
  await page.goBack();
  await expect(page.getByRole("button", { name: "Добавить из скриншота" })).toBeVisible();
  const finished = page.waitForResponse("**/api/expenses");
  resume();
  await (await finished).finished();
  expect(await list(page)).toHaveLength(0);
});
