import { mkdir, rm, writeFile } from "node:fs/promises";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { tmpdir } from "node:os";
import { dirname, basename } from "node:path";

const state = process.env.XPNS_TEST_STATE;
if (!state || dirname(state) !== tmpdir() || !basename(state).startsWith("xpns-e2e-"))
  throw new Error("Expected an isolated system temporary directory");
let child;
let stopping = false;
let owned = false;
async function cleanup() {
  if (stopping) return;
  stopping = true;
  if (child && child.exitCode === null && child.signalCode === null) {
    child.kill("SIGTERM");
    await once(child, "exit");
  }
  if (owned) await rm(state, { recursive: true, force: true });
}
for (const signal of ["SIGTERM", "SIGINT"]) process.on(signal, async () => {
  await cleanup();
  process.exit(0);
});
try {
  await mkdir(state); // Exclusive: never reuse another run's database.
  owned = true;
  await writeFile(`${state}/.e2e-owned`, "xpns");
  child = spawn(process.execPath, ["node_modules/wrangler/bin/wrangler.js",
    "d1", "migrations", "apply", "DB", "--local", "--persist-to", state,
    "--config", "wrangler.jsonc"], { stdio: "inherit" });
  const [code] = await once(child, "exit");
  if (code !== 0) throw new Error("D1 migrations failed");
  child = spawn(process.execPath, ["node_modules/vite/bin/vite.js",
    "--host", "127.0.0.1", "--port", "5188", "--strictPort"],
    { stdio: "inherit", env: { ...process.env, XPNS_STATE_PATH: state } });
  const [serverCode] = await once(child, "exit");
  process.exitCode = serverCode ?? 1;
} finally {
  await cleanup();
}
