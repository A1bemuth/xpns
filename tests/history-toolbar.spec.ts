import { expect, test, type Locator, type Page } from "@playwright/test";
import { newInvitation } from "./e2e/new-invitation";

test.use({ viewport: { width: 320, height: 700 }, hasTouch: true });

async function expectOneRow(page: Page, filter: Locator, refresh: Locator) {
  await expect(filter).toBeVisible();
  await expect(refresh).toBeVisible();
  const a = (await filter.boundingBox())!;
  const b = (await refresh.boundingBox())!;
  const centerDistance = Math.abs(a.y + a.height / 2 - b.y - b.height / 2);
  expect(centerDistance, "vertical distance between category and refresh centers").toBeLessThan(1);
  expect(a.x + a.width).toBeLessThan(b.x);
  expect(a.x).toBeGreaterThanOrEqual(0);
  expect(b.x + b.width).toBeLessThanOrEqual(320);
  for (const { width, height } of [a, b]) {
    expect(width).toBeGreaterThanOrEqual(48);
    expect(height).toBeGreaterThanOrEqual(48);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
}

test("category and refresh share one tappable row on a narrow history screen", async ({ page }) => {
  await page.goto("/");
  await page.getByLabel("Пригласительный код", { exact: true }).fill(await newInvitation());
  await page.getByRole("button", { name: "Создать групповой бюджет" }).tap();
  await page.getByRole("button", { name: "Перейти в бюджет" }).tap();
  await page.evaluate(() => document.fonts.ready.then(() => undefined));

  const refresh = page.getByRole("button", { name: "Обновить", exact: true });
  const allCategories = page.getByRole("button", { name: "Все категории", exact: true });
  await expectOneRow(page, allCategories, refresh);

  await allCategories.tap();
  await page.getByRole("dialog").getByRole("button", { name: "Развлечения", exact: true }).tap();
  const selection = page.getByRole("button", { name: "Развлечения", exact: true });
  await expectOneRow(page, selection, refresh);

  const refreshing = page.waitForResponse((response) =>
    response.url().endsWith("/api/expenses") && response.request().method() === "GET");
  await refresh.tap();
  expect((await refreshing).status()).toBe(200);
  await expectOneRow(page, selection, refresh);

  // Stress the same layout with a longer label than today's built-in categories.
  const longName = "Очень длинное название категории расходов";
  const label = selection.locator(".filter-chip-label");
  await label.evaluate((element, value) => { element.textContent = value; }, longName);
  const longSelection = page.getByRole("button", { name: longName, exact: true });
  await expectOneRow(page, longSelection, refresh);
  await expect(longSelection.locator(".filter-chip-label")).toHaveCSS("text-overflow", "ellipsis");
  expect(await longSelection.locator(".filter-chip-label").evaluate((element) =>
    element.scrollWidth > element.clientWidth)).toBe(true);
});
