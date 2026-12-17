import assert from "node:assert/strict";
import test from "node:test";
import {
  checkProductionHealth, createCloudConfig, readProductionTarget, verifyProductionTarget,
} from "../scripts/cloud-release.mjs";

const databaseId = "12345678-1234-1234-1234-123456789abc";
const env = {
  CLOUDFLARE_ACCOUNT_ID: "1".repeat(32),
  XPNS_WORKER_NAME: "xpns-test",
  XPNS_PRODUCTION_ORIGIN: "https://test.example/",
};
const target = readProductionTarget(env);
const respond = (result) => Response.json({ success: true, result });
const versionId = "de25d05f-f964-4403-8d81-5419bb41b672";
const deployment = { deployments: [{ versions: [{ version_id: versionId, percentage: 100 }] }] };
const settings = (id = databaseId) => ({ resources: { bindings: [{ type: "d1", name: "DB", database_id: id }] } });
const asLive = (otherwise) => async (url) =>
  url.endsWith("/deployments") ? respond(deployment) : otherwise(url);

test("requires a specific account and Worker name, and accepts only a bare HTTPS origin", () => {
  assert.equal(target.origin, "https://test.example");
  for (const patch of [
    { CLOUDFLARE_ACCOUNT_ID: "" }, { CLOUDFLARE_ACCOUNT_ID: "0".repeat(32) },
    { XPNS_WORKER_NAME: "../worker" }, { XPNS_WORKER_NAME: "" },
    { XPNS_D1_DATABASE_ID: "0".repeat(36) }, { XPNS_PRODUCTION_ORIGIN: "http://test.example" },
    { XPNS_PRODUCTION_ORIGIN: "https://a:b@test.example" },
    { XPNS_PRODUCTION_ORIGIN: "https://test.example/path?test=yes" },
  ]) assert.throws(() => readProductionTarget({ ...env, ...patch }));
});

test("derives production from existing Worker binding and preserves workers.dev setting", async () => {
  const paths = [];
  const existing = await verifyProductionTarget(target, "fake-test-token", async (url, options) => {
    assert.equal(options.headers.Authorization, "Bearer fake-test-token");
    assert.equal(options.redirect, "error");
    assert.equal(options.method, undefined);
    const { origin, pathname } = new URL(url);
    assert.equal(origin, "https://api.cloudflare.com");
    paths.push(pathname);
    if (pathname.endsWith("/deployments")) return respond(deployment);
    if (pathname.endsWith("/versions/" + versionId)) return respond(settings());
    if (pathname.endsWith("/subdomain")) return respond({ enabled: false, previews_enabled: true });
    return respond({ uuid: databaseId, name: "existing-test-db" });
  });
  const base = `/client/v4/accounts/${target.accountId}`;
  assert.deepEqual(paths, [
    base + "/workers/scripts/xpns-test/deployments",
    base + "/workers/scripts/xpns-test/versions/" + versionId,
    base + "/d1/database/" + databaseId,
    base + "/workers/scripts/xpns-test/subdomain",
  ]);
  const generated = createCloudConfig({ name: "placeholder", main: "worker/index.ts" }, target, existing);
  assert.deepEqual(generated, {
    name: "xpns-test", main: "worker/index.ts", account_id: target.accountId, workers_dev: false, preview_urls: true, keep_vars: true,
    d1_databases: [{ binding: "DB", database_name: "existing-test-db", database_id: databaseId, migrations_dir: "migrations" }],
  });
});

test("rejects missing token, missing Worker or binding, and an unexpected database ID", async () => {
  await assert.rejects(verifyProductionTarget(target, "", () => assert.fail("no network")), /TOKEN/);
  await assert.rejects(verifyProductionTarget(target, "fake", async () => new Response(null, { status: 404 })), /existing Cloudflare Worker deployment/);
  await assert.rejects(verifyProductionTarget(target, "fake", asLive(() => respond({ resources: { bindings: [] } }))), /binding named DB/);
  await assert.rejects(verifyProductionTarget(target, "fake", asLive(() => respond(settings("00000000-0000-0000-0000-000000000000")))), /binding named DB/);
  await assert.rejects(verifyProductionTarget({ ...target, expectedDatabaseId: "different" }, "fake",
    asLive(() => respond(settings()))), /does not match XPNS_D1_DATABASE_ID/);
});

test("deploy fails closed if the live workers.dev state or D1 cannot be verified", async () => {
  const missingDatabase = asLive((url) => url.endsWith("/versions/" + versionId)
    ? respond(settings()) : new Response(null, { status: 404 }));
  await assert.rejects(verifyProductionTarget(target, "fake", missingDatabase), /existing Cloudflare D1 database/);
  const missingSubdomain = asLive((url) => url.endsWith("/versions/" + versionId)
    ? respond(settings()) : url.endsWith(databaseId)
      ? respond({ uuid: databaseId, name: "live-test" }) : respond({}));
  await assert.rejects(verifyProductionTarget(target, "fake", missingSubdomain), /current workers.dev setting/);
});

test("will not take over an existing gradual deployment", async () => {
  await assert.rejects(verifyProductionTarget(target, "fake", async () =>
    respond({ deployments: [{ versions: [{ version_id: versionId, percentage: 50 },
      { version_id: databaseId, percentage: 50 }] }] })), /100% of traffic/);
});

test("health retries GET only, uses no production token, and requires healthy database", async () => {
  let attempts = 0;
  let pauses = 0;
  await checkProductionHealth(target.origin, async (url, options) => {
    assert.equal(url.href, "https://test.example/api/health");
    assert.equal(options.method, undefined);
    assert.equal(options.headers, undefined);
    assert.equal(options.redirect, "error");
    return ++attempts > 1 ? Response.json({ status: "ok", database: "ok" }) : new Response(null, { status: 503 });
  }, async () => { pauses++; });
  assert.equal(attempts, 2);
  assert.equal(pauses, 1);
  await assert.rejects(checkProductionHealth(target.origin,
    async () => Response.json({ status: "ok", database: "unavailable" }), async () => {}), /did not confirm/);
});
