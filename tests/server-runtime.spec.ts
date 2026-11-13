import { test, expect, type Page } from "@playwright/test";
import { today } from "../src/model";
const code = "XPNS-1234-ABCD-5678-EF01-2345-6789-ABCD-EF01";
const session = { group: { id: "group", currency: "VND", timeZone: "Asia/Ho_Chi_Minh", createdAt: "2026-01-01" }, session: { expiresAt: "2027-01-01" } };
async function api(page: Page, state = { groupId: "group", authorized: false, unavailable: false, expire: false, posts: 0, gets: 0, expenseRequests: 0, expenses: [] as Record<string, unknown>[] }) {
  await page.route(/\/api\/(session|groups|expenses)(\/[^?]*)?$/, async route => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    const method = request.method();
    if (state.unavailable) return route.fulfill({ status: 503, json: {} });
    if (path === "/api/groups" || (path === "/api/session" && method === "POST")) {
      state.authorized = true;
      state.posts++;
      return route.fulfill({ json: { ...session, group: { ...session.group, id: state.groupId }, code } });
    }
    if (path === "/api/session") {
      if (method === "DELETE") { state.authorized = false; return route.fulfill({ json: { ok: true } }); }
      return route.fulfill({ status: state.authorized ? 200 : 401, json: { ...session, group: { ...session.group, id: state.groupId } } });
    }
    state.expenseRequests++;
    if (state.expire) { state.authorized = false; return route.fulfill({ status: 401, json: {} }); }
    if (method === "GET") { state.gets++; return route.fulfill({ json: { expenses: state.expenses } }); }
    const body = request.postDataJSON();
    if (method === "DELETE") { state.expenses = []; return route.fulfill({ json: { deleted: true } }); }
    const expense = { ...body, id: "expense1", version: method === "POST" ? 1 : 2, createdAt: "2026-11-11", date: body.date ?? today() };
    state.expenses = [expense];
    return route.fulfill({ json: { expense } });
  });
  return state;
}
async function add(page: Page) {
  await page.getByRole("button", { name: "Добавить расход", exact: true }).click();
  await page.getByRole("button", { name: "5", exact: true }).click();
  await page.getByRole("button", { name: "000", exact: true }).click();
  await page.getByRole("button", { name: "Далее" }).click();
  await page.getByLabel("Описание", { exact: false }).fill("Покупка");
  await page.getByRole("button", { name: "Далее" }).click();
  await page.getByRole("button", { name: "Продукты", exact: true }).click();
}
test("default server app: empty creation, save, reload, edit, delete, change group", async ({ page }) => {
  const state = await api(page);
  await page.goto("/");
  await page.getByLabel("Пригласительный код", { exact: true }).fill("ABC234");
  await page.getByRole("button", { name: "Создать групповой бюджет" }).click();
  await expect(page.locator(".group-code")).toHaveText(code);
  await page.getByRole("button", { name: "Перейти в бюджет" }).click();
  await expect(page.locator(".expense-row")).toHaveCount(0);
  await add(page);
  await page.getByRole("button", { name: "Сохранить расход", exact: true }).click();
  await expect(page.locator(".highlighted")).toContainText("Покупка");
  await page.reload();
  await page.locator(".expense-row").click();
  await page.getByRole("button", { name: "Редактировать", exact: true }).click();
  await page.getByLabel("Описание", { exact: false }).fill("Обновлено");
  await page.getByRole("button", { name: "Сохранить изменения" }).click();
  await expect(page.locator(".highlighted")).toContainText("Обновлено");
  await page.locator(".expense-row").click();
  await page.getByRole("button", { name: "Удалить расход", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Удалить расход", exact: true }).click();
  await expect(page.locator(".expense-row")).toHaveCount(0);
  await page.getByRole("button", { name: "Открыть меню группы" }).click();
  await page.getByRole("button", { name: "Выйти из бюджета", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Выйти из бюджета", exact: true }).click();
  await page.getByRole("button", { name: "Войти по коду" }).click();
  await page.getByLabel("Код группы", { exact: true }).fill(code);
  await page.getByRole("button", { name: "Войти в бюджет" }).click();
  await expect(page.getByRole("heading", { name: /^Расходы/ })).toBeVisible();
  expect(state.posts).toBe(2);
  expect(await page.evaluate(() => [localStorage.length, sessionStorage.length])).toEqual([0, 0]);
});
test("unavailable restoration retries without demo data; history retry does not repeat entry", async ({ page }) => {
  const state = await api(page);
  state.unavailable = true;
  await page.goto("/#/history");
  await expect(page.getByRole("alert")).toContainText("Не удалось загрузить бюджет");
  await expect(page.locator(".expense-row")).toHaveCount(0);
  state.unavailable = false;
  await page.getByRole("button", { name: "Попробовать снова" }).click();
  await page.route("**/api/expenses", route => route.fulfill({ status: 503, json: {} }));
  await page.getByLabel("Пригласительный код", { exact: true }).fill("ABC234");
  await page.getByRole("button", { name: "Создать групповой бюджет" }).click();
  await expect(page.getByRole("alert")).toBeVisible();
  expect(state.posts).toBe(1);
  await page.unroute("**/api/expenses");
  await page.getByRole("button", { name: "Попробовать снова" }).click();
  await expect(page.locator(".group-code")).toHaveText(code);
  expect(state.posts).toBe(1);
});
test("expiration while saving clears draft, dialogs and protected routes", async ({ page }) => {
  const state = await api(page);
  state.authorized = true;
  await page.goto("/#/history");
  await add(page);
  state.expire = true;
  await page.getByRole("button", { name: "Сохранить расход", exact: true }).click();
  await expect(page.getByText("Сессия завершилась. Войдите снова", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Войти в бюджет" })).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.evaluate(() => { location.hash = "/add/date"; });
  await expect(page.getByRole("button", { name: "Сохранить расход", exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Назад", exact: true }).click();
  await expect(page.getByRole("button", { name: "Создать групповой бюджет" })).toBeVisible();
  await page.getByRole("button", { name: "Войти по коду" }).click();
  state.expire = false;
  await page.getByLabel("Код группы", { exact: true }).fill(code);
  await page.getByRole("button", { name: "Войти в бюджет" }).click();
  await page.getByRole("button", { name: "Добавить расход", exact: true }).click();
  await expect(page.getByLabel("Сумма расхода")).toHaveText("0");
});

test("entering another group drops the previous history and available code", async ({ page }) => {
  const state = await api(page);
  state.authorized = true;
  state.expenses = [{ id: "old", amount: 100, description: "Первая группа", category: "other", date: today(), version: 1, createdAt: "2026-11-11" }];
  await page.goto("/#/history");
  await expect(page.locator(".expense-row")).toContainText("Первая группа");
  await page.getByRole("button", { name: "Открыть меню группы" }).click();
  await page.getByRole("button", { name: "Выйти из бюджета", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Выйти из бюджета", exact: true }).click();
  state.groupId = "second";
  state.expenses = [];
  await page.getByRole("button", { name: "Войти по коду" }).click();
  await page.getByLabel("Код группы", { exact: true }).fill(code.replace("1234", "4321"));
  await page.getByRole("button", { name: "Войти в бюджет" }).click();
  await expect(page.getByRole("heading", { name: /^Расходы/ })).toBeVisible();
  await expect(page.locator(".expense-row")).toHaveCount(0);
  await page.getByRole("button", { name: "Открыть меню группы" }).click();
  await expect(page.locator(".group-code")).toHaveText("Код недоступен");
});

async function visibility(page: Page, value = "visible") {
  await page.evaluate(value => {
    Object.defineProperty(document, "visibilityState", { configurable: true, value });
    document.dispatchEvent(new Event("visibilitychange"));
  }, value);
}
const sharedExpense = { id: "expense1", amount: 100, description: "Общий расход", category: "groceries", date: today(), version: 1, createdAt: "2026-11-11" };

test("two participants see writes after manual refresh and returning to the tab", async ({ page, context }) => {
  const state = await api(page);
  state.authorized = true;
  const other = await context.newPage();
  await api(other, state);
  await page.goto("/#/history");
  await other.goto("/#/history");
  await add(other);
  await other.getByRole("button", { name: "Сохранить расход", exact: true }).click();
  await expect(other.locator(".expense-row")).toContainText("Покупка");
  await expect(page.locator(".expense-row")).toHaveCount(0);
  await page.getByRole("button", { name: "Обновить", exact: true }).click();
  await expect(page.locator(".expense-row")).toContainText("Покупка");
  await other.locator(".expense-row").click();
  await other.getByRole("button", { name: "Редактировать", exact: true }).click();
  await other.getByLabel("Описание", { exact: false }).fill("Другой участник");
  await other.getByRole("button", { name: "Сохранить изменения" }).click();
  await expect(other.locator(".expense-row")).toContainText("Другой участник");
  await visibility(page, "hidden");
  const gets = state.gets;
  await visibility(page);
  await expect(page.locator(".expense-row")).toContainText("Другой участник");
  expect(state.gets).toBe(gets + 1);
});

test("refresh coalesces events, keeps rows and filters, and retries network failure", async ({ page }) => {
  const state = await api(page);
  state.authorized = true;
  state.expenses = [sharedExpense];
  await page.goto("/#/history");
  await page.getByRole("button", { name: "Все категории", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Продукты", exact: true }).click();
  let release!: () => void;
  const held = new Promise<void>(resolve => { release = resolve; });
  let gets = 0;
  await page.route("**/api/expenses", async route => {
    gets++;
    await held;
    await route.abort();
  });
  await page.getByRole("button", { name: "Обновить", exact: true }).click();
  await expect(page.getByRole("button", { name: "Обновляем…" })).toBeDisabled();
  await visibility(page);
  await visibility(page);
  await expect(page.locator(".expense-row")).toContainText("Общий расход");
  expect(gets).toBe(1);
  release();
  await expect(page.getByRole("status")).toContainText("Не удалось обновить данные бюджета");
  await expect(page.getByRole("button", { name: "Обновить", exact: true })).toBeEnabled();
  await page.unroute("**/api/expenses");
  state.expenses = [{ ...sharedExpense, description: "После повтора" }, { ...sharedExpense, id: "hidden", category: "other" }];
  await page.getByRole("button", { name: "Обновить", exact: true }).click();
  await expect(page.locator(".expense-row")).toHaveCount(1);
  await expect(page.locator(".expense-row")).toContainText("После повтора");
});

test("visibility refresh preserves editor fields, dialog and original conflict version", async ({ page }) => {
  const state = await api(page);
  state.authorized = true;
  state.expenses = [sharedExpense];
  await page.goto("/#/history");
  await page.locator(".expense-row").click();
  await page.getByRole("button", { name: "Редактировать", exact: true }).click();
  await page.getByLabel("Описание", { exact: false }).fill("Мой черновик");
  await page.getByRole("button", { name: "Продукты", exact: false }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  state.expenses = [{ ...sharedExpense, description: "Чужая правка", version: 2 }];
  const gets = state.gets;
  await visibility(page);
  await expect.poll(() => state.gets).toBe(gets + 1);
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByLabel("Описание", { exact: false })).toHaveValue("Мой черновик");
  let version: number | undefined;
  await page.route("**/api/expenses/expense1", async route => {
    version = route.request().postDataJSON().version;
    await route.fulfill({ status: 409, json: { error: "version_conflict", expense: state.expenses[0] } });
  });
  await page.getByRole("button", { name: "Сохранить изменения" }).click();
  await expect.poll(() => version).toBe(1);
  await expect(page.getByRole("alert")).toContainText("Расход уже изменился");
});

test("refresh 401 ends session; anonymous and unmounted scenarios do not refresh", async ({ page }) => {
  const state = await api(page);
  await page.goto("/");
  await expect(page.getByRole("button", { name: "Создать групповой бюджет" })).toBeVisible();
  await visibility(page);
  expect(state.gets).toBe(0);
  state.authorized = true;
  await page.reload();
  await expect(page.getByRole("button", { name: "Обновить", exact: true })).toBeVisible();
  state.expire = true;
  await visibility(page);
  await expect(page.getByText("Сессия завершилась. Войдите снова", { exact: true })).toBeVisible();
  const requests = state.expenseRequests;
  await visibility(page);
  expect(state.expenseRequests).toBe(requests);
  state.expire = false;
  state.authorized = true;
  await page.reload();
  await expect(page.getByRole("button", { name: "Войти в бюджет" })).toBeVisible();
  await page.evaluate(() => { location.hash = "/history"; });
  await expect(page.getByRole("button", { name: "Обновить", exact: true })).toBeVisible();
  await page.evaluate(() => {
    const remove = document.removeEventListener.bind(document);
    document.removeEventListener = (...[type, listener, options]: Parameters<Document["removeEventListener"]>) => {
      if (type === "visibilitychange") document.documentElement.dataset.visibilityRemoved = "true";
      remove(type, listener, options);
    };
    location.hash = "/catalog";
  });
  await expect(page.getByRole("button", { name: "Обновить", exact: true })).toHaveCount(0);
  await expect(page.locator("html")).toHaveAttribute("data-visibility-removed", "true");
  const gets = state.expenseRequests;
  await visibility(page);
  expect(state.expenseRequests).toBe(gets);
});

test("returning to tab keeps an unsaved new expense and its route", async ({ page }) => {
  const state = await api(page);
  state.authorized = true;
  await page.goto("/#/history");
  await add(page);
  const route = page.url();
  const gets = state.gets;
  state.expenses = [sharedExpense];
  await visibility(page);
  await expect.poll(() => state.gets).toBe(gets + 1);
  await expect(page).toHaveURL(route);
  await page.getByRole("button", { name: "Назад", exact: true }).click();
  await page.getByRole("button", { name: "Назад", exact: true }).click();
  await expect(page.getByLabel("Описание", { exact: false })).toHaveValue("Покупка");
  await page.getByRole("button", { name: "Назад", exact: true }).click();
  await expect(page.getByLabel("Сумма расхода")).toContainText("5 000");
});
