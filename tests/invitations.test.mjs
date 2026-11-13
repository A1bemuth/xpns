import assert from "node:assert/strict";
import { test } from "node:test";
import { localD1, firstMigration, authMigration } from "./local-d1.mjs";
import { client } from "./http-client.mjs";

test("invitations are required and atomically consumed", { timeout: 120000 }, async t => {
  const db = await localD1(t);
  for (const name of [firstMigration, authMigration, "0005_invitations.sql"]) await db.stage(name);
  await db.migrate();
  await db.query("INSERT INTO invitations(code, created_at) VALUES ('ABC234', 1), ('DEF567', 1)");
  const origin = await db.start();
  const a = client(() => origin);
  assert.equal((await a.send("/api/groups", "POST", {})).status, 400);
  assert.equal((await a.send("/api/groups", "POST", { invitationCode: "ZZZZZZ" })).status, 403);
  const results = await Promise.all([1,2].map(() => client(() => origin).send("/api/groups", "POST", { invitationCode: " abc234 " })));
  assert.deepEqual(results.map(r => r.status).sort(), [201,403]);
  assert.equal((await a.send("/api/groups", "POST", { invitationCode: "ABC234" })).status, 403);
  const [[count]] = await db.query("SELECT count(*) AS n FROM groups");
  assert.equal(count.n, 1);
  await db.query("CREATE TRIGGER fail_session BEFORE INSERT ON sessions BEGIN SELECT RAISE(ABORT, 'test'); END");
  assert.equal((await a.send("/api/groups", "POST", { invitationCode: "DEF567" })).status, 503);
  const [[invite]] = await db.query("SELECT used_at FROM invitations WHERE code = 'DEF567'");
  assert.equal(invite.used_at, null);
  for (let i = 0; i < 4; i++) await a.send("/api/groups", "POST", {});
  assert.equal((await a.send("/api/groups", "POST", {})).status, 429);
});
