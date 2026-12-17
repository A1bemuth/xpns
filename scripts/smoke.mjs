import { chromium, expect } from "@playwright/test";
import { randomUUID } from "node:crypto";

// No test runner, retries, tracing, screenshots, videos, or raw error reporting.
let target;
try {
  target = new URL(process.env.SMOKE_URL);
  if (target.protocol !== "https:" || target.username || target.password
    || target.search || target.hash || target.pathname !== "/") throw new Error();
} catch {
  console.error("HTTPS target: FAIL (set SMOKE_URL to an HTTPS origin)");
  process.exit(1);
}
const origin = target.origin;
const local = ["localhost", "127.0.0.1", "[::1]"].includes(target.hostname);
if (process.env.SMOKE_LOCAL_TLS === "1" && !local) {
  console.error("TLS configuration: FAIL");
  process.exit(1);
}
if (!/^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{6}$/.test(process.env.XPNS_INVITATION_CODE ?? "")) {
  console.error("Set XPNS_INVITATION_CODE to an unused invitation (will be consumed).");
  process.exit(1);
}
let browser;
const contexts = [];
let stage = "browser";
async function check(name, action) {
  stage = name;
  await action();
  console.log(name + ": PASS");
}
function ok(value) { if (!value) throw new Error("check failed"); }
async function api(context, method, path, data, status = 200, suppliedOrigin = origin) {
  const response = await context.request.fetch(origin + path, {
    method, data, headers: suppliedOrigin === null ? {} : { Origin: suppliedOrigin },
    maxRetries: 0, maxRedirects: 0, timeout: 15_000,
  });
  ok(response.status() === status);
  return response;
}
async function history(context) {
  return (await (await api(context, "GET", "/api/expenses")).json()).expenses;
}
try {
  browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_EXECUTABLE || undefined,
  });
  for (let i = 0; i < 2; i++) contexts.push(await browser.newContext({
    ignoreHTTPSErrors: local && process.env.SMOKE_LOCAL_TLS === "1",
    serviceWorkers: "block",
  }));
  const [a, b] = contexts;
  const page = await a.newPage();
  const second = await b.newPage();
  page.setDefaultTimeout(15_000);
  second.setDefaultTimeout(15_000);
  await check("interface and health", async () => {
    await page.goto(origin);
    await expect(page.getByRole("button", { name: "Создать групповой бюджет" })).toBeVisible();
    const health = await (await api(a, "GET", "/api/health")).json();
    ok(health.status === "ok" && health.database === "ok");
  });
  await check("PWA manifest and icons", async () => {
    await expect(page.locator('link[rel="manifest"]')).toHaveAttribute("href", "/manifest.webmanifest");
    await expect(page.locator('link[rel="apple-touch-icon"]')).toHaveAttribute("href", "/icons/apple-touch-icon.png");
    const response = await api(a, "GET", "/manifest.webmanifest");
    ok(response.headers()["content-type"].includes("manifest+json"));
    const manifest = await response.json();
    ok(manifest.id === "/" && manifest.start_url === "/" && manifest.scope === "/"
      && manifest.display === "standalone" && manifest.lang === "ru"
      && manifest.name === "xpns — групповой бюджет" && manifest.short_name === "xpns");
    const icons = [
      ["/icons/icon-192.png", 192], ["/icons/icon-512.png", 512],
      ["/icons/maskable-512.png", 512], ["/icons/apple-touch-icon.png", 180],
    ];
    for (const [path, size] of icons) {
      const icon = await api(a, "GET", path);
      ok(icon.headers()["content-type"].includes("image/png"));
      const png = await icon.body();
      ok(png.subarray(0, 8).toString("hex") === "89504e470d0a1a0a"
        && png.readUInt32BE(16) === size && png.readUInt32BE(20) === size);
    }
  });
  let code;
  await check("create group and secure cookie", async () => {
    // Exactly one click; an uncertain response ends the scenario, never repeats creation.
    await page.getByLabel("Пригласительный код", { exact: true }).fill(process.env.XPNS_INVITATION_CODE);
    await page.getByRole("button", { name: "Создать групповой бюджет" }).click();
    stage = "created code";
    await expect(page.locator(".group-code")).toHaveText(/^XPNS-(?:[0-9A-F]{4}-){7}[0-9A-F]{4}$/);
    code = (await page.locator(".group-code").innerText()).trim();
    stage = "cookie attributes";
    const cookie = (await a.cookies(origin)).find(c => c.name === "xpns_session");
    stage = "cookie presence"; ok(cookie);
    stage = "cookie Secure"; ok(cookie.secure);
    stage = "cookie HttpOnly"; ok(cookie.httpOnly);
    stage = "cookie SameSite"; ok(cookie.sameSite === "Strict");
    stage = "open budget";
    await page.getByRole("button", { name: "Перейти в бюджет" }).click();
    await expect(page.getByRole("heading", { name: /^Расходы/ })).toBeVisible();
  });
  await check("restore session after reload", async () => {
    await page.reload();
    await expect(page.getByRole("heading", { name: /^Расходы/ })).toBeVisible();
    await api(a, "GET", "/api/session");
  });
  await check("second participant", async () => {
    await second.goto(origin);
    await second.getByRole("button", { name: "Войти по коду" }).click();
    await second.getByLabel("Код группы", { exact: true }).fill(code);
    await second.getByRole("button", { name: "Войти в бюджет" }).click();
    await expect(second.getByRole("heading", { name: /^Расходы/ })).toBeVisible();
    const firstGroup = (await (await api(a, "GET", "/api/session")).json()).group;
    const secondGroup = (await (await api(b, "GET", "/api/session")).json()).group;
    ok(firstGroup.id === secondGroup.id);
  });
  let expense;
  await check("shared create and read", async () => {
    const data = { operationId: randomUUID(), amount: 1000, description: "Smoke check", category: "other",
      date: new Date().toISOString().slice(0, 10) };
    await api(a, "POST", "/api/expenses", data, 201);
    const rows = await history(b);
    ok(rows.length === 1 && rows[0].description === data.description);
    expense = rows[0];
    await second.getByRole("button", { name: "Обновить", exact: true }).click();
    await expect(second.locator(".expense-row")).toHaveCount(1);
  });
  await check("CSRF missing and foreign Origin", async () => {
    for (const foreign of [null, "https://foreign.invalid"]) {
      for (const [method, path, data] of [
        ["POST", "/api/groups", {}],
        ["POST", "/api/session", { code }],
        ["DELETE", "/api/session", undefined],
        ["POST", "/api/expenses", { operationId: randomUUID(), amount: 1, description: "CSRF",
          category: "other", date: expense.date }],
        ["POST", "/api/expenses/import", { operationId: randomUUID(), expenses: [
          { amount: 1, description: "CSRF", category: "other", date: expense.date },
        ] }],
        ["PUT", "/api/expenses/" + expense.id, { ...expense, amount: 2 }],
        ["DELETE", "/api/expenses/" + expense.id, { version: expense.version }],
      ]) await api(a, method, path, data, 403, foreign);
    }
    await api(a, "GET", "/api/session");
    ok((await history(a)).length === 1);
  });
  await check("shared update and delete", async () => {
    await api(b, "PUT", "/api/expenses/" + expense.id, {
      amount: 2000, description: "Smoke updated", category: "other",
      date: expense.date, version: expense.version,
    });
    const rows = await history(a);
    ok(rows.length === 1 && rows[0].amount === 2000);
    await api(a, "DELETE", "/api/expenses/" + expense.id, { version: rows[0].version });
    ok((await history(b)).length === 0);
  });
  await check("logout", async () => {
    for (const p of [page, second]) {
      await p.getByRole("button", { name: "Открыть меню группы" }).click();
      await p.getByRole("button", { name: "Выйти из бюджета", exact: true }).click();
      await p.getByRole("dialog").getByRole("button", { name: "Выйти из бюджета", exact: true }).click();
      await expect(p.getByRole("button", { name: "Войти по коду" })).toBeVisible();
      await api(p.context(), "GET", "/api/session", undefined, 401);
    }
  });
} catch {
  console.error(stage + ": FAIL");
  process.exitCode = 1;
} finally {
  // Read current versions to clean up even when a mutation response was lost.
  // Contexts can only access the fresh smoke group; never use saved user sessions.
  let clean = true;
  for (const context of contexts) {
    try {
      const session = await context.request.get(origin + "/api/session", { maxRetries: 0, maxRedirects: 0, timeout: 15_000 });
      if (session.status() === 200) {
        try {
          for (const row of await history(context))
            await api(context, "DELETE", "/api/expenses/" + row.id, { version: row.version });
        } finally {
          await api(context, "DELETE", "/api/session");
        }
      } else ok(session.status() === 401);
    } catch { clean = false; }
    await context.close().catch(() => { clean = false; });
  }
  await browser?.close().catch(() => { clean = false; });
  console.log("cleanup: " + (clean ? "PASS" : "FAIL"));
  if (!clean) process.exitCode = 1;
}
