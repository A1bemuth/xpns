import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const exec = promisify(execFile);
const root = fileURLToPath(new URL("../", import.meta.url));
const wrangler = join(root, "node_modules/wrangler/bin/wrangler.js");
export const deletionMigration = "0004_expense_soft_delete.sql";
export const firstMigration = "0001_families_and_expenses.sql";
export const expensesMigration = "0003_expense_operations.sql";
export const authMigration = "0002_family_auth.sql";

export async function localD1(t) {
  const directory = await mkdtemp(join(tmpdir(), "vmeste-d1-test-"));
  const state = join(directory, "state");
  const migrations = join(directory, "migrations");
  const configPath = join(directory, "wrangler.json");
  await mkdir(migrations);
  const config = JSON.parse((await readFile(join(root, "wrangler.jsonc"), "utf8"))
    .replace(/^\s*\/\/.*$/gm, ""));
  config.main = join(root, "worker/index.ts");
  delete config.$schema;
  delete config.assets;
  config.d1_databases[0].migrations_dir = migrations;
  await writeFile(configPath, JSON.stringify(config));
  let server;
  t.after(async () => {
    try { await server?.stop(); }
    finally { await rm(directory, { recursive: true, force: true }); }
  });
  const run = (...args) => exec(process.execPath, [wrangler, ...args], {
    cwd: root,
    env: { ...process.env, CI: "1", WRANGLER_SEND_METRICS: "false" },
    timeout: 30_000,
    maxBuffer: 4 * 1024 * 1024,
  });
  const local = ["--local", "--config", configPath, "--persist-to", state];
  return {
    stage: (name) => copyFile(join(root, "migrations", name), join(migrations, name)),
    migrate: () => run("d1", "migrations", "apply", "DB", ...local),
    query: async (sql) => {
      const { stdout } = await run("d1", "execute", "DB", ...local, "--json", "--command", sql);
      const results = JSON.parse(stdout);
      for (const result of results) assert.equal(result.success, true);
      return results.map((result) => result.results);
    },
    start: async (protocol = "http") => {
      await server?.stop();
      const { unstable_dev } = await import("wrangler");
      server = await unstable_dev(config.main, {
        config: configPath, persistTo: state, local: true, ip: "127.0.0.1", port: 0,
        inspectorPort: 0, logLevel: "none", localProtocol: protocol,
        experimental: { disableExperimentalWarning: true, disableDevRegistry: true, watch: false },
      });
      return `${protocol}://${server.address}:${server.port}`;
    },
  };
}
