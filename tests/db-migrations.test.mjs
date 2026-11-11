import assert from "node:assert/strict";
import { test } from "node:test";
import { categories, MAX_AMOUNT, TIME_ZONE } from "../src/model.ts";
import { localD1, firstMigration, authMigration, expensesMigration, deletionMigration } from "./local-d1.mjs";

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
  const { stage, migrate, query } = await localD1(t);
  await stage(firstMigration);

  await t.test("applies to an empty database and round-trips a family and expense", async () => {
    await migrate();
    assert.deepEqual(await query("SELECT * FROM families; SELECT * FROM expenses;"), [[], []]);
    // Exercise family defaults, and keep the expense date distinct from its UTC timestamp.
    await query(insert("families", { id: family.id, created_at: timestamp }) + insert("expenses", expense));
    assert.deepEqual(await query("SELECT * FROM families; SELECT * FROM expenses;"), [[family], [expense]]);
  });

  await t.test("upgrades the populated first schema without changing families or expenses", async () => {
    await stage(authMigration);
    await migrate();
    assert.deepEqual(await query("SELECT * FROM families; SELECT * FROM expenses;"), [[family], [expense]]);
    assert.deepEqual(await query("SELECT * FROM family_access_codes; SELECT * FROM sessions;"), [[], []]);
  });

  await t.test("expense operations migration preserves existing rows", async () => {
    await stage(expensesMigration);
    await migrate();
    assert.deepEqual(await query("SELECT * FROM families; SELECT * FROM expenses; SELECT * FROM expense_operations;"), [[family], [expense], []]);
  });

  const operation = {
    family_id: family.id, operation_id: "existing-operation",
    request_json: '{"amount":1}', response_json: '{"expense":{"id":"expense-1","version":1}}',
    expense_id: expense.id,
  };
  await t.test("soft deletion migration preserves expenses and saved operation responses", async () => {
    await query(insert("expense_operations", operation));
    await stage(deletionMigration);
    await migrate();
    expense.deleted_at = null;
    assert.deepEqual(await query("SELECT * FROM expenses; SELECT * FROM expense_operations;"), [[expense], [operation]]);
  });

  await t.test("reapplying migrations preserves rows and records each migration only once", async () => {
    await migrate();
    assert.deepEqual(await query("SELECT * FROM families; SELECT * FROM expenses;"), [[family], [expense]]);
    assert.deepEqual(await query("SELECT * FROM expense_operations;"), [[operation]]);
    assert.deepEqual(await query("SELECT name FROM d1_migrations ORDER BY id;"),
      [[{ name: firstMigration }, { name: authMigration }, { name: expensesMigration }, { name: deletionMigration }]]);
  });

  await t.test("requires every field and indexes family history in date/creation order", async () => {
    const [familyColumns, expenseColumns, indexColumns] = await query(`
      PRAGMA table_info(families);
      PRAGMA table_info(expenses);
      PRAGMA index_info(expenses_family_date_created_at);
    `);
    for (const column of [...familyColumns, ...expenseColumns]) assert.equal(column.notnull, column.name === "deleted_at" ? 0 : 1, column.name);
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

  const access = { family_id: family.id, code_hash: "a".repeat(64), created_at: 1 };
  const session = { id: "session-1", family_id: family.id, token_hash: "b".repeat(64), created_at: 1, expires_at: 2, revoked: 0 };
  await t.test("auth tables require fields, enforce foreign keys and index lookups and expiry", async () => {
    await query(insert("family_access_codes", access) + insert("sessions", session));
    assert.deepEqual(await query("SELECT * FROM family_access_codes; SELECT * FROM sessions;"), [[access], [session]]);
    const [codes, sessions, limits, familyIndex, expiryIndex, limitExpiryIndex, codeKeys, sessionKeys] = await query(`
      PRAGMA table_info(family_access_codes); PRAGMA table_info(sessions); PRAGMA table_info(login_rate_limits);
      PRAGMA index_info(sessions_family_id); PRAGMA index_info(sessions_expires_at);
      PRAGMA index_info(login_rate_limits_expires_at);
      PRAGMA foreign_key_list(family_access_codes); PRAGMA foreign_key_list(sessions);
    `);
    for (const column of [...codes, ...sessions, ...limits]) assert.equal(column.notnull, 1, column.name);
    assert.deepEqual(familyIndex.map((c) => c.name), ["family_id"]);
    assert.deepEqual(expiryIndex.map((c) => c.name), ["expires_at"]);
    assert.deepEqual(limitExpiryIndex.map((c) => c.name), ["expires_at"]);
    for (const keys of [codeKeys, sessionKeys]) {
      assert.equal(keys[0].table, "families");
      assert.equal(keys[0].from, "family_id");
      assert.equal(keys[0].to, "id");
    }
    await query(insert("families", { id: "family-2", created_at: timestamp }));
  });

  const invalidAuth = [
    ["code references a missing family", "family_access_codes", { ...access, family_id: "missing" }],
    ["one code per family", "family_access_codes", { ...access, code_hash: "c".repeat(64) }],
    ["unique code hash", "family_access_codes", { ...access, family_id: "family-2" }],
    ["invalid code hash", "family_access_codes", { ...access, family_id: "family-2", code_hash: "z".repeat(64) }],
    ["session references a missing family", "sessions", { ...session, id: "new", token_hash: "c".repeat(64), family_id: "missing" }],
    ["unique session ID", "sessions", { ...session, token_hash: "c".repeat(64) }],
    ["unique token hash", "sessions", { ...session, id: "new" }],
    ["invalid token hash", "sessions", { ...session, id: "new", token_hash: "raw-token" }],
    ["positive session lifetime", "sessions", { ...session, id: "new", token_hash: "c".repeat(64), expires_at: 1 }],
    ["nonnegative creation time", "sessions", { ...session, id: "new", token_hash: "c".repeat(64), created_at: -1 }],
    ["boolean revocation", "sessions", { ...session, id: "new", token_hash: "c".repeat(64), revoked: 2 }],
    ["bounded attempt count", "login_rate_limits", { key_hash: "d".repeat(64), attempts: 12, expires_at: 1 }],
  ];
  for (const [name, table, row] of invalidAuth) {
    await t.test(`auth constraint: ${name}`, async () => {
      await assert.rejects(query(insert(table, row)), (error) => {
        assert.match(`${error.stdout}\n${error.stderr}`, /constraint failed/i);
        return true;
      });
    });
  }
});
