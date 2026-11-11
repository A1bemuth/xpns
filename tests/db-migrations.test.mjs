import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { categories, MAX_AMOUNT, TIME_ZONE } from "../src/model.ts";

const exec = promisify(execFile);
const root = fileURLToPath(new URL("../", import.meta.url));
const wrangler = join(root, "node_modules/wrangler/bin/wrangler.js");
const timestamp = "2026-11-11T17:00:00.000Z";
const family = {
  id: "family-1",
  currency: "VND",
  time_zone: TIME_ZONE,
  created_at: timestamp,
};
const expense = {
  id: "expense-1",
  family_id: family.id,
  amount: MAX_AMOUNT,
  description: "Покупки для семьи",
  category: "groceries",
  date: "2026-11-12",
  version: 1,
  created_at: timestamp,
  updated_at: timestamp,
};

function literal(value) {
  if (value === null) return "NULL";
  if (typeof value === "number") return String(value);
  return `'${value.replaceAll("'", "''")}'`;
}

function insert(table, row) {
  return `INSERT INTO ${table} (${Object.keys(row).join(", ")})
    VALUES (${Object.values(row).map(literal).join(", ")});`;
}

test("D1 migrations and storage constraints", { timeout: 240_000 }, async (t) => {
  const state = await mkdtemp(join(tmpdir(), "vmeste-d1-test-"));
  t.after(() => rm(state, { recursive: true, force: true }));

  const run = (...args) => exec(process.execPath, [wrangler, ...args], {
    cwd: root,
    env: { ...process.env, CI: "1", WRANGLER_SEND_METRICS: "false" },
    timeout: 30_000,
  });
  const local = ["--local", "--config", "wrangler.jsonc", "--persist-to", state];
  const migrate = () => run("d1", "migrations", "apply", "DB", ...local);
  const query = async (sql) => {
    const { stdout } = await run("d1", "execute", "DB", ...local, "--json", "--command", sql);
    const results = JSON.parse(stdout);
    for (const result of results) assert.equal(result.success, true);
    return results.map((result) => result.results);
  };

  await t.test("applies to an empty database and round-trips a family and expense", async () => {
    await migrate();
    assert.deepEqual(await query("SELECT * FROM families; SELECT * FROM expenses;"), [[], []]);
    // Exercise family defaults, and keep the expense date distinct from its UTC timestamp.
    await query(insert("families", { id: family.id, created_at: timestamp }) + insert("expenses", expense));
    assert.deepEqual(await query("SELECT * FROM families; SELECT * FROM expenses;"), [[family], [expense]]);
  });

  await t.test("reapplying migrations preserves rows and records the migration only once", async () => {
    await migrate();
    assert.deepEqual(await query("SELECT * FROM families; SELECT * FROM expenses;"), [[family], [expense]]);
    assert.deepEqual(await query("SELECT name FROM d1_migrations;"), [[{ name: "0001_families_and_expenses.sql" }]]);
  });

  await t.test("requires every field and indexes family history in date/creation order", async () => {
    const [familyColumns, expenseColumns, indexColumns] = await query(`
      PRAGMA table_info(families);
      PRAGMA table_info(expenses);
      PRAGMA index_info(expenses_family_date_created_at);
    `);
    for (const column of [...familyColumns, ...expenseColumns]) assert.equal(column.notnull, 1, column.name);
    assert.deepEqual(indexColumns.map((column) => column.name), ["family_id", "date", "created_at"]);
  });

  await t.test("accepts all model categories, amount bounds, empty/140-character descriptions and leap dates", async () => {
    const rows = categories.map(({ id }, index) => ({
      ...expense,
      id: `valid-${id}`,
      category: id,
      amount: index % 2 ? MAX_AMOUNT : 1,
      description: index % 2 ? "я".repeat(140) : "",
      date: ["1900-01-01", "2100-12-31", "2028-02-29"][index % 3],
      version: index + 1,
    }));
    await query(rows.map((row) => insert("expenses", row)).join("\n"));
    const [actual] = await query("SELECT * FROM expenses WHERE id LIKE 'valid-%' ORDER BY id;");
    assert.deepEqual(actual, rows.sort((a, b) => a.id.localeCompare(b.id)));
  });

  const invalidExpenses = [
    ["unknown family", { family_id: "missing-family" }, /FOREIGN KEY constraint failed/i],
    ["unknown category", { category: "travel" }],
    ...[0, -1, MAX_AMOUNT + 1, 1.5, "invalid"].map((amount) => [`amount ${amount}`, { amount }]),
    ...[0, -1, 1.5, "invalid"].map((version) => [`version ${version}`, { version }]),
    ["description longer than 140 characters", { description: "я".repeat(141) }],
    ["null description", { description: null }],
    ...["2026-02-30", "2026-13-01", "2026-1-01", "2026-11-12T00:00:00Z", "1899-12-31", "2101-01-01"]
      .map((date) => [`date ${date}`, { date }]),
  ];
  for (const [name, changes, error = /constraint failed|cannot store .* in .* column/i] of invalidExpenses) {
    await t.test(`rejects ${name}`, async () => {
      await assert.rejects(query(insert("expenses", { ...expense, id: "invalid-expense", ...changes })),
        (failure) => {
          assert.match(`${failure.stdout}\n${failure.stderr}`, error);
          return true;
        });
    });
  }

  for (const changes of [{ currency: "USD" }, { time_zone: "UTC" }]) {
    await t.test(`rejects unsupported family ${Object.keys(changes)[0]}`, async () => {
      await assert.rejects(query(insert("families", { ...family, id: "invalid-family", ...changes })),
        (failure) => {
          assert.match(`${failure.stdout}\n${failure.stderr}`, /CHECK constraint failed/i);
          return true;
        });
    });
  }

  await t.test("failed inserts leave no rows", async () => {
    assert.deepEqual(await query("SELECT * FROM expenses WHERE id = 'invalid-expense'; SELECT * FROM families WHERE id = 'invalid-family';"), [[], []]);
  });
});
