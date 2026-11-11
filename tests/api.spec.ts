import { expect, test } from "@playwright/test";

// These requests go through the Vite/Worker server and its real local D1 binding.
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
