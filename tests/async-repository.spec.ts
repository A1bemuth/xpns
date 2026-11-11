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
    await page.evaluate(() => localStorage.getItem("xpns.budget.v1")),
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
    await page.evaluate(() => localStorage.getItem("xpns.budget.v1")),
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
  await page.evaluate(() => window.asyncBudget.loseResponse());
  await expect(page.getByLabel("Описание", { exact: false })).toBeDisabled();
  await expect(page.getByLabel("Сумма, ₫", { exact: true })).toBeDisabled();
  await expect(page.locator(".edit-select")).toHaveCount(2);
  for (const button of await page.locator(".edit-select").all()) await expect(button).toBeDisabled();
  await page.getByRole("button", { name: "Попробовать снова" }).click();
  await page.evaluate(() => window.asyncBudget.save());
  await expect(page.locator(".highlighted")).toContainText("Моя версия");
  const { calls } = await page.evaluate(() => window.asyncBudget.stats());
  expect(calls).toHaveLength(3);
  expect(calls[0].original).toBeDefined();
  expect(calls[0].operationId).toBeUndefined();
  expect(calls[1].original).toBeUndefined();
  expect(calls[2]).toEqual(calls[1]);
});

async function newExpense(page: import("@playwright/test").Page) {
  await page.getByRole("button", { name: "Добавить расход", exact: true }).click();
  await page.getByRole("button", { name: "1", exact: true }).click();
  await page.getByRole("button", { name: "Далее" }).click();
  await page.getByLabel("Описание", { exact: false }).fill("Повторяемые поля");
  await page.getByRole("button", { name: "Далее" }).click();
  await page.getByRole("button", { name: "Кафе", exact: true }).click();
}

test("lost response: frozen fields, same operation, one expense, fresh key after success", async ({ page }) => {
  await page.evaluate(() => window.asyncBudget.ready());
  await newExpense(page);
  await page.getByRole("button", { name: "Сохранить расход", exact: true }).evaluate((button: HTMLButtonElement) => {
    button.click(); button.click();
  });
  expect((await page.evaluate(() => window.asyncBudget.stats())).saveCalls).toBe(1);
  await page.evaluate(() => window.asyncBudget.loseResponse());
  await expect(page.getByRole("alert")).toContainText("без создания дубля");
  await expect(page.locator('input[type="date"]')).toBeDisabled();
  await page.evaluate(() => { location.hash = "/add/amount"; });
  await expect(page.getByRole("button", { name: "2", exact: true })).toBeDisabled();
  await page.keyboard.press("2");
  await expect(page.getByLabel("Сумма расхода")).toHaveText("1");
  await page.getByRole("button", { name: "Далее" }).click();
  await expect(page.getByLabel("Описание", { exact: false })).toBeDisabled();
  await page.getByRole("button", { name: "Далее" }).click();
  await expect(page.getByRole("button", { name: "Кафе", exact: true })).toBeDisabled();
  await page.getByRole("button", { name: "Далее" }).click();
  await page.getByRole("button", { name: "Попробовать снова" }).click();
  await page.evaluate(() => window.asyncBudget.save());
  await expect(page.locator(".highlighted")).toContainText("Повторяемые поля");
  const first = await page.evaluate(() => window.asyncBudget.stats());
  expect(first.calls[0]).toEqual(first.calls[1]);
  expect(first.calls[0].operationId).toMatch(/^[\da-f-]{36}$/);
  expect(first.expenses.filter(e => e.description === "Повторяемые поля")).toHaveLength(1);
  await newExpense(page);
  await page.getByRole("button", { name: "Сохранить расход", exact: true }).click();
  const next = await page.evaluate(() => window.asyncBudget.stats());
  expect(next.calls[2].draft).toEqual(first.calls[0].draft);
  expect(next.calls[2].operationId).not.toBe(first.calls[0].operationId);
});

for (const status of [400, 401, 403, 404, 429]) {
  test(`explicit API rejection ${status} unlocks fields and permits a new key`, async ({ page }) => {
    await page.evaluate(() => window.asyncBudget.ready());
    await newExpense(page);
    await page.getByRole("button", { name: "Сохранить расход", exact: true }).click();
    await page.evaluate(status => window.asyncBudget.rejectSave(status), status);
    await expect(page.locator('input[type="date"]')).toBeEnabled();
    await page.getByRole("button", { name: "Попробовать снова" }).click();
    const { calls } = await page.evaluate(() => window.asyncBudget.stats());
    expect(calls[1].operationId).not.toBe(calls[0].operationId);
  });
}

