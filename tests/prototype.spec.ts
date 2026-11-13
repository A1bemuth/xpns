import { test, expect, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { catalogGroups } from "../src/catalog";
import { previousThursday, today } from "../src/model";

test.beforeEach(async ({ page }) => {
  await page.context().route("**/src/main.tsx*", route => route.fulfill({
    contentType: "application/javascript", body: 'import "/tests/fixtures/demo.tsx";',
  }));
});

async function createGroup(page: Page) {
  await page.goto("/");
  await page.getByRole("button", { name: "Создать групповой бюджет" }).click();
  await expect(page.getByText("XPNS-2026", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Перейти в бюджет" }).click();
  await expect(page.getByRole("heading", { name: /^Расходы/ })).toBeVisible();
}
async function amount(page: Page, keys = ["1", "000", "000"]) {
  await page
    .getByRole("button", { name: "Добавить расход", exact: true })
    .click();
  await expect(page.getByRole("button", { name: "Далее" })).toBeDisabled();
  for (const key of keys)
    await page.getByRole("button", { name: key, exact: true }).click();
  await page.getByRole("button", { name: "Далее" }).click();
}
async function snapshot(page: Page) {
  return page.evaluate(() =>
    JSON.parse(localStorage.getItem("xpns.budget.v1")!),
  );
}

test("group creation, four steps, return keeps fields, previous Thursday, highlight and persistence", async ({
  page,
}) => {
  await createGroup(page);
  const before = await snapshot(page);
  await amount(page);
  await page.getByLabel("Описание", { exact: false }).fill("Групповой пикник");
  await page.getByRole("button", { name: "Назад", exact: true }).click();
  await expect(page.getByLabel("Сумма расхода")).toHaveText("1 000 000");
  await page.getByRole("button", { name: "Далее" }).click();
  await expect(page.getByLabel("Описание", { exact: false })).toHaveValue(
    "Групповой пикник",
  );
  await page.getByLabel("Описание", { exact: false }).press("Enter");
  await page.getByRole("button", { name: "Развлечения", exact: true }).click();
  await page
    .getByRole("button", { name: "Прошлая неделя", exact: true })
    .click();
  await expect(page.getByLabel("Или выберите в календаре")).toHaveValue(
    previousThursday(today()),
  );
  await page
    .getByRole("button", { name: "Сохранить расход", exact: true })
    .click();
  await expect(page.locator(".highlighted")).toContainText("Групповой пикник");
  const after = await snapshot(page);
  expect(after.expenses).toHaveLength(before.expenses.length + 1);
  expect(after.expenses.at(-1)).toMatchObject({
    amount: 1000000,
    category: "fun",
    description: "Групповой пикник",
    date: previousThursday(today()),
  });
  await page.reload();
  await expect(page.getByRole("heading", { name: /^Расходы/ })).toBeVisible();
  expect((await snapshot(page)).expenses).toHaveLength(after.expenses.length);
});

test("optional fields, edit category and date, delete, history and summary agree", async ({
  page,
}) => {
  await createGroup(page);
  const initial = (await snapshot(page)).expenses.length;
  await amount(page, ["5", "000"]);
  await page.getByRole("button", { name: "Пропустить", exact: true }).click();
  await page
    .getByRole("button", { name: "Пропустить — выбрать «Прочее»" })
    .click();
  await page.getByRole("button", { name: "Вчера", exact: true }).click();
  await page
    .getByRole("button", { name: "Сохранить расход", exact: true })
    .click();
  await page.locator(".highlighted").click();
  await expect(page.getByText("Без описания", { exact: true })).toBeVisible();
  await page
    .getByRole("button", { name: "Редактировать", exact: true })
    .click();
  await page.getByLabel("Сумма, ₫", { exact: true }).fill("2 500 000");
  await page.getByLabel("Описание", { exact: false }).fill("Ужин с группой");
  await page.getByRole("button", { name: "Категория Прочее" }).click();
  await page.getByRole("button", { name: "Кафе", exact: true }).click();
  await page.getByRole("button", { name: /^Дата / }).click();
  await page.getByLabel("Или выберите в календаре").fill(today());
  await page.getByRole("button", { name: "Готово", exact: true }).click();
  await page.getByRole("button", { name: "Сохранить изменения" }).click();
  await expect(page.locator(".highlighted")).toContainText("2 500 000");
  const historyTotal = (
    await page.locator(".balance-amount").innerText()
  ).replace(/\s/g, "");
  await page.getByRole("button", { name: "Итоги", exact: false }).click();
  expect(
    (await page.locator(".summary-total strong").innerText()).replace(
      /\s/g,
      "",
    ),
  ).toBe(historyTotal);
  await page.locator(".summary-row").filter({ hasText: "Кафе" }).click();
  await expect(page.locator(".filter-chip")).toContainText("Кафе");
  await page.getByRole("button", { name: /Ужин с группой/ }).click();
  await page
    .getByRole("button", { name: "Удалить расход", exact: true })
    .click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Удалить расход", exact: true })
    .click();
  await expect(page.getByRole("status")).toContainText("Расход удалён");
  expect((await snapshot(page)).expenses).toHaveLength(initial);
});

test("login failure, code normalization, change code, session demo and logout", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Войти по коду" }).click();
  await page.getByLabel("Код группы", { exact: true }).fill("wrong-code");
  await page.getByRole("button", { name: "Войти в бюджет" }).click();
  await expect(
    page.getByRole("button", { name: "Проверяем код…" }),
  ).toBeVisible();
  await expect(page.getByRole("alert")).toContainText("Этот код не подошёл");
  await page.getByLabel("Код группы", { exact: true }).fill(" xpns-2026 ");
  await page.getByRole("button", { name: "Войти в бюджет" }).click();
  await page.getByRole("button", { name: "Открыть меню группы" }).click();
  await page
    .getByRole("button", { name: "Сменить код группы", exact: false })
    .click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Сменить код", exact: true })
    .click();
  const code = (await snapshot(page)).code;
  expect(code).not.toBe("XPNS-2026");
  await page.getByRole("button", { name: "Завершить другие сессии" }).click();
  await page
    .getByRole("button", { name: "Завершить сессии", exact: true })
    .click();
  await expect(page.getByRole("status")).toContainText("Демонстрация");
  await page
    .getByRole("button", { name: "Выйти из бюджета", exact: true })
    .click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Выйти из бюджета", exact: true })
    .click();
  expect((await snapshot(page)).session).toBe(false);
  await page.getByRole("button", { name: "Войти по коду" }).click();
  await page.getByLabel("Код группы", { exact: true }).fill(code);
  await page.getByRole("button", { name: "Войти в бюджет" }).click();
  await expect(page.getByRole("heading", { name: /^Расходы/ })).toBeVisible();
});

test("filters, custom range validation, reset and empty state", async ({
  page,
}) => {
  await createGroup(page);
  await page.locator(".period-button").click();
  await page
    .getByRole("button", { name: "Предыдущий месяц", exact: true })
    .click();
  await page.getByRole("button", { name: "Показать расходы" }).click();
  const previous = await page.locator(".balance-amount").innerText();
  expect(previous).toContain("11 440 000");
  await page.locator(".period-button").click();
  await page.getByRole("button", { name: "Свой диапазон" }).click();
  await page.getByLabel("С", { exact: true }).fill("2000-01-01");
  await page.getByLabel("По", { exact: true }).fill("1999-12-31");
  await expect(
    page.getByRole("button", { name: "Показать расходы" }),
  ).toBeDisabled();
  await page.getByLabel("По", { exact: true }).fill("2000-01-02");
  await page.getByRole("button", { name: "Показать расходы" }).click();
  await expect(page.getByText("Расходы не найдены")).toBeVisible();
  await page.getByRole("button", { name: "Сбросить фильтры" }).click();
  await expect(page.locator(".expense-row").first()).toBeVisible();
});

test("failed save retains fields, repeat creates exactly one record", async ({
  page,
}) => {
  await createGroup(page);
  const before = (await snapshot(page)).expenses.length;
  await amount(page);
  await page
    .getByLabel("Описание", { exact: false })
    .fill("Сохранить при ошибке");
  await page.getByRole("button", { name: "Далее" }).click();
  await page.getByRole("button", { name: "Продукты", exact: true }).click();
  await page.evaluate(() => {
    const original = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      Storage.prototype.setItem = original;
      if (key === "xpns.budget.v1")
        throw new DOMException("Quota exceeded", "QuotaExceededError");
      original.call(this, key, value);
    };
  });
  await page
    .getByRole("button", { name: "Сохранить расход", exact: true })
    .click();
  await expect(page.getByRole("alert")).toContainText("Ваши поля сохранены");
  await expect(page.locator(".expense-preview")).toContainText(
    "Сохранить при ошибке",
  );
  expect((await snapshot(page)).expenses).toHaveLength(before);
  await page.getByRole("button", { name: "Попробовать снова" }).click();
  await expect(page.locator(".highlighted")).toContainText(
    "Сохранить при ошибке",
  );
  expect((await snapshot(page)).expenses).toHaveLength(before + 1);
});

test("real cross-tab edit conflict preserves draft and offers reload", async ({
  page,
  context,
}) => {
  await createGroup(page);
  await page.locator(".expense-row").first().click();
  await page
    .getByRole("button", { name: "Редактировать", exact: true })
    .click();
  const id = page.url().split("/").at(-1)!;
  await page.getByLabel("Описание", { exact: false }).fill("Мой черновик");
  const other = await context.newPage();
  await other.goto(`/#/edit/${id}`);
  await other.getByLabel("Сумма, ₫", { exact: true }).fill("999000");
  await other.getByRole("button", { name: "Сохранить изменения" }).click();
  await expect(other.locator(".highlighted")).toContainText("999 000");
  await page.getByRole("button", { name: "Сохранить изменения" }).click();
  await expect(
    page.getByText("Расход уже изменился", { exact: true }),
  ).toBeVisible();
  await expect(page.getByLabel("Описание", { exact: false })).toHaveValue(
    "Мой черновик",
  );
  await page
    .getByRole("button", { name: "Загрузить актуальную версию" })
    .click();
  await expect(page.getByLabel("Сумма, ₫", { exact: true })).toHaveValue(
    "999 000",
  );
});

test("close confirmation and modal focus containment", async ({ page }) => {
  await createGroup(page);
  await amount(page);
  await page.getByRole("button", { name: "Закрыть добавление" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  for (let i = 0; i < 7; i++) {
    await page.keyboard.press("Tab");
    expect(
      await page.evaluate(() => !!document.activeElement?.closest("dialog")),
    ).toBe(true);
  }
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).not.toBeVisible();
  await page.getByRole("button", { name: "Закрыть добавление" }).click();
  await page.getByRole("button", { name: "Закрыть без сохранения" }).click();
  await expect(page.getByRole("heading", { name: /^Расходы/ })).toBeVisible();
});

for (const width of [360, 390, 430]) {
  test(`all catalogue screens at ${width}px, no horizontal overflow, isolated data`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 780 });
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    for (const [id] of catalogGroups.flatMap((group) => [...group.items])) {
      await page.goto(`/#/preview/${id}`);
      await expect(page.locator(".preview-bar")).toBeVisible();
      await page.evaluate(() => document.fonts.ready);
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= window.innerWidth,
        ),
        id,
      ).toBe(true);
      expect(
        await page
          .locator("dialog[open]")
          .evaluateAll((dialogs) =>
            dialogs.every((d) => d.scrollWidth <= d.clientWidth + 1),
          ),
        `dialog ${id}`,
      ).toBe(true);
    }
    expect(errors).toEqual([]);
    expect(
      await page.evaluate(() => localStorage.getItem("xpns.budget.v1")),
    ).toBeNull();
  });
}

