import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { setTimeout as pause } from "node:timers/promises";

const uuidPattern = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;

function identifier(env, key, pattern) {
  const value = env[key];
  if (!value || !pattern.test(value) || /^0+(?:-0+)*$/.test(value))
    throw new Error("Set the production variable " + key + ".");
  return value;
}

export function readProductionTarget(env) {
  const accountId = identifier(env, "CLOUDFLARE_ACCOUNT_ID", /^[a-f0-9]{32}$/i).toLowerCase();
  const expectedDatabaseId = env.XPNS_D1_DATABASE_ID
    ? identifier(env, "XPNS_D1_DATABASE_ID", uuidPattern).toLowerCase()
    : undefined;
  const workerName = identifier(env, "XPNS_WORKER_NAME", /^[a-z0-9]+(?:-[a-z0-9]+)*$/);
  let origin;
  try {
    origin = new URL(env.XPNS_PRODUCTION_ORIGIN);
    if (origin.protocol !== "https:" || origin.username || origin.password || origin.pathname !== "/" ||
      origin.search || origin.hash) throw new Error();
  } catch {
    throw new Error("Set XPNS_PRODUCTION_ORIGIN to the existing application's HTTPS origin.");
  }
  return { accountId, expectedDatabaseId, workerName, origin: origin.origin };
}

export async function verifyProductionTarget(target, token, fetcher = fetch) {
  if (!token) throw new Error("Set the CLOUDFLARE_API_TOKEN environment secret.");
  const base = `https://api.cloudflare.com/client/v4/accounts/${target.accountId}`;
  const worker = `/workers/scripts/${encodeURIComponent(target.workerName)}`;
  async function get(path, label) {
    let body;
    try {
      const response = await fetcher(base + path, {
        headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
        redirect: "error", signal: AbortSignal.timeout(15_000),
      });
      if (response.ok) body = await response.json();
    } catch { /* Do not echo tokens, URLs or API response contents. */ }
    if (body?.success !== true || !body.result)
      throw new Error(`Could not verify existing Cloudflare ${label}. Check the target and token permissions.`);
    return body.result;
  }
  // The latest uploaded version may be a preview, or may have been rolled back.
  // Read the first (active) deployment, then the resources of its serving version.
  const deployments = await get(worker + "/deployments", "Worker deployment");
  const versions = deployments.deployments?.[0]?.versions;
  const version = Array.isArray(versions) && versions[0];
  if (versions?.length !== 1 || version?.percentage !== 100 ||
    typeof version.version_id !== "string" || !uuidPattern.test(version.version_id))
    throw new Error("Expected one existing Worker version serving 100% of traffic. Refusing to deploy.");
  const live = await get(worker + "/versions/" + version.version_id, "Worker version");
  const bindings = live.resources?.bindings;
  const db = Array.isArray(bindings) && bindings.find((item) => item?.name === "DB");
  const bindingId = db?.database_id ?? db?.id;
  if (db?.type !== "d1" || typeof bindingId !== "string" || !uuidPattern.test(bindingId)
    || /^0+(?:-0+)*$/.test(bindingId))
    throw new Error("The existing Worker does not have a usable D1 binding named DB. Refusing to deploy.");
  const databaseId = bindingId.toLowerCase();
  if (target.expectedDatabaseId && databaseId !== target.expectedDatabaseId)
    throw new Error("The existing Worker's DB binding does not match XPNS_D1_DATABASE_ID. Refusing to deploy.");
  const database = await get("/d1/database/" + databaseId, "D1 database");
  if (typeof database.uuid !== "string" || database.uuid.toLowerCase() !== databaseId
    || typeof database.name !== "string" || !database.name)
    throw new Error("The existing Cloudflare database does not match the production target.");
  const subdomain = await get(worker + "/subdomain", "workers.dev setting");
  if (typeof subdomain.enabled !== "boolean")
    throw new Error("Could not verify the current workers.dev setting. Refusing to change it.");
  return {
    databaseId, databaseName: database.name, workersDev: subdomain.enabled,
    previewUrls: typeof subdomain.previews_enabled === "boolean" ? subdomain.previews_enabled : undefined,
  };
}

export function createCloudConfig(template, target, current) {
  return {
    ...template,
    account_id: target.accountId,
    name: target.workerName,
    workers_dev: current.workersDev,
    ...(current.previewUrls === undefined ? {} : { preview_urls: current.previewUrls }),
    keep_vars: true,
    d1_databases: [{
      binding: "DB",
      database_name: current.databaseName,
      database_id: current.databaseId,
      migrations_dir: "migrations",
    }],
  };
}

export async function checkProductionHealth(origin, fetcher = fetch, wait = pause) {
  const url = new URL("/api/health", origin);
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      const response = await fetcher(url, {
        cache: "no-store", redirect: "error", signal: AbortSignal.timeout(5_000),
      });
      if (response.ok) {
        const body = await response.json();
        if (body.status === "ok" && body.database === "ok") return;
      }
    } catch { /* Retry a read without recording production response bodies. */ }
    if (attempt < 4) await wait(3_000);
  }
  throw new Error("Production /api/health did not confirm a healthy Worker and database.");
}

async function main() {
  const target = readProductionTarget(process.env);
  const command = process.argv[2];
  if (command === "prepare" || command === "recheck") {
    const current = await verifyProductionTarget(target, process.env.CLOUDFLARE_API_TOKEN);
    const template = JSON.parse((await readFile("wrangler.cloud.example.jsonc", "utf8")).replace(/^\s*\/\/.*$/gm, ""));
    const config = JSON.stringify(createCloudConfig(template, target, current), null, 2) + "\n";
    if (command === "prepare") {
      await writeFile("wrangler.cloud.jsonc", config, { flag: "wx", mode: 0o600 });
      console.log("Verified existing Worker target and D1 binding; Cloudflare config prepared.");
    } else {
      if (await readFile("wrangler.cloud.jsonc", "utf8") !== config)
        throw new Error("The live Cloudflare target changed after the build. Start a new workflow run.");
      console.log("Cloudflare target still matches the release artifact.");
    }
  } else if (command === "health") {
    await checkProductionHealth(target.origin);
    console.log("Production /api/health is healthy.");
  } else {
    throw new Error("Use the prepare, recheck or health command.");
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
