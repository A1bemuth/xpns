import { newInvitation } from "./e2e/new-invitation";
import { expect, test } from "@playwright/test";

// These requests go through the Vite/Worker server and its real local D1 binding.
test("creates a group and logs in against the dev server database", async ({ request, baseURL }) => {
  const headers = { Origin: baseURL! };
  const created = await request.post("/api/groups", { headers, data: { invitationCode: await newInvitation() } });
  expect(created.status()).toBe(201);
  const { group, code } = await created.json();

  const restored = await request.get("/api/session");
  expect(restored.status()).toBe(200);
  expect((await restored.json()).group).toEqual(group);

  const logout = await request.delete("/api/session", { headers });
  expect(logout.status()).toBe(200);
  expect((await request.get("/api/session")).status()).toBe(401);

  const login = await request.post("/api/session", { headers, data: { code } });
  expect(login.status()).toBe(200);
  expect((await login.json()).group).toEqual(group);
  const expenses = await request.get("/api/expenses");
  expect(expenses.status()).toBe(200);
  expect(await expenses.json()).toEqual({ expenses: [] });
});

test("health check queries local D1", async ({ request }) => {
  const response = await request.get("/api/health");

  expect(response.status()).toBe(200);
  expect(response.headers()["content-type"]).toContain("application/json");
  expect(await response.json()).toEqual({ status: "ok", database: "ok" });
});

for (const path of ["/api", "/api/unknown", "/api/unknown/nested", "/api/health/unknown"]) {
  test(`unknown route ${path} returns JSON even for browser navigation`, async ({ request }) => {
    const response = await request.get(path, {
      headers: { Accept: "text/html", "Sec-Fetch-Mode": "navigate" },
    });

    expect(response.status()).toBe(404);
    expect(response.headers()["content-type"]).toContain("application/json");
    expect(await response.json()).toEqual({ error: "Not found" });
  });
}

test("health check only handles GET", async ({ request }) => {
  const response = await request.post("/api/health");

  expect(response.status()).toBe(404);
  expect(await response.json()).toEqual({ error: "Not found" });
});
