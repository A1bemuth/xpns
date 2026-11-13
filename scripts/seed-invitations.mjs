import { randomInt } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const remote = process.argv.includes("--remote");
if (process.argv.slice(2).some(arg => arg !== "--remote")) throw new Error("Only --remote is supported");
const args = ["node_modules/wrangler/bin/wrangler.js", "d1", "execute", "DB",
  remote ? "--remote" : "--local", "--config", remote ? "wrangler.cloud.jsonc" : "wrangler.jsonc",
  ...remote ? [] : ["--persist-to", ".wrangler/xpns-state"]];
const rows = JSON.parse(execFileSync(process.execPath, [...args, "--json", "--command", "SELECT count(*) AS n FROM invitations"], { encoding: "utf8" }));
const count = rows[0].results[0].n;
if (count === 20) { console.log("Already initialized."); process.exit(0); }
if (count !== 0) throw new Error("Expected an empty invitation table");
const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const codes = new Set();
while (codes.size < 20) codes.add(Array.from({length: 6}, () => alphabet[randomInt(alphabet.length)]).join(""));
const directory = mkdtempSync(join(tmpdir(), "xpns-invitations-"));
try {
  const file = join(directory, "seed.sql");
  // A single statement prevents partially populated batches.
  writeFileSync(file, "WITH seed(code, created_at) AS (VALUES " +
    [...codes].map(code => "('" + code + "', " + Date.now() + ")").join(",") +
    ") INSERT INTO invitations(code, created_at) SELECT code, created_at FROM seed WHERE NOT EXISTS (SELECT 1 FROM invitations);", { mode: 0o600 });
  execFileSync(process.execPath, [...args, "--file", file], { stdio: "pipe" });
  console.log("Initialized. Read invitations from D1 to distribute them.");
} finally { rmSync(directory, { recursive: true, force: true }); }
