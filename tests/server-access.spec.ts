import { test, expect, type Page } from "@playwright/test";

const code = "XPNS-1234-ABCD-5678-EF01-2345-6789-ABCD-EF01";
const session = {
  group: { id: "group", currency: "VND", timeZone: "Asia/Ho_Chi_Minh", createdAt: "2026-01-01T00:00:00Z" },
  session: { expiresAt: "2027-01-01T00:00:00Z" },
};
async function setup(page: Page, restored = false) {
  await page.route("**/src/main.tsx*", route => route.fulfill({
    contentType: "application/javascript", body: 'import "/tests/fixtures/server-access.tsx";',
  }));
  await page.route("**/api/session", route => route.fulfill({
    status: restored ? 200 : 401, json: restored ? session : { error: "unauthorized" },
  }));
}
test("creation waits for confirmation, prevents duplicate submission, copies full code and navigates without POST", async ({ page }) => {
  await setup(page);
  let posts = 0;
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  await page.route("**/api/groups", async route => {
    posts++;
    await gate;
    await route.fulfill({ status: 201, json: { ...session, code } });
  });
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "clipboard", { value: {
      writeText: async (text: string) => { (window as unknown as { copied: string }).copied = text; },
    } });
  });
  await page.goto("/#/welcome");
  await page.getByLabel("Пригласительный код", { exact: true }).fill("ABC234");
  const create = page.getByRole("button", { name: "Создать групповой бюджет" });
  await create.evaluate((button: HTMLButtonElement) => { button.click(); button.click(); });
  await expect.poll(() => posts).toBe(1);
  await expect(page.getByRole("button", { name: "Войти по коду" })).toBeDisabled();
  await expect(page.getByText("Группа создана", { exact: false })).toHaveCount(0);
  release();
  await expect(page.locator(".group-code")).toHaveText(code);
  await page.getByRole("button", { name: "Скопировать код", exact: true }).click();
  expect(await page.evaluate(() => (window as unknown as { copied: string }).copied)).toBe(code);
  await page.setViewportSize({ width: 320, height: 700 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.getByRole("button", { name: "Перейти в бюджет" }).click();
  await expect(page.getByText("В группе пока нет расходов.", { exact: false })).toBeVisible();
  expect(posts).toBe(1);
  expect(await page.evaluate(() => [localStorage.length, sessionStorage.length])).toEqual([0, 0]);
});
test("uncertain creation retries reconciliation only, restored session explains unavailable code", async ({ page }) => {
  await setup(page);
  let posts = 0;
  await page.route("**/api/groups", route => { posts++; return route.abort(); });
  await page.goto("/#/welcome");
  await expect(page.getByRole("button", { name: "Создать групповой бюджет" })).toBeVisible();
  await page.route("**/api/session", route => route.fulfill({ status: 503, json: {} }));
  await page.getByLabel("Пригласительный код", { exact: true }).fill("ABC234");
  await page.getByRole("button", { name: "Создать групповой бюджет" }).click();
  await expect(page.getByRole("alert")).toContainText("Не удалось связаться с сервером");
  await page.route("**/api/session", route => route.fulfill({ json: session }));
  await page.getByLabel("Пригласительный код", { exact: true }).fill("ABC234");
  await page.getByRole("button", { name: "Создать групповой бюджет" }).click();
  await expect(page.locator(".group-code")).toHaveText("Код недоступен");
  await expect(page.getByText("Сервер не позволяет", { exact: false })).toBeVisible();
  expect(posts).toBe(1);
  await page.reload();
  await expect(page.getByText("Сервер не позволяет", { exact: false })).toBeVisible();
});
test("direct created route cannot create a group or show success", async ({ page }) => {
  await setup(page);
  let posts = 0;
  await page.route("**/api/groups", route => { posts++; return route.abort(); });
  await page.goto("/#/created");
  await expect(page).toHaveURL(/#\/welcome$/);
  await expect(page.getByRole("button", { name: "Создать групповой бюджет" })).toBeVisible();
  expect(posts).toBe(0);
});
test("full code login distinguishes invalid code, rate limit and unavailable API", async ({ page }) => {
  await setup(page);
  await page.goto("/#/login");
  await page.getByLabel("Код группы").fill(code);
  await expect(page.getByLabel("Код группы")).toHaveValue(code);
  for (const [status, message] of [[401, "Этот код не подошёл"], [429, "Слишком много попыток"], [503, "Не удалось связаться с сервером"]] as const) {
    await page.route("**/api/session", async route => {
      expect(route.request().postDataJSON()).toEqual({ code });
      await route.fulfill({ status, json: {} });
    });
    await page.getByRole("button", { name: "Войти в бюджет" }).click();
    await expect(page.getByRole("alert")).toContainText(message);
  }
  await page.route("**/api/session", route => route.fulfill({ json: session }));
  await page.getByRole("button", { name: "Войти в бюджет" }).click();
  await expect(page).toHaveURL(/#\/history$/);
});
test("unsupported actions hidden; failed logout keeps screen and session until confirmed retry", async ({ page }) => {
  await setup(page, true);
  await page.goto("/#/group");
  await expect(page.getByText("Сервер не позволяет", { exact: false })).toBeVisible();
  await expect(page.getByRole("button", { name: "Сменить код группы" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Завершить другие сессии" })).toHaveCount(0);
  await page.getByRole("button", { name: "Выйти из бюджета" }).click();
  await page.route("**/api/session", route => route.fulfill({ status: 503, json: {} }));
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "Выйти из бюджета" }).click();
  await expect(dialog.getByRole("alert")).toContainText("Выход не подтверждён");
  await expect(page).toHaveURL(/#\/group$/);
  await page.route("**/api/session", route => route.fulfill({ json: { ok: true } }));
  await dialog.getByRole("button", { name: "Выйти из бюджета" }).click();
  await expect(page).toHaveURL(/#\/welcome$/);
  await page.goto("/#/group");
  await expect(page).toHaveURL(/#\/welcome$/);
});
test("clipboard rejection offers manual copy of available code", async ({ page }) => {
  await setup(page);
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "clipboard", { value: { writeText: async () => { throw new Error("Denied"); } } });
  });
  await page.route("**/api/groups", route => route.fulfill({ json: { ...session, code } }));
  await page.goto("/#/welcome");
  await page.getByLabel("Пригласительный код", { exact: true }).fill("ABC234");
  await page.getByRole("button", { name: "Создать групповой бюджет" }).click();
  await page.getByRole("button", { name: "Скопировать код", exact: true }).click();
  await expect(page.getByRole("status")).toContainText("скопируйте его вручную");
  await expect(page.locator(".group-code")).toHaveText(code);
});

test("creation requires an invitation and explains a rejected invitation", async ({ page }) => {
  await setup(page);
  await page.route("**/api/groups", async route => {
    expect(route.request().postDataJSON()).toEqual({ invitationCode: "ABC234" });
    await route.fulfill({ status: 403, json: { error: "invalid_invitation" } });
  });
  await page.goto("/#/welcome");
  const create = page.getByRole("button", { name: "Создать групповой бюджет" });
  await expect(create).toBeDisabled();
  await page.getByLabel("Пригласительный код", { exact: true }).fill("abc234");
  await create.click();
  await expect(page.getByRole("alert")).toContainText("не найден или уже использован");
  await expect(create).toBeEnabled();
});
