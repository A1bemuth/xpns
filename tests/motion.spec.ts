import { expect, test, type Locator, type Page } from "@playwright/test";

async function openBudget(page: Page) {
  // The demo uses the same screens and controls, without consuming an invitation.
  await page.route("**/src/main.tsx*", (route) => route.fulfill({
    contentType: "application/javascript", body: 'import "/tests/fixtures/demo.tsx";',
  }));
  await page.goto("/");
  await page.getByRole("button", { name: "Создать групповой бюджет" }).click();
  await page.getByRole("button", { name: "Перейти в бюджет" }).click();
}

function animationName(element: Locator, pseudo?: string) {
  return element.evaluate((node, pseudo) => getComputedStyle(node, pseudo).animationName, pseudo);
}

for (const reducedMotion of ["no-preference", "reduce"] as const) {
  test(`quick motion: add, dismiss and save with ${reducedMotion}`, async ({ page }) => {
    const enabled = reducedMotion === "no-preference";
    const enter = enabled ? "quick-enter" : "none";
    await page.setViewportSize({ width: 360, height: 700 });
    await page.emulateMedia({ reducedMotion });
    await openBudget(page);

    const categories = page.getByRole("button", { name: "Все категории" });
    await categories.click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    expect(await animationName(dialog)).toBe(enter);
    expect(await animationName(dialog, "::backdrop")).toBe(enabled ? "quick-backdrop" : "none");
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect(categories).toBeFocused();

    const add = page.getByRole("button", { name: "Добавить расход", exact: true });
    const box = await add.boundingBox();
    expect(box).not.toBeNull();
    await page.mouse.move(box!.x + box!.width / 2, box!.y + box!.height / 2);
    await page.mouse.down();
    await expect.poll(() => add.evaluate((node) => getComputedStyle(node).transform !== "none")).toBe(enabled);
    await page.mouse.up();

    const intro = page.locator(".step-intro");
    await expect(intro).toContainText("Сколько потратили?");
    expect(await animationName(intro)).toBe(enter);
    const firstIntro = await intro.elementHandle();
    await page.getByRole("button", { name: "7", exact: true }).click();
    await page.getByRole("button", { name: "000", exact: true }).click();
    await page.getByRole("button", { name: "Далее", exact: true }).click();
    await expect(intro).toContainText("На что потратили?");
    expect(await firstIntro!.evaluate((node) => node.isConnected)).toBe(false);
    expect(await animationName(intro)).toBe(enter);
    await page.getByRole("button", { name: "Назад", exact: true }).click();
    await expect(page.getByLabel("Сумма расхода")).toHaveText("7 000");

    await page.getByRole("button", { name: "Далее", exact: true }).click();
    await page.getByLabel("Описание", { exact: false }).fill("Кофе");
    await page.getByRole("button", { name: "Далее", exact: true }).click();
    await page.getByRole("button", { name: "Кафе", exact: true }).click();
    await page.getByRole("button", { name: "Сохранить расход", exact: true }).click();
    const toast = page.locator(".toast");
    await expect(toast).toContainText("Расход добавлен");
    expect(await animationName(toast)).toBe(enter);
    await expect(page.locator(".expense-row.highlighted")).toContainText("Кофе");
  });
}
