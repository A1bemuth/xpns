import { newInvitation } from "./e2e/new-invitation";
import { expect, test, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

const button = (page: Page) => page.getByRole("button", { name: "Установить приложение", exact: true });
async function promptEvent(page: Page, outcome: "accepted" | "dismissed" | "error" = "dismissed", delayed = false) {
  await page.evaluate(({ outcome, delayed }) => {
    const w = window as unknown as { promptCalls: number; resolveChoice: () => void };
    w.promptCalls = 0;
    const userChoice = new Promise(resolve => {
      w.resolveChoice = () => resolve({ outcome });
      if (!delayed) w.resolveChoice();
    });
    const event = Object.assign(new Event("beforeinstallprompt", { cancelable: true }), {
      prompt: async () => { w.promptCalls++; if (outcome === "error") throw new Error("unavailable"); },
      userChoice,
    });
    window.dispatchEvent(event);
    if (!event.defaultPrevented) throw new Error("Installation listener was not ready");
  }, { outcome, delayed });
}
async function calls(page: Page) {
  return page.evaluate(() => (window as unknown as { promptCalls: number }).promptCalls);
}

test("menu fallback is accessible, closes with Escape/button and restores focus", async ({ page }) => {
  await page.goto("/");
  await button(page).click();
  const dialog = page.getByRole("dialog", { name: "Установить приложение" });
  await expect(dialog).toContainText("В Chrome откройте меню");
  expect((await new AxeBuilder({ page }).include("dialog").analyze()).violations).toEqual([]);
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(button(page)).toBeFocused();
  await button(page).click();
  await page.getByRole("button", { name: "Понятно" }).click();
  await expect(button(page)).toBeFocused();
});

test("prompt survives session loading and route changes, dismissal and double click are safe", async ({ page }) => {
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  await page.route("**/api/session", async route => {
    await gate;
    await route.fulfill({ status: 401, json: { error: "unauthorized" } });
  });
  await page.goto("/");
  await expect(page.getByRole("status")).toBeVisible();
  await promptEvent(page, "dismissed", true);
  release();
  await page.getByRole("button", { name: "Войти по коду" }).click();
  await page.goto("/#/welcome");
  await button(page).evaluate((el: HTMLButtonElement) => { el.click(); el.click(); });
  await expect(button(page)).toBeDisabled();
  expect(await calls(page)).toBe(1);
  await page.evaluate(() => (window as unknown as { resolveChoice: () => void }).resolveChoice());
  await expect(button(page)).toBeEnabled();
  await button(page).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  expect(await calls(page)).toBe(1);
  await page.keyboard.press("Escape");
  await promptEvent(page, "accepted");
  await button(page).click();
  expect(await calls(page)).toBe(1);
  await page.evaluate(() => window.dispatchEvent(new Event("appinstalled")));
  await expect(button(page)).toHaveCount(0);
});

test("prompt rejection falls back without reusing the event", async ({ page }) => {
  await page.goto("/");
  await expect(button(page)).toBeVisible();
  await promptEvent(page, "error");
  await button(page).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.keyboard.press("Escape");
  await button(page).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  expect(await calls(page)).toBe(1);
});

test("iPhone instructions describe Safari and the web app switch", async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(navigator, "userAgent", { value: "iPhone Safari" }));
  await page.goto("/");
  await button(page).click();
  await expect(page.getByRole("dialog")).toContainText("«Поделиться» → «На экран Домой»");
  await expect(page.getByRole("dialog")).toContainText("Открывать как веб-приложение");
});

for (const mode of ["display-mode", "ios"] as const) {
  test(`standalone hides installation: ${mode}`, async ({ page }) => {
    await page.addInitScript(mode => {
      if (mode === "ios") Object.defineProperty(navigator, "standalone", { value: true });
      else {
        const original = window.matchMedia.bind(window);
        window.matchMedia = query => {
          const result = original(query);
          if (query === "(display-mode: standalone)") Object.defineProperty(result, "matches", { value: true });
          return result;
        };
      }
    }, mode);
    await page.goto("/");
    await expect(page.getByRole("button", { name: "Создать групповой бюджет" })).toBeVisible();
    await expect(button(page)).toHaveCount(0);
  });
}

test("group screen offers installation and hides it after appinstalled", async ({ page }) => {
  await page.goto("/");
  await page.getByLabel("Пригласительный код", { exact: true }).fill(await newInvitation());
  await page.getByRole("button", { name: "Создать групповой бюджет" }).click();
  await page.getByRole("button", { name: "Перейти в бюджет" }).click();
  await page.goto("/#/group");
  await expect(button(page)).toBeVisible();
  await button(page).click();
  await page.evaluate(() => window.dispatchEvent(new Event("appinstalled")));
  await expect(button(page)).toHaveCount(0);
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("demo welcome and group never offer installation", async ({ page }) => {
  await page.route("**/src/main.tsx*", route => route.fulfill({
    contentType: "application/javascript", body: 'import "/tests/fixtures/demo.tsx";',
  }));
  await page.goto("/#/welcome");
  await expect(page.getByRole("button", { name: "Создать групповой бюджет" })).toBeVisible();
  await expect(button(page)).toHaveCount(0);
  await page.getByRole("button", { name: "Создать групповой бюджет" }).click();
  await page.getByRole("button", { name: "Перейти в бюджет" }).click();
  await page.goto("/#/group");
  await expect(page.getByRole("heading", { name: "Группа." })).toBeVisible();
  await expect(button(page)).toHaveCount(0);
});

test("display-mode change hides the button and open instructions", async ({ page }) => {
  await page.addInitScript(() => {
    const original = window.matchMedia.bind(window);
    window.matchMedia = query => {
      const result = original(query);
      if (query === "(display-mode: standalone)") {
        (window as unknown as { enterStandalone: () => void }).enterStandalone = () => {
          Object.defineProperty(result, "matches", { value: true });
          result.dispatchEvent(new Event("change"));
        };
      }
      return result;
    };
  });
  await page.goto("/");
  await button(page).click();
  await page.evaluate(() => (window as unknown as { enterStandalone: () => void }).enterStandalone());
  await expect(button(page)).toHaveCount(0);
  await expect(page.getByRole("dialog")).toHaveCount(0);
});