test("operation conflict requires discard; new draft gets a new key", async ({ page }) => {
  await page.evaluate(() => window.asyncBudget.ready());
  await newExpense(page);
  await page.getByRole("button", { name: "Сохранить расход", exact: true }).click();
  await page.evaluate(() => window.asyncBudget.rejectSave(409));
  await expect(page.getByRole("alert")).toContainText("Конфликт операции");
  await expect(page.getByRole("button", { name: "Попробовать снова" })).toBeDisabled();
  await page.getByRole("button", { name: "Закрыть добавление", exact: true }).click();
  await expect(page.getByRole("dialog")).toContainText("Отказ от черновика не удаляет");
  await page.getByRole("button", { name: "Закрыть без сохранения" }).click();
  await newExpense(page);
  await page.getByRole("button", { name: "Сохранить расход", exact: true }).click();
  const { calls } = await page.evaluate(() => window.asyncBudget.stats());
  expect(calls[1].operationId).not.toBe(calls[0].operationId);
});

test("confirmed save with refresh failure uses snapshot without resurrecting expense", async ({ page }) => {
  await page.evaluate(() => window.asyncBudget.ready());
  await newExpense(page);
  await page.getByRole("button", { name: "Сохранить расход", exact: true }).click();
  await page.evaluate(() => window.asyncBudget.refreshFailure());
  await expect(page.getByRole("heading", { name: /^Расходы/ })).toBeVisible();
  await expect(page.locator(".expense-row").filter({ hasText: "Повторяемые поля" })).toHaveCount(0);
  await newExpense(page);
  await expect(page.getByRole("button", { name: "Сохранить расход", exact: true })).toBeEnabled();
});

test("late save cannot redirect after leaving scenario", async ({ page }) => {
  await page.evaluate(() => window.asyncBudget.ready());
  await newExpense(page);
  await page.getByRole("button", { name: "Сохранить расход", exact: true }).click();
  await page.evaluate(() => { location.hash = "/summary"; });
  await expect(page).toHaveURL(/summary/);
  await page.evaluate(() => window.asyncBudget.save());
  await expect(page.locator("main > fieldset")).toBeEnabled();
  await expect(page).toHaveURL(/summary/);
});

for (const error of ["invalidResponse", "server", "failSave"] as const) {
  test(`uncertain ${error} preserves key`, async ({ page }) => {
    await page.evaluate(() => window.asyncBudget.ready());
    await newExpense(page);
    await page.getByRole("button", { name: "Сохранить расход", exact: true }).click();
    await page.evaluate(error => {
      if (error === "server") window.asyncBudget.rejectSave(503);
      else window.asyncBudget[error]();
    }, error);
    await expect(page.getByRole("alert")).toContainText("без создания дубля");
    await page.getByRole("button", { name: "Попробовать снова" }).click();
    const { calls } = await page.evaluate(() => window.asyncBudget.stats());
    expect(calls[1]).toEqual(calls[0]);
  });
}

test("pending save blocks closing; unfinished operation requires discard before another draft", async ({ page }) => {
  await page.evaluate(() => window.asyncBudget.ready());
  await newExpense(page);
  await page.getByRole("button", { name: "Сохранить расход", exact: true }).click();
  await expect(page.getByRole("button", { name: "Закрыть добавление", exact: true })).toBeDisabled();
  await page.evaluate(() => window.asyncBudget.loseResponse());
  await expect(page.getByRole("alert")).toContainText("без создания дубля");
  await page.evaluate(() => { location.hash = "/history"; });
  await page.getByRole("button", { name: "Добавить расход", exact: true }).click();
  await expect(page.getByRole("dialog")).toContainText("Отказ от черновика не удаляет");
  await page.getByRole("button", { name: "Закрыть без сохранения" }).click();
  await newExpense(page);
  await page.getByRole("button", { name: "Сохранить расход", exact: true }).click();
  const { calls } = await page.evaluate(() => window.asyncBudget.stats());
  expect(calls[1].operationId).not.toBe(calls[0].operationId);
});

test("unmounted editor ignores delayed success", async ({ page }) => {
  await page.evaluate(() => window.asyncBudget.ready());
  await newExpense(page);
  await page.getByRole("button", { name: "Сохранить расход", exact: true }).click();
  await page.evaluate(() => { location.hash = "/catalog"; });
  await expect(page.getByText("Дизайн прототипа", { exact: true })).toBeVisible();
  await page.evaluate(() => window.asyncBudget.save());
  await expect(page).toHaveURL(/catalog/);
  await expect(page.getByText("Дизайн прототипа", { exact: true })).toBeVisible();
});