test("short viewport and simulated keyboard leave primary actions reachable", async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 480 });
  for (const id of [
    "welcome",
    "amount",
    "category",
    "date",
    "edit",
    "period-filter",
    "conflict",
  ]) {
    await page.goto(`/#/preview/${id}`);
    const action = page.getByRole("dialog").locator(".button").first();
    const target = (await page.getByRole("dialog").count())
      ? action
      : page.locator(".screen .bottom-actions .button").first();
    await target.scrollIntoViewIfNeeded();
    await expect(target).toBeInViewport();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
  }
  await page.goto("/#/preview/description");
  await page.getByLabel("Описание", { exact: false }).focus();
  await page.setViewportSize({ width: 360, height: 340 });
  await page
    .getByLabel("Описание", { exact: false })
    .fill("Открыта клавиатура");
  await page.getByRole("button", { name: "Далее" }).click();
  await expect(
    page.getByRole("heading", { name: "Куда отнесём?" }),
  ).toBeVisible();
});

test("accessibility: contrast, labels, headings and dialog semantics", async ({
  page,
}) => {
  for (const [id] of catalogGroups.flatMap((group) => [...group.items])) {
    await page.goto(`/#/preview/${id}`);
    await page.evaluate(() => document.fonts.ready);
    const result = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
      .analyze();
    expect(
      result.violations.map((v) => ({
        id: v.id,
        nodes: v.nodes.map((n) => n.target),
      })),
      id,
    ).toEqual([]);
  }
});

test("maximum amount fits at 360px in input, history, detail and summary", async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 780 });
  await createGroup(page);
  await amount(
    page,
    Array.from({ length: 12 }, () => "9"),
  );
  await page.getByRole("button", { name: "Назад", exact: true }).click();
  await expect(page.getByLabel("Сумма расхода")).toHaveText("999 999 999 999");
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
  await page.getByRole("button", { name: "Далее" }).click();
  await page.getByRole("button", { name: "Пропустить", exact: true }).click();
  await page
    .getByRole("button", { name: "Пропустить — выбрать «Прочее»" })
    .click();
  await page
    .getByRole("button", { name: "Сохранить расход", exact: true })
    .click();
  await expect(page.locator(".highlighted")).toContainText("999 999 999 999");
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
  await page.locator(".highlighted").click();
  await expect(page.getByRole("heading", { level: 1 })).toContainText(
    "999 999 999 999",
  );
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
  await page.getByRole("button", { name: "Назад", exact: true }).click();
  await page.getByRole("button", { name: "Итоги", exact: false }).click();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
});
