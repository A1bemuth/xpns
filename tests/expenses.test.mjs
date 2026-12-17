import assert from "node:assert/strict";
import { test } from "node:test";
import { client } from "./http-client.mjs";
import { localD1, firstMigration, authMigration, expensesMigration, deletionMigration } from "./local-d1.mjs";

const input = { amount: 185000, description: "Фрукты", category: "groceries", date: "2028-02-29", operationId: "purchase-1" };
const counts = "SELECT count(*) AS n FROM expenses; SELECT count(*) AS n FROM expense_operations;";

test("expenses through a real Worker and isolated D1", { timeout: 240_000 }, async (t) => {
  const db = await localD1(t);
  for (const migration of [firstMigration, authMigration, expensesMigration, deletionMigration]) await db.stage(migration);
  await db.stage("0005_invitations.sql");
  await db.migrate();
  let invitationIndex = 0;
  const invitation = async () => {
    const code = "AAAAA" + "BCDEFGHJKLMNPQRSTUVWXYZ"[invitationIndex++];
    await db.query("INSERT INTO invitations(code, created_at) VALUES ('" + code + "', 1)");
    return { invitationCode: code };
  };
  let origin = await db.start();
  const a = client(() => origin), b = client(() => origin), other = client(() => origin);
  const group = await a.send("/api/groups", "POST", await invitation());
  assert.equal((await b.send("/api/session", "POST", { code: group.body.code })).status, 200);
  await other.send("/api/groups", "POST", await invitation());
  const post = (who, data = input, headers) => who.send("/api/expenses", "POST", data, headers);
  let created;

  await t.test("creates server fields, shares between sessions and isolates groups", async () => {
    assert.deepEqual((await b.send("/api/expenses")).body, { expenses: [] });
    const before = Date.now();
    created = await post(a);
    assert.equal(created.status, 201);
    const { operationId, ...fields } = input;
    const expense = created.body.expense;
    assert.deepEqual(expense, { ...fields, id: expense.id, version: 1, createdAt: expense.createdAt });
    assert.match(expense.id, /^[0-9a-f-]{36}$/);
    assert.ok(Date.parse(expense.createdAt) >= before && Date.parse(expense.createdAt) <= Date.now());
    assert.deepEqual((await b.send("/api/expenses")).body, { expenses: [expense] });
    assert.deepEqual((await other.send("/api/expenses")).body, { expenses: [] });
    const [[row]] = await db.query("SELECT * FROM expenses;");
    assert.equal(row.group_id, group.body.group.id);
    assert.equal(row.updated_at, expense.createdAt);
    const independent = await post(other, { ...input, amount: 1 });
    assert.equal(independent.status, 201);
    assert.notEqual(independent.body.expense.id, expense.id);
    assert.deepEqual((await a.send("/api/expenses")).body, { expenses: [expense] });
  });

  await t.test("replays exact success across sessions/restart and rejects each changed field", async () => {
    const reordered = Object.fromEntries(Object.entries(input).reverse());
    assert.deepEqual((await post(b, reordered)).body, created.body);
    origin = await db.start();
    const replay = await post(b);
    assert.equal(replay.status, 201);
    assert.deepEqual(replay.body, created.body);
    for (const change of [{ amount: 2 }, { description: " Фрукты" }, { category: "other" }, { date: "2026-01-01" }]) {
      const conflict = await post(b, { ...input, ...change });
      assert.equal(conflict.status, 409);
      assert.deepEqual(conflict.body, { error: "operation_conflict" });
    }
    assert.deepEqual(await db.query(counts), [[{ n: 2 }], [{ n: 2 }]]);
  });

  await t.test("parallel identical and conflicting operations create exactly one expense", async () => {
    const before = (await a.send("/api/expenses")).body.expenses.length;
    const replies = await Promise.all(Array.from({ length: 12 }, (_, i) => post(i % 2 ? a : b, { ...input, operationId: "parallel" })));
    for (const reply of replies) {
      assert.equal(reply.status, 201);
      assert.deepEqual(reply.body, replies[0].body);
    }
    const race = await Promise.all(Array.from({ length: 12 }, (_, i) => post(i % 2 ? a : b, { ...input, operationId: "race", amount: i % 2 + 1 })));
    assert.equal(race.filter((r) => r.status === 201).length, 6);
    assert.equal(race.filter((r) => r.status === 409).length, 6);
    const successes = race.filter((r) => r.status === 201);
    for (const reply of successes) assert.deepEqual(reply.body, successes[0].body);
    assert.equal((await a.send("/api/expenses")).body.expenses.length, before + 2);
  });

  await t.test("rejects unauthorized requests and CSRF without writes", async () => {
    const before = await db.query(counts);
    for (const Cookie of [null, "xpns_session=bad", `xpns_session=${"f".repeat(64)}`, `${a.cookie}; ${a.cookie}`]) {
      for (const method of ["GET", "POST"]) {
        const reply = await a.send("/api/expenses", method, method === "POST" ? input : undefined, { Cookie });
        assert.equal(reply.status, 401);
        assert.deepEqual(reply.body, { error: "unauthorized" });
      }
    }
    for (const headers of [{ Origin: null }, { Origin: "null" }, { Origin: "https://evil.example" }, { "Sec-Fetch-Site": "cross-site" }, { "Sec-Fetch-Site": "same-site" }]) {
      const reply = await post(a, input, headers);
      assert.equal(reply.status, 403);
      assert.deepEqual(reply.body, { error: "forbidden" });
      assert.equal(reply.headers.has("Access-Control-Allow-Origin"), false);
    }
    assert.deepEqual(await db.query(counts), before);
  });

  await t.test("strictly validates JSON and all fields without recording failed operations", async () => {
    const before = await db.query(counts);
    const invalid = ["{", null, [], {}, ...Object.keys(input).map((key) => { const copy = { ...input }; delete copy[key]; return copy; }),
      ...[0, -1, 1.1, 1e12, "1", null].map((amount) => ({ ...input, amount })),
      ...[null, 1, "я".repeat(141), "😀".repeat(71)].map((description) => ({ ...input, description })),
      ...[null, "travel", 1].map((category) => ({ ...input, category })),
      ...[null, 1, "2026-02-29", "1900-02-29", "2100-02-29", "2026-04-31", "2026-13-01", "2026-1-01", "1899-12-31", "2101-01-01", "2026-01-01T00:00:00Z"].map((date) => ({ ...input, date })),
      ...[null, 1, "", " ", "x".repeat(129), "a/b"].map((operationId) => ({ ...input, operationId })),
      ...["extra", "group_id", "groupId", "id", "version", "createdAt", "updated_at"].map((key) => ({ ...input, [key]: "injected" }))];
    for (const data of invalid) {
      const reply = await post(a, data);
      assert.equal(reply.status, 400, JSON.stringify(data));
      assert.deepEqual(reply.body, { error: "invalid_request" });
    }
    assert.equal((await post(a, input, { "Content-Type": "text/plain" })).status, 415);
    assert.equal((await post(a, input, { "Content-Type": null })).status, 415);
    assert.equal((await post(a, { ...input, description: "x".repeat(1024) })).status, 413);
    for (const method of ["GET", "POST"]) assert.equal((await a.send("/api/expenses?groupId=x", method, method === "POST" ? input : undefined)).status, 400);
    assert.deepEqual(await db.query(counts), before);
  });

  await t.test("accepts bounds/categories and sorts by date DESC, creation DESC, id ASC", async () => {
    for (const [i, category] of ["groceries", "cafe", "transport", "rent", "fun", "other"].entries()) {
      const reply = await post(b, { ...input, operationId: `bounds-${i}`, category, amount: i % 2 ? 999999999999 : 1,
        description: i % 2 ? "я".repeat(140) : "", date: i % 2 ? "1900-01-01" : "2100-12-31" });
      assert.equal(reply.status, 201);
    }
    // Force ties to exercise the final sort key independently of clock resolution.
    await db.query("UPDATE expenses SET created_at = '2026-01-01T00:00:00.000Z' WHERE date = '2100-12-31';");
    const rows = (await a.send("/api/expenses")).body.expenses;
    const compare = (a, b) => a < b ? -1 : a > b ? 1 : 0;
    assert.deepEqual(rows, [...rows].sort((a, b) => compare(b.date, a.date) || compare(b.createdAt, a.createdAt) || compare(a.id, b.id)));
  });

  await t.test("failure of either insert rolls back both rows and permits retry", async () => {
    for (const table of ["expenses", "expense_operations"]) {
      const before = await db.query(counts);
      const data = { ...input, operationId: `rollback-${table}` };
      await db.query(`CREATE TRIGGER reject_insert BEFORE INSERT ON ${table} BEGIN SELECT RAISE(ABORT, 'private detail'); END;`);
      try {
        const reply = await post(a, data);
        assert.equal(reply.status, 503);
        assert.deepEqual(reply.body, { error: "unavailable" });
        assert.deepEqual(await db.query(counts), before);
      } finally { await db.query("DROP TRIGGER reject_insert;"); }
      assert.equal((await post(a, data)).status, 201);
    }
  });

  const editPath = () => `/api/expenses/${created.body.expense.id}`;
  const editInput = { amount: 42, description: "Изменено", category: "other", date: "2026-11-11", version: 1 };
  const snapshot = () => db.query("SELECT * FROM expenses ORDER BY id; SELECT * FROM expense_operations ORDER BY group_id, operation_id;");

  await t.test("edits all fields, preserves creation time and creation replay, rejects stale retries", async () => {
    const before = Date.now();
    const reply = await a.send(editPath(), "PUT", editInput);
    assert.equal(reply.status, 200);
    const expense = { ...created.body.expense, ...editInput, version: 2 };
    assert.deepEqual(reply.body, { expense });
    assert.deepEqual((await b.send("/api/expenses")).body.expenses.find((row) => row.id === expense.id), expense);
    const [[row]] = await db.query(`SELECT * FROM expenses WHERE id = '${expense.id}';`);
    assert.equal(row.created_at, expense.createdAt);
    assert.ok(Date.parse(row.updated_at) >= before && Date.parse(row.updated_at) <= Date.now());
    assert.notEqual(row.updated_at, row.created_at);
    const saved = await snapshot();
    for (const data of [editInput, { ...editInput, amount: 99 }]) {
      const conflict = await b.send(editPath(), "PUT", data);
      assert.equal(conflict.status, 409);
      assert.deepEqual(conflict.body, { error: "version_conflict", expense });
    }
    const replay = await post(b);
    assert.equal(replay.status, 201);
    assert.deepEqual(replay.body, created.body);
    assert.equal((await post(b, { ...input, amount: 42 })).status, 409);
    assert.deepEqual(await snapshot(), saved);
  });

  await t.test("exactly one concurrent edit of the same version wins", async () => {
    const changes = [{ ...editInput, amount: 51, version: 2 }, { ...editInput, description: "Вторая сессия", version: 2 }];
    const replies = await Promise.all([a, b].map((who, i) => who.send(editPath(), "PUT", changes[i])));
    assert.deepEqual(replies.map((reply) => reply.status).sort(), [200, 409]);
    const winner = replies.findIndex((reply) => reply.status === 200);
    const expense = { ...created.body.expense, ...changes[winner], version: 3 };
    assert.deepEqual(replies[winner].body, { expense });
    assert.deepEqual(replies[1 - winner].body, { error: "version_conflict", expense });
    assert.deepEqual((await b.send("/api/expenses")).body.expenses.find((row) => row.id === expense.id), expense);
  });

  await t.test("invalid edits, unauthorized sessions, CSRF and foreign IDs leave all data unchanged", async () => {
    const saved = await snapshot();
    const valid = { ...editInput, version: 3 };
    const invalid = ["{", null, [], {}, ...Object.keys(valid).map((key) => { const copy = { ...valid }; delete copy[key]; return copy; }),
      ...[0, -1, 1.5, "3", null, Number.MAX_SAFE_INTEGER + 1].map((version) => ({ ...valid, version })),
      ...[0, -1, 1.1, 1e12, "1", null].map((amount) => ({ ...valid, amount })),
      ...[null, 1, "я".repeat(141), "😀".repeat(71)].map((description) => ({ ...valid, description })),
      ...[null, "travel", 1].map((category) => ({ ...valid, category })),
      ...[null, 1, "2026-02-29", "1900-02-29", "2100-02-29", "2026-04-31", "2026-13-01", "2026-1-01", "1899-12-31", "2101-01-01", "2026-01-01T00:00:00Z"].map((date) => ({ ...valid, date })),
      ...["extra", "group_id", "groupId", "id", "operationId", "createdAt", "updated_at"].map((key) => ({ ...valid, [key]: "injected" }))];
    for (const data of invalid) {
      const reply = await a.send(editPath(), "PUT", data);
      assert.equal(reply.status, 400, JSON.stringify(data));
      assert.deepEqual(reply.body, { error: "invalid_request" });
    }
    for (const version of [4, Number.MAX_SAFE_INTEGER]) {
      assert.equal((await a.send(editPath(), "PUT", { ...valid, version })).status, 409);
    }
    for (const Cookie of [null, "xpns_session=bad", `xpns_session=${"f".repeat(64)}`, `${a.cookie}; ${a.cookie}`]) {
      const reply = await a.send(editPath(), "PUT", valid, { Cookie });
      assert.equal(reply.status, 401);
      assert.deepEqual(reply.body, { error: "unauthorized" });
    }
    for (const headers of [{ Origin: null }, { Origin: "null" }, { Origin: "https://evil.example" }, { "Sec-Fetch-Site": "cross-site" }, { "Sec-Fetch-Site": "same-site" }]) {
      const reply = await a.send(editPath(), "PUT", valid, headers);
      assert.equal(reply.status, 403);
      assert.deepEqual(reply.body, { error: "forbidden" });
      assert.equal(reply.headers.has("Access-Control-Allow-Origin"), false);
    }
    for (const [who, path] of [[other, editPath()], [a, "/api/expenses/missing"]]) {
      const reply = await who.send(path, "PUT", valid);
      assert.equal(reply.status, 404);
      assert.deepEqual(reply.body, { error: "not_found" });
    }
    for (const contentType of [null, "text/plain"]) {
      assert.equal((await a.send(editPath(), "PUT", valid, { "Content-Type": contentType })).status, 415);
    }
    assert.equal((await a.send(editPath(), "PUT", { ...valid, description: "x".repeat(1024) })).status, 413);
    assert.equal((await a.send(editPath() + "?groupId=x", "PUT", valid)).status, 400);
    assert.deepEqual(await snapshot(), saved);
  });

  await t.test("database update failures return a generic error without changes", async () => {
    const saved = await snapshot();
    await db.query("CREATE TRIGGER reject_update BEFORE UPDATE ON expenses BEGIN SELECT RAISE(ABORT, 'private detail'); END;");
    try {
      const reply = await a.send(editPath(), "PUT", { ...editInput, version: 3 });
      assert.equal(reply.status, 503);
      assert.deepEqual(reply.body, { error: "unavailable" });
      assert.deepEqual(await snapshot(), saved);
    } finally { await db.query("DROP TRIGGER reject_update;"); }
  });

  await t.test("invalid deletions and access failures leave all data unchanged", async () => {
    const saved = await snapshot();
    const valid = { version: 3 };
    const invalid = ["{", null, [], {}, true,
      ...[0, -1, 1.5, "3", null, Number.MAX_SAFE_INTEGER + 1].map((version) => ({ version })),
      ...["extra", "group_id", "groupId", "id", "operationId", "deleted_at"].map((key) => ({ ...valid, [key]: "injected" }))];
    for (const data of invalid) {
      const reply = await a.send(editPath(), "DELETE", data);
      assert.equal(reply.status, 400, JSON.stringify(data));
      assert.deepEqual(reply.body, { error: "invalid_request" });
    }
    for (const Cookie of [null, "xpns_session=bad", `xpns_session=${"f".repeat(64)}`, `${a.cookie}; ${a.cookie}`]) {
      const reply = await a.send(editPath(), "DELETE", valid, { Cookie });
      assert.equal(reply.status, 401);
      assert.deepEqual(reply.body, { error: "unauthorized" });
    }
    for (const headers of [{ Origin: null }, { Origin: "null" }, { Origin: "https://evil.example" }, { "Sec-Fetch-Site": "cross-site" }, { "Sec-Fetch-Site": "same-site" }]) {
      const reply = await a.send(editPath(), "DELETE", valid, headers);
      assert.equal(reply.status, 403);
      assert.deepEqual(reply.body, { error: "forbidden" });
      assert.equal(reply.headers.has("Access-Control-Allow-Origin"), false);
    }
    for (const [who, path] of [[other, editPath()], [a, "/api/expenses/missing"]]) {
      const reply = await who.send(path, "DELETE", valid);
      assert.equal(reply.status, 404);
      assert.deepEqual(reply.body, { error: "not_found" });
    }
    for (const contentType of [null, "text/plain"]) {
      assert.equal((await a.send(editPath(), "DELETE", valid, { "Content-Type": contentType })).status, 415);
    }
    assert.equal((await a.send(editPath(), "DELETE", { ...valid, extra: "x".repeat(1024) })).status, 413);
    assert.equal((await a.send(editPath() + "?groupId=x", "DELETE", valid)).status, 400);
    const expense = (await a.send("/api/expenses")).body.expenses.find((row) => row.id === created.body.expense.id);
    for (const version of [1, 4, Number.MAX_SAFE_INTEGER]) {
      const reply = await a.send(editPath(), "DELETE", { version });
      assert.equal(reply.status, 409);
      assert.deepEqual(reply.body, { error: "version_conflict", expense });
    }
    assert.deepEqual(await snapshot(), saved);
  });

  await t.test("failed deletion returns unavailable and rolls back", async () => {
    const saved = await snapshot();
    await db.query("CREATE TRIGGER reject_delete BEFORE UPDATE OF deleted_at ON expenses BEGIN SELECT RAISE(ABORT, 'private detail'); END;");
    try {
      const reply = await a.send(editPath(), "DELETE", { version: 3 });
      assert.equal(reply.status, 503);
      assert.deepEqual(reply.body, { error: "unavailable" });
      assert.deepEqual(await snapshot(), saved);
    } finally { await db.query("DROP TRIGGER reject_delete;"); }
  });

  await t.test("soft deletion hides both histories and preserves creation replay across restart", async () => {
    const before = Date.now();
    const saved = await snapshot();
    const reply = await b.send(editPath(), "DELETE", { version: 3 });
    assert.equal(reply.status, 200);
    assert.deepEqual(reply.body, { deleted: true });
    const after = await snapshot();
    const original = saved[0].find((row) => row.id === created.body.expense.id);
    const deleted = after[0].find((row) => row.id === original.id);
    assert.deepEqual(deleted, { ...original, version: 4, updated_at: deleted.deleted_at, deleted_at: deleted.deleted_at });
    assert.match(deleted.deleted_at, /Z$/);
    assert.ok(Date.parse(deleted.deleted_at) >= before && Date.parse(deleted.deleted_at) <= Date.now());
    assert.deepEqual(after[1], saved[1]);
    for (const who of [a, b]) {
      assert.deepEqual((await who.send("/api/expenses")).body.expenses.map((row) => row.id).sort(),
        saved[0].filter((row) => row.group_id === group.body.group.id && row.id !== original.id).map((row) => row.id).sort());
    }
    for (const method of ["PUT", "DELETE"]) {
      for (const version of [3, 4]) {
        const reply = await a.send(editPath(), method, method === "PUT" ? { ...editInput, version } : { version });
        assert.equal(reply.status, 404);
        assert.deepEqual(reply.body, { error: "not_found" });
      }
    }
    for (const restart of [false, true]) {
      if (restart) origin = await db.start();
      const replay = await post(b);
      assert.equal(replay.status, 201);
      assert.deepEqual(replay.body, created.body);
      assert.deepEqual(await snapshot(), after);
      assert.equal((await a.send("/api/expenses")).body.expenses.some((row) => row.id === original.id), false);
    }
  });

  await t.test("only one concurrent PUT and DELETE of the same version succeeds", async () => {
    for (let i = 0; i < 4; i++) {
      const fresh = await post(a, { ...input, operationId: `delete-race-${i}` });
      const path = `/api/expenses/${fresh.body.expense.id}`;
      const operations = [() => a.send(path, "PUT", editInput), () => b.send(path, "DELETE", { version: 1 })];
      // Vary dispatch order without depending on which request wins scheduling.
      if (i % 2) operations.reverse();
      const replies = await Promise.all(operations.map((send) => send()));
      assert.equal(replies.filter((reply) => reply.status === 200).length, 1);
      const winner = replies.find((reply) => reply.status === 200);
      const loser = replies.find((reply) => reply.status !== 200);
      const visible = (await b.send("/api/expenses")).body.expenses.find((row) => row.id === fresh.body.expense.id);
      if (winner.body.deleted) {
        assert.equal(loser.status, 404);
        assert.deepEqual(loser.body, { error: "not_found" });
        assert.equal(visible, undefined);
      } else {
        assert.equal(loser.status, 409);
        assert.deepEqual(loser.body, { error: "version_conflict", expense: winner.body.expense });
        assert.equal(visible.version, 2);
        assert.deepEqual(visible, winner.body.expense);
      }
    }
  });

  const importPath = "/api/expenses/import";
  const row = { amount: 3400, description: "Книга", category: "other", date: "2028-03-05" };
  const list = { operationId: "batch-1", expenses: [row, row, { ...row, amount: 15000 }] };
  const importList = (who, data = list, headers) => who.send(importPath, "POST", data, headers);

  await t.test("imports an ordered list once, including identical rows; retries cannot resurrect deleted expenses", async () => {
    const before = (await a.send("/api/expenses")).body.expenses.length;
    const replies = await Promise.all([importList(a), importList(b)]);
    const result = replies[0].body;
    for (const reply of replies) {
      assert.equal(reply.status, 201);
      assert.deepEqual(reply.body, result);
    }
    const rows = result.expenses;
    assert.equal(new Set(rows.map((x) => x.id)).size, list.expenses.length);
    assert.deepEqual(rows.map(({ id, createdAt, ...fields }) => fields),
      list.expenses.map((item) => ({ ...item, version: 1 })));
    const shared = (await b.send("/api/expenses")).body.expenses;
    assert.equal(shared.length, before + rows.length);
    for (const row of rows) assert.deepEqual(shared.find((item) => item.id === row.id), row);
    assert.equal((await importList(a, { ...list, expenses: [...list.expenses].reverse() })).status, 409);
    assert.equal((await post(a, { ...row, operationId: list.operationId })).status, 409);
    assert.equal((await importList(a, { ...list, operationId: input.operationId })).status, 409);
    assert.equal((await b.send(`/api/expenses/${rows[0].id}`, "DELETE", { version: 1 })).status, 200);
    const reordered = list.expenses.map((item) => Object.fromEntries(Object.entries(item).reverse()));
    assert.deepEqual((await importList(a, { ...list, expenses: reordered })).body, result);
    const current = (await a.send("/api/expenses")).body.expenses;
    assert.equal(current.length, before + rows.length - 1);
    assert.equal(current.some((item) => item.id === rows[0].id), false);
    const independent = await importList(other);
    assert.equal(independent.status, 201);
    assert.notEqual(independent.body.expenses[0].id, rows[0].id);
  });

  await t.test("validates every import field, authentication, CSRF and batch limits before writing", async () => {
    const before = await db.query(counts);
    for (const invalid of [
      { operationId: "invalid key!" }, { groupId: "injected" }, { expenses: [] }, { expenses: null },
      { expenses: Array(51).fill(row) }, { expenses: [row, null] }, { expenses: [row, { ...row, amount: 1.1 }] },
      { expenses: [row, { ...row, date: "2026-02-29" }] }, { expenses: [row, { ...row, merchant: "private" }] },
    ]) {
      assert.equal((await importList(a, { ...list, operationId: "invalid", ...invalid })).status, 400);
    }
    assert.equal((await importList(a, list, { Cookie: null })).status, 401);
    assert.equal((await importList(a, list, { Origin: "https://evil.example" })).status, 403);
    assert.equal((await importList(a, list, { "Content-Type": "text/plain" })).status, 415);
    assert.equal((await importList(a, { ...list, padding: "x".repeat(48 * 1024) })).status, 413);
    assert.equal((await a.send(importPath + "?groupId=x", "POST", list)).status, 400);
    assert.deepEqual(await db.query(counts), before);
    const full = await importList(a, { operationId: "full", expenses: Array(50).fill({ ...row, description: "я".repeat(140) }) });
    assert.equal(full.status, 201);
    assert.equal(full.body.expenses.length, 50);
  });

  await t.test("a failure on the last expense rolls back the entire import and permits a safe retry", async () => {
    const before = await db.query(counts);
    const data = { ...list, operationId: "retry-import" };
    await db.query(`CREATE TRIGGER reject_last BEFORE INSERT ON expenses WHEN NEW.amount = 15000
      BEGIN SELECT RAISE(ABORT, 'private detail'); END;`);
    try {
      const reply = await importList(a, data);
      assert.equal(reply.status, 503);
      assert.deepEqual(reply.body, { error: "unavailable" });
      assert.deepEqual(await db.query(counts), before);
    } finally { await db.query("DROP TRIGGER reject_last;"); }
    assert.equal((await importList(b, data)).status, 201);
  });

  await t.test("expired and revoked sessions cannot read, create, edit or delete", async () => {
    const saved = await snapshot();
    const revokedCookie = a.cookie;
    await a.send("/api/session", "DELETE");
    for (const method of ["GET", "POST"]) {
      assert.equal((await a.send("/api/expenses", method, method === "POST" ? input : undefined, { Cookie: revokedCookie })).status, 401);
    }
    assert.equal((await a.send(editPath(), "PUT", { ...editInput, version: 3 }, { Cookie: revokedCookie })).status, 401);
    assert.equal((await a.send(editPath(), "DELETE", { version: 3 }, { Cookie: revokedCookie })).status, 401);
    await db.query("UPDATE sessions SET created_at = 0, expires_at = 1 WHERE revoked = 0;");
    for (const who of [a, b]) {
      assert.equal((await who.send("/api/expenses")).status, 401);
      assert.equal((await post(who)).status, 401);
      assert.equal((await who.send(editPath(), "DELETE", { version: 3 })).status, 401);
      assert.equal((await who.send(editPath(), "PUT", { ...editInput, version: 3 })).status, 401);
    }
    assert.deepEqual(await snapshot(), saved);
  });
});
