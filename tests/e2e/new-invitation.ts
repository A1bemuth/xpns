import { randomInt } from "node:crypto";
import { readdir, readFile, realpath } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";


// No arbitrary SQL or database path: only the current run's marked temporary D1.
export async function newInvitation() {
  const state = await realpath(process.env.XPNS_TEST_STATE!);
  if (dirname(state) !== await realpath(tmpdir()) ||
      !/^xpns-e2e-[0-9a-f-]+$/.test(basename(state)) ||
      await readFile(`${state}/.e2e-owned`, "utf8") !== "xpns")
    throw new Error("Refusing to modify a non-test database");
  const directory = join(state, "v3/d1/miniflare-D1DatabaseObject");
  const databases = (await readdir(directory)).filter(name => /^[0-9a-f]+\.sqlite$/.test(name));
  if (databases.length !== 1) throw new Error("Expected exactly one temporary D1 database");
  const database = await realpath(join(directory, databases[0]));
  if (dirname(database) !== directory) throw new Error("Database must stay inside test state");
  const db = new DatabaseSync(database);
  try {
    // Wait for concurrent Worker writes without starting another workerd instance.
    db.exec("PRAGMA busy_timeout = 10000");
    const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    const code = Array.from({ length: 6 }, () => alphabet[randomInt(32)]).join("");
    db.prepare("INSERT INTO invitations(code, created_at) VALUES (?, ?)").run(code, Date.now());
    return code;
  } finally {
    db.close();
  }
}
