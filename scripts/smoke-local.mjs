// Explicit local verification only. The smoke command itself never starts a server.
import { mkdtemp, readFile, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { unstable_dev } from "wrangler";
const state = await mkdtemp(join(tmpdir(), "xpns-smoke-"));
let server;
async function run(args, env = process.env) {
  const child = spawn(process.execPath, args, { stdio: "inherit", env });
  const [code] = await once(child, "exit");
  if (code !== 0) throw new Error("Local verification failed");
}
try {
  await run(["node_modules/wrangler/bin/wrangler.js", "d1", "migrations", "apply", "DB",
    "--local", "--persist-to", state, "--config", "dist/worker/wrangler.json"]);
  const config = JSON.parse(await readFile("dist/worker/wrangler.json", "utf8"));
  config.main = resolve("dist/worker", config.main);
  config.assets.directory = resolve("dist/worker", config.assets.directory);
  // Vite emits dev.upstream_protocol=http. Match the HTTPS test listener.
  config.dev = { ...config.dev, upstream_protocol: "https" };
  const configPath = join(state, "wrangler.json");
  await writeFile(configPath, JSON.stringify(config));
  server = await unstable_dev(config.main, {
    config: configPath, persistTo: state, local: true, ip: "127.0.0.1", port: 0,
    inspectorPort: 0, logLevel: "none", localProtocol: "https",
    experimental: { disableExperimentalWarning: true, disableDevRegistry: true, watch: false },
  });
  await run(["scripts/smoke.mjs"], { ...process.env,
    SMOKE_URL: `https://${server.address}:${server.port}`, SMOKE_LOCAL_TLS: "1" });
} finally {
  await server?.stop();
  await rm(state, { recursive: true, force: true });
}
