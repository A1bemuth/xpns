import { newInvitation } from "./e2e/new-invitation";
import { test as base, expect, type Page } from "@playwright/test";
import { today } from "../src/model";
import { expireSession } from "./e2e/expire-session";

// Every participant has independent cookies/storage; every test creates new groups.
const test = base.extend<{ second: Page; third: Page }>({
  second: async ({ browser }, use) => {
    const context = await browser.newContext();
    try { await use(await context.newPage()); } finally { await context.close(); }
  },
  third: async ({ browser }, use) => {
    const context = await browser.newContext();
    try { await use(await context.newPage()); } finally { await context.close(); }
  },
});
async function create(page: Page, origin: string) {
  // Each independent registration models a different visitor at the local edge.
  await page.context().setExtraHTTPHeaders({ "CF-Connecting-IP": "2001:db8:" + crypto.randomUUID().replace(/-/g, "").match(/.{4}/g)!.slice(0, 6).join(":") });
  await page.goto(origin);
  await page.getByLabel("Пригласительный код", { exact: true }).fill(await newInvitation());
  await page.getByRole("button", { name: "Создать групповой бюджет" }).click();
  await expect(page.locator(".group-code")).toHaveText(/^XPNS-(?:[0-9A-F]{4}-){7}[0-9A-F]{4}$/);
  const code = (await page.locator(".group-code").innerText()).trim();
  await page.getByRole("button", { name: "Перейти в бюджет" }).click();
  await expect(page.getByRole("heading", { name: /^Расходы/ })).toBeVisible();
  await expect(page.locator(".expense-row")).toHaveCount(0);
  return code;
}
async function login(page: Page, origin: string, code: string) {
  await page.goto(origin);
  await page.getByRole("button", { name: "Войти по коду" }).click();
  await page.getByLabel("Код группы", { exact: true }).fill(code);
  await page.getByRole("button", { name: "Войти в бюджет" }).click();
  await expect(page.getByRole("heading", { name: /^Расходы/ })).toBeVisible();
}
async function logout(page: Page) {
  await page.getByRole("button", { name: "Открыть меню группы" }).click();
  await page.getByRole("button", { name: "Выйти из бюджета", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Выйти из бюджета", exact: true }).click();
  await expect(page.getByRole("button", { name: "Войти по коду" })).toBeVisible();
}
async function draft(page: Page, description = "Покупка", digit = "5", category = "Продукты", date = today()) {
  await page.getByRole("button", { name: "Добавить расход", exact: true }).click();
  await page.getByRole("button", { name: digit, exact: true }).click();
  await page.getByRole("button", { name: "000", exact: true }).click();
  await page.getByRole("button", { name: "Далее" }).click();
  await page.getByLabel("Описание", { exact: false }).fill(description);
  await page.getByRole("button", { name: "Далее" }).click();
  await page.getByRole("button", { name: category, exact: true }).click();
  await page.getByLabel("Или выберите в календаре").fill(date);
}
async function add(page: Page, description = "Покупка", digit = "5", category = "Продукты", date = today()) {
  await draft(page, description, digit, category, date);
  await page.getByRole("button", { name: "Сохранить расход", exact: true }).click();
  await expect(page.locator(".highlighted")).toContainText(description);
}
async function edit(page: Page) {
  await page.locator(".expense-row").click();
  await page.getByRole("button", { name: "Редактировать", exact: true }).click();
}
async function remove(page: Page) {
  await page.getByRole("button", { name: "Удалить расход", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Удалить расход", exact: true }).click();
}
async function refresh(page: Page) {
  const response = page.waitForResponse(r => r.url().endsWith("/api/expenses") && r.request().method() === "GET");
  await page.getByRole("button", { name: "Обновить", exact: true }).click();
  expect((await response).status()).toBe(200);
  await expect(page.getByRole("button", { name: "Обновить", exact: true })).toBeEnabled();
}
async function returnToTab(page: Page) {
  const response = page.waitForResponse(r => r.url().endsWith("/api/expenses") && r.request().method() === "GET");
  // Chromium headless does not reliably change visibility when switching pages.
  // Exercise the browser event handler; the resulting GET still reaches real D1.
  await page.evaluate(() => {
    for (const value of ["hidden", "visible"]) {
      Object.defineProperty(document, "visibilityState", { configurable: true, value });
      document.dispatchEvent(new Event("visibilitychange"));
    }
  });
  expect((await response).status()).toBe(200);
}
async function expenses(page: Page) {
  const response = await page.context().request.get(new URL("/api/expenses", page.url()).href);
  expect(response.status()).toBe(200);
  return (await response.json()).expenses as { id: string; description: string; amount: number; version: number }[];
}
async function total(page: Page, selector: string, value: string) {
  await expect(page.locator(selector)).toHaveText(new RegExp(value.split("").join("\\s*") + "\\s*₫"));
}

test("real D1: participants, CRUD, reload, filters, totals and group isolation", async ({ page, second, third, baseURL }) => {
  const code = await create(page, baseURL!);
  await login(second, baseURL!, code);
  await create(third, baseURL!);
  await add(page, "Продукты сегодня");
  await add(page, "Кафе сегодня", "3", "Кафе");
  await add(page, "Старый расход", "2", "Продукты", "2000-01-02");
  await page.reload();
  await expect(page.locator(".expense-row")).toHaveCount(2);
  await total(page, ".balance-amount", "8000");
  await page.getByRole("button", { name: "Итоги", exact: false }).click();
  await total(page, ".summary-total strong", "8000");
  await page.locator(".summary-row").filter({ hasText: "Продукты" }).click();
  await expect(page.locator(".expense-row")).toHaveCount(1);
  await total(page, ".balance-amount", "5000");
  await page.locator(".period-button").click();
  await page.getByRole("button", { name: "Свой диапазон" }).click();
  await page.getByLabel("С", { exact: true }).fill("2000-01-01");
  await page.getByLabel("По", { exact: true }).fill("2000-01-03");
  await page.getByRole("button", { name: "Показать расходы" }).click();
  await expect(page.locator(".expense-row")).toContainText("Старый расход");
  await total(page, ".balance-amount", "2000");
  await edit(page);
  await page.getByLabel("Описание", { exact: false }).fill("Исправлено");
  await page.getByLabel("Сумма, ₫", { exact: true }).fill("7000");
  await page.getByRole("button", { name: "Сохранить изменения" }).click();
  await total(page, ".balance-amount", "7000");
  await page.reload();
  expect(await expenses(page)).toEqual(expect.arrayContaining([expect.objectContaining({ description: "Исправлено", amount: 7000 })]));
  await refresh(second);
  await expect(second.locator(".expense-row")).toHaveCount(2);
  await second.locator(".expense-row").filter({ hasText: "Кафе сегодня" }).click();
  await remove(second);
  await expect(second.locator(".expense-row")).toHaveCount(1);
  await refresh(page);
  await expect(page.locator(".expense-row").filter({ hasText: "Кафе сегодня" })).toHaveCount(0);
  expect(await expenses(third)).toEqual([]);
  const id = (await expenses(page))[0].id;
  const foreign = baseURL + "/api/expenses/" + id;
  const headers = { Origin: baseURL! };
  expect((await third.context().request.put(foreign, { headers, data: {
    amount: 1, description: "Чужая правка", category: "other", date: today(), version: 1,
  } })).status()).toBe(404);
  expect((await third.context().request.delete(foreign, { headers, data: { version: 1 } })).status()).toBe(404);
  expect(await expenses(page)).toHaveLength(2);
  await refresh(third);
  await expect(third.locator(".expense-row")).toHaveCount(0);
});

test("real D1: manual and visibility refresh preserve an unfinished draft", async ({ page, second, baseURL }) => {
  await login(second, baseURL!, await create(page, baseURL!));
  await add(second, "От второго");
  await expect(page.locator(".expense-row")).toHaveCount(0);
  await refresh(page);
  await expect(page.locator(".expense-row")).toContainText("От второго");
  await draft(page, "Мой черновик");
  const url = page.url();
  await edit(second);
  await second.getByLabel("Описание", { exact: false }).fill("Изменено вторым");
  await second.getByRole("button", { name: "Сохранить изменения" }).click();
  await expect(second.locator(".expense-row")).toContainText("Изменено вторым");
  await returnToTab(page);
  await expect(page).toHaveURL(url);
  await page.getByRole("button", { name: "Сохранить расход", exact: true }).click();
  await expect(page.locator(".expense-row")).toHaveCount(2);
  await expect(page.locator(".expense-row").filter({ hasText: "Мой черновик" })).toBeVisible();
  await expect(page.locator(".expense-row").filter({ hasText: "Изменено вторым" })).toBeVisible();
});

test("real D1: logout, re-entry, change group and expire only the active session", async ({ page, second, baseURL }) => {
  const code = await create(page, baseURL!);
  await add(page, "Старая история");
  await logout(page);
  await login(page, baseURL!, code);
  await expect(page.locator(".expense-row")).toContainText("Старая история");
  const otherCode = await create(second, baseURL!);
  await logout(page);
  await login(page, baseURL!, otherCode);
  await expect(page.locator(".expense-row")).toHaveCount(0);
  await draft(page, "Секретный черновик");
  await expireSession(page.context());
  await page.getByRole("button", { name: "Сохранить расход", exact: true }).click();
  await expect(page.getByText("Сессия завершилась. Войдите снова", { exact: true })).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.evaluate(() => { location.hash = "/add/date"; });
  await expect(page.getByRole("button", { name: "Сохранить расход", exact: true })).toHaveCount(0);
  expect(await expenses(second)).toEqual([]);
  // Existing second session remains usable; restore the first using the same code.
  await page.getByRole("button", { name: "Назад", exact: true }).click();
  await login(page, baseURL!, otherCode);
  await page.getByRole("button", { name: "Добавить расход", exact: true }).click();
  await expect(page.getByLabel("Сумма расхода")).toHaveText("0");
  expect(await page.evaluate(() => [localStorage.length, sessionStorage.length])).toEqual([0, 0]);
});

test("real D1: lost POST response retries identical operation and creates one expense", async ({ page, second, baseURL }) => {
  await login(second, baseURL!, await create(page, baseURL!));
  await draft(page, "Один расход");
  const bodies: unknown[] = [];
  await page.route("**/api/expenses", async route => {
    if (route.request().method() !== "POST") return route.continue();
    bodies.push(route.request().postDataJSON());
    if (bodies.length === 1) {
      const response = await route.fetch();
      expect(response.status()).toBe(201);
      await response.body(); // Worker has committed before the browser loses the response.
      await route.abort("failed");
    } else await route.continue();
  });
  await page.getByRole("button", { name: "Сохранить расход", exact: true }).click();
  await expect(page.getByRole("button", { name: "Попробовать снова" })).toBeVisible();
  expect(await expenses(second)).toHaveLength(1);
  await expect(page.getByLabel("Или выберите в календаре")).toBeDisabled();
  await page.getByRole("button", { name: "Попробовать снова" }).click();
  await expect(page.locator(".expense-row")).toHaveCount(1);
  expect(bodies).toHaveLength(2);
  expect(bodies[1]).toEqual(bodies[0]);
  expect(bodies[0]).toMatchObject({ operationId: expect.any(String), description: "Один расход", amount: 5000 });
  expect(await expenses(second)).toHaveLength(1);
});

test("real D1: PUT conflict keeps edits, reloads latest and can save as new", async ({ page, second, baseURL }) => {
  await login(second, baseURL!, await create(page, baseURL!));
  await add(page);
  await refresh(second);
  await edit(page);
  await page.getByLabel("Описание", { exact: false }).fill("Мои поля");
  await edit(second);
  await second.getByLabel("Описание", { exact: false }).fill("Чужая версия");
  await second.getByRole("button", { name: "Сохранить изменения" }).click();
  await expect(second.locator(".expense-row")).toContainText("Чужая версия");
  await page.getByRole("button", { name: "Сохранить изменения" }).click();
  await expect(page.getByRole("alert")).toContainText("Расход уже изменился");
  await expect(page.getByLabel("Описание", { exact: false })).toHaveValue("Мои поля");
  await page.getByRole("button", { name: "Загрузить актуальную версию" }).click();
  await expect(page.getByLabel("Описание", { exact: false })).toHaveValue("Чужая версия");
  await page.getByLabel("Описание", { exact: false }).fill("Новый расход");
  await edit(second);
  await second.getByLabel("Описание", { exact: false }).fill("Ещё новее");
  await second.getByRole("button", { name: "Сохранить изменения" }).click();
  await expect(second.locator(".expense-row")).toContainText("Ещё новее");
  await page.getByRole("button", { name: "Сохранить изменения" }).click();
  await expect(page.getByRole("alert")).toBeVisible();
  await page.getByRole("button", { name: "Сохранить мои поля как новый расход" }).click();
  await expect(page.locator(".expense-row")).toHaveCount(2);
  expect((await expenses(second)).map(e => e.description).sort()).toEqual(["Ещё новее", "Новый расход"]);
});

test("real D1: DELETE conflict shows latest; second deletion handles missing record", async ({ page, second, baseURL }) => {
  await login(second, baseURL!, await create(page, baseURL!));
  await add(page);
  await refresh(second);
  await page.locator(".expense-row").click();
  await edit(second);
  await second.getByLabel("Описание", { exact: false }).fill("Актуальная запись");
  await second.getByRole("button", { name: "Сохранить изменения" }).click();
  await expect(second.locator(".expense-row")).toContainText("Актуальная запись");
  await remove(page);
  await expect(page.getByRole("status")).toContainText("Расход уже изменился");
  await expect(page.getByText("Актуальная запись", { exact: true })).toBeVisible();
  expect(await expenses(second)).toHaveLength(1);
  await second.locator(".expense-row").click();
  await remove(second);
  await expect(second.locator(".expense-row")).toHaveCount(0);
  await remove(page);
  await expect(page.getByRole("status")).toContainText("Расход удалён");
  await expect(page.locator(".expense-row")).toHaveCount(0);
});

test("real D1: saving a record deleted by another participant preserves fields", async ({ page, second, baseURL }) => {
  await login(second, baseURL!, await create(page, baseURL!));
  await add(page);
  await refresh(second);
  await edit(page);
  await page.getByLabel("Описание", { exact: false }).fill("Сохранённые поля");
  await second.locator(".expense-row").click();
  await remove(second);
  await expect(second.locator(".expense-row")).toHaveCount(0);
  await page.getByRole("button", { name: "Сохранить изменения" }).click();
  await expect(page.getByRole("alert")).toContainText("Запись удалена");
  await expect(page.getByLabel("Описание", { exact: false })).toHaveValue("Сохранённые поля");
  await expect(page.getByRole("button", { name: "Сохранить мои поля как новый расход" })).toBeEnabled();
  await page.getByRole("button", { name: "Вернуться в историю" }).click();
  await expect(page.locator(".expense-row")).toHaveCount(0);
  expect(await expenses(second)).toEqual([]);
});

test("real D1: initial and refresh network failures recover with explicit retry", async ({ page, baseURL }) => {
  await create(page, baseURL!);
  await add(page, "Последний снимок");
  await page.route("**/api/session", route => route.abort("failed"));
  await page.reload();
  await expect(page.getByRole("alert")).toContainText("Не удалось загрузить бюджет");
  await expect(page.locator(".expense-row")).toHaveCount(0);
  await page.unroute("**/api/session");
  await page.route("**/api/expenses", route => route.abort("failed"));
  await page.getByRole("button", { name: "Попробовать снова" }).click();
  await expect(page.getByRole("alert")).toBeVisible();
  await page.unroute("**/api/expenses");
  await page.getByRole("button", { name: "Попробовать снова" }).click();
  await expect(page.locator(".expense-row")).toContainText("Последний снимок");
  await page.route("**/api/expenses", route => route.abort("failed"));
  await page.getByRole("button", { name: "Обновить", exact: true }).click();
  await expect(page.getByRole("status")).toContainText("Не удалось обновить данные бюджета");
  await expect(page.locator(".expense-row")).toContainText("Последний снимок");
  await page.unroute("**/api/expenses");
  await refresh(page);
  await expect(page.locator(".expense-row")).toContainText("Последний снимок");
});
