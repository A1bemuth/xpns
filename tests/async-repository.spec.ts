import { test, expect } from "@playwright/test";
import type {} from "./fixtures/async-runtime";

test.beforeEach(async ({ page }) => {
  await page.route("**/src/main.tsx*", (route) =>
    route.fulfill({
      contentType: "application/javascript",
      body: 'import "/tests/fixtures/async-runtime.tsx";',
    }),
  );
  await page.goto("/#/history");
  await expect(page.getByRole("status")).toHaveText("Загружаем бюджет…");
});

test("injected async adapter: loading retry, notifications and unsubscribe on catalogue", async ({
  page,
}) => {
  await page.evaluate(() => window.asyncBudget.failLoading());
  await expect(page.getByRole("alert")).toContainText(
    "Не удалось открыть бюджет",
  );
  await page.getByRole("button", { name: "Попробовать снова" }).click();
  await expect(page.getByRole("status")).toHaveText("Загружаем бюджет…");
  await page.evaluate(() => window.asyncBudget.ready());
  await expect(page.getByRole("heading", { name: /^Расходы/ })).toBeVisible();
  await expect
    .poll(() => page.evaluate(() => window.asyncBudget.stats().subscribers))
    .toBe(1);
  await page.evaluate(() => window.asyncBudget.publish());
  await expect(
    page.getByText("Внешнее изменение", { exact: true }),
  ).toBeVisible();
  await page.evaluate(() => {
    window.location.hash = "/catalog";
  });
  await expect(
    page.getByText("Дизайн прототипа", { exact: true }),
  ).toBeVisible();
  await expect
    .poll(() => page.evaluate(() => window.asyncBudget.stats().subscribers))
    .toBe(0);
  expect(
    await page.evaluate(() => localStorage.getItem("vmeste.budget.v1")),
  ).toBeNull();
});

test("delayed failed save preserves fields, retry is single, stale read cannot roll back success", async ({
  page,
}) => {
  await page.evaluate(() => window.asyncBudget.ready());
  await page
    .getByRole("button", { name: "Добавить расход", exact: true })
    .click();
  for (const key of ["1", "000", "000"])
    await page.getByRole("button", { name: key, exact: true }).click();
  await page.getByRole("button", { name: "Далее" }).click();
  await page
    .getByLabel("Описание", { exact: false })
    .fill("Асинхронный расход");
  await page.getByRole("button", { name: "Далее" }).click();
  await page.getByRole("button", { name: "Кафе", exact: true }).click();
  await page
    .getByRole("button", { name: "Сохранить расход", exact: true })
    .click();
  await expect(page.getByRole("button", { name: "Сохраняем…" })).toBeDisabled();
  expect(await page.evaluate(() => window.asyncBudget.stats().saveCalls)).toBe(
    1,
  );
  await page.evaluate(() => window.asyncBudget.failSave());
  await expect(page.getByRole("alert")).toContainText("Ваши поля сохранены");
  await expect(page.locator(".expense-preview")).toContainText(
    "Асинхронный расход",
  );
  await expect(page.locator(".expense-preview")).toContainText("1 000 000");
  await page.getByRole("button", { name: "Попробовать снова" }).click();
  await expect(page.getByRole("button", { name: "Сохраняем…" })).toBeDisabled();
  await page.evaluate(() => window.asyncBudget.beginStaleRead());
  await page.evaluate(() => window.asyncBudget.save());
  await expect(page.locator(".highlighted")).toContainText(
    "Асинхронный расход",
  );
  await page.evaluate(() => window.asyncBudget.finishStaleRead());
  await expect(page.locator(".highlighted")).toContainText("1 000 000");
  expect(await page.evaluate(() => window.asyncBudget.stats().saveCalls)).toBe(
    2,
  );
  expect(
    await page.evaluate(() => localStorage.getItem("vmeste.budget.v1")),
  ).toBeNull();
});

test("async adapter conflict preserves edits and supports saving a separate expense", async ({
  page,
}) => {
  await page.evaluate(() => window.asyncBudget.ready());
  await page.locator(".expense-row").first().click();
  await page
    .getByRole("button", { name: "Редактировать", exact: true })
    .click();
  await page.getByLabel("Описание", { exact: false }).fill("Моя версия");
  await page.getByRole("button", { name: "Сохранить изменения" }).click();
  await page.evaluate(() => window.asyncBudget.conflict());
  await expect(
    page.getByRole("heading", { name: "Расход уже изменился" }),
  ).toBeVisible();
  await expect(page.getByLabel("Описание", { exact: false })).toHaveValue(
    "Моя версия",
  );
  await page
    .getByRole("button", { name: "Сохранить мои поля как новый расход" })
    .click();
  await page.evaluate(() => window.asyncBudget.save());
  await expect(page.locator(".highlighted")).toContainText("Моя версия");
  expect(await page.evaluate(() => window.asyncBudget.stats().saveCalls)).toBe(
    2,
  );
});
