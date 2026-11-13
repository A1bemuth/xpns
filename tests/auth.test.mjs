import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { client } from "./http-client.mjs";
import { test } from "node:test";
import { authMigration, firstMigration, localD1 } from "./local-d1.mjs";

const digest = (kind, value) => createHash("sha256").update(`${kind}:${value}`).digest("hex");
const wrongCode = "XPNS-0000-0000-0000-0000-0000-0000-0000-0000";

function checkCookie(header, secure, deleted = false) {
  assert.match(header, /; HttpOnly(?:;|$)/);
  assert.match(header, /; SameSite=Strict(?:;|$)/);
  assert.match(header, /; Path=\/(?:;|$)/);
  assert.match(header, deleted ? /; Max-Age=0(?:;|$)/ : /; Max-Age=2592000(?:;|$)/);
  assert.equal(/; Secure(?:;|$)/.test(header), secure);
  assert.doesNotMatch(header, /Domain=/i);
  assert.match(header, /; Expires=/);
}

test("group authorization through a real Worker and isolated local D1", { timeout: 240_000 }, async (t) => {
  const db = await localD1(t);
  await db.stage(firstMigration);
  await db.stage(authMigration);
  await db.stage("0005_invitations.sql");
  await db.migrate();
  let invitationIndex = 0;
  const invitation = async () => {
    const code = "AAAAA" + "BCDEFGHJKLMNPQRSTUVWXYZ"[invitationIndex++];
    await db.query("INSERT INTO invitations(code, created_at) VALUES ('" + code + "', 1)");
    return { invitationCode: code };
  };
  let origin = await db.start();
  const a = client(() => origin);
  const b = client(() => origin);
  const other = client(() => origin);
  const anonymous = client(() => origin);
  const secrets = [];
  let created;
  let otherCreated;

  await t.test("creates an empty group, returns a code once and sets a working HTTP cookie", async () => {
    const before = Date.now();
    created = await a.send("/api/groups", "POST", await invitation());
    assert.equal(created.status, 201);
    assert.match(created.body.code, /^XPNS-(?:[0-9A-F]{4}-){7}[0-9A-F]{4}$/);
    assert.equal(created.body.group.currency, "VND");
    assert.equal(created.body.group.timeZone, "Asia/Ho_Chi_Minh");
    assert.ok(Date.parse(created.body.group.createdAt) >= before);
    const expiresAt = Date.parse(created.body.session.expiresAt);
    assert.ok(expiresAt >= before + 30 * 86400_000 && expiresAt <= Date.now() + 30 * 86400_000);
    checkCookie(created.headers.get("Set-Cookie"), false);
    const current = await a.send("/api/session");
    assert.equal(current.status, 200);
    assert.deepEqual(current.body, { group: created.body.group, session: created.body.session });
    assert.deepEqual(await db.query("SELECT * FROM expenses;"), [[]]);
    secrets.push(created.body.code, a.cookie.split("=")[1]);
  });

  await t.test("second client gets an independent session for the same group; another group stays separate", async () => {
    const login = await b.send("/api/session", "POST", { code: ` ${created.body.code.toLowerCase()} ` });
    assert.equal(login.status, 200);
    assert.deepEqual(login.body.group, created.body.group);
    assert.equal("code" in login.body, false);
    assert.equal("token" in login.body, false);
    assert.notEqual(b.cookie, a.cookie);
    assert.deepEqual((await b.send("/api/session")).body.group, created.body.group);
    otherCreated = await other.send("/api/groups", "POST", await invitation());
    assert.equal(otherCreated.status, 201);
    assert.notEqual(otherCreated.body.group.id, created.body.group.id);
    assert.notEqual(otherCreated.body.code, created.body.code);
    assert.notEqual(other.cookie, a.cookie);
    const secondOther = client(() => origin);
    assert.deepEqual((await secondOther.send("/api/session", "POST", { code: otherCreated.body.code })).body.group,
      otherCreated.body.group);
    assert.deepEqual((await a.send("/api/session")).body.group, created.body.group);
    secrets.push(b.cookie.split("=")[1], otherCreated.body.code, other.cookie.split("=")[1], secondOther.cookie.split("=")[1]);
  });

  await t.test("rejects wrong codes and missing, forged, malformed or ambiguous cookies", async () => {
    assert.deepEqual((await anonymous.send("/api/session", "POST", { code: wrongCode })).body, { error: "unauthorized" });
    for (const Cookie of [null, "xpns_session=bad", `xpns_session=${"f".repeat(64)}`, `${a.cookie}; ${a.cookie}`]) {
      const response = await anonymous.send("/api/session", "GET", undefined, { Cookie });
      assert.equal(response.status, 401);
      assert.deepEqual(response.body, { error: "unauthorized" });
    }
    assert.equal((await anonymous.send("/api/session", "GET", undefined, { Authorization: `Bearer ${secrets[1]}` })).status, 401);
  });

  await t.test("rejects unsafe origins for every mutation before writing anything", async () => {
    const before = await db.query("SELECT count(*) AS n FROM groups; SELECT count(*) AS n FROM sessions; SELECT * FROM login_rate_limits;");
    for (const [path, method, data] of [["/api/groups", "POST", {}], ["/api/session", "POST", { code: created.body.code }], ["/api/session", "DELETE", undefined]]) {
      for (const headers of [{ Origin: null }, { Origin: "null" }, { Origin: "https://attacker.example" },
        { Origin: `${origin}.evil.example` }, { "Sec-Fetch-Site": "cross-site" }, { "Sec-Fetch-Site": "same-site" }]) {
        const response = await a.send(path, method, data, headers);
        assert.equal(response.status, 403);
        assert.deepEqual(response.body, { error: "forbidden" });
        assert.equal(response.headers.has("Set-Cookie"), false);
        assert.equal(response.headers.has("Access-Control-Allow-Origin"), false);
      }
    }
    assert.deepEqual(await db.query("SELECT count(*) AS n FROM groups; SELECT count(*) AS n FROM sessions; SELECT * FROM login_rate_limits;"), before);
    assert.equal((await a.send("/api/session")).status, 200);
  });

  await t.test("validates JSON, content type, size, field types and query parameters", async () => {
    for (const [data, status, headers] of [["{", 400], [null, 400], [[], 400], [{ extra: 1 }, 400],
      [{ padding: "x".repeat(1024) }, 413], [{}, 415, { "Content-Type": "text/plain" }]]) {
      const result = await anonymous.send("/api/groups", "POST", data, headers);
      assert.equal(result.status, status);
      assert.deepEqual(Object.keys(result.body), ["error"]);
    }
    for (const data of [{}, { code: 1 }, { code: "1234" }, { code: created.body.code, groupId: "injected" }]) {
      assert.equal((await anonymous.send("/api/session", "POST", data)).status, 400);
    }
    assert.equal((await anonymous.send("/api/session?code=not-accepted", "POST", { code: created.body.code })).status, 400);
    assert.equal((await a.send("/api/session?token=not-accepted")).status, 400);
  });

  await t.test("logout revokes only the current session, prevents replay and is idempotent", async () => {
    const oldCookie = a.cookie;
    const result = await a.send("/api/session", "DELETE");
    assert.equal(result.status, 200);
    assert.deepEqual(result.body, { ok: true });
    checkCookie(result.headers.get("Set-Cookie"), false, true);
    assert.equal((await anonymous.send("/api/session", "GET", undefined, { Cookie: oldCookie })).status, 401);
    assert.equal((await a.send("/api/session")).status, 401);
    assert.equal((await a.send("/api/session", "DELETE", undefined, { Cookie: oldCookie })).status, 200);
    assert.equal((await anonymous.send("/api/session", "DELETE")).status, 200);
    assert.equal((await b.send("/api/session")).status, 200);
    assert.deepEqual((await other.send("/api/session")).body.group, otherCreated.body.group);
    const [[session]] = await db.query(`SELECT revoked FROM sessions WHERE token_hash = '${digest("session", secrets[1])}';`);
    assert.equal(session.revoked, 1);
  });

  await t.test("expired and server-revoked sessions are rejected even when the cookie is supplied", async () => {
    await db.query(`UPDATE sessions SET created_at = 0, expires_at = 1 WHERE token_hash = '${digest("session", secrets[2])}';
      UPDATE sessions SET revoked = 1 WHERE token_hash = '${digest("session", secrets[4])}';`);
    assert.equal((await b.send("/api/session")).status, 401);
    assert.equal((await other.send("/api/session")).status, 401);
  });

  await t.test("D1 contains only domain-separated hashes, never raw codes or session tokens", async () => {
    const tables = await db.query("SELECT * FROM group_access_codes; SELECT * FROM sessions; SELECT * FROM login_rate_limits; SELECT * FROM groups; SELECT * FROM expenses;");
    const [codes, sessions, limits] = tables;
    assert.equal(codes.length, 2);
    assert.equal(sessions.length, 4);
    assert.equal(codes.find((row) => row.group_id === created.body.group.id).code_hash, digest("access-code", created.body.code));
    for (const token of [secrets[1], secrets[2], secrets[4], secrets[5]]) {
      assert.ok(sessions.some((row) => row.token_hash === digest("session", token)));
    }
    const stored = JSON.stringify(tables);
    for (const secret of secrets) assert.equal(stored.includes(secret), false);
    for (const row of limits) assert.match(row.key_hash, /^[0-9a-f]{64}$/);
  });

  await t.test("creation rolls back group and code if either subsequent insert fails", async () => {
    for (const table of ["group_access_codes", "sessions"]) {
      const counts = "SELECT count(*) AS n FROM groups; SELECT count(*) AS n FROM group_access_codes; SELECT count(*) AS n FROM sessions;";
      const before = await db.query(counts);
      await db.query(`CREATE TRIGGER reject_auth_insert BEFORE INSERT ON ${table} BEGIN SELECT RAISE(ABORT, 'private internal test detail'); END;`);
      try {
        const result = await anonymous.send("/api/groups", "POST", await invitation());
        assert.equal(result.status, 503);
        assert.deepEqual(result.body, { error: "unavailable" });
        assert.equal(result.headers.has("Set-Cookie"), false);
        assert.deepEqual(await db.query(counts), before);
      } finally {
        await db.query("DROP TRIGGER reject_auth_insert;");
      }
    }
  });

  await t.test("login budget is atomic under concurrency, persists across restart and resets after expiry", async () => {
    await db.query("DELETE FROM login_rate_limits;");
    const responses = await Promise.all(Array.from({ length: 15 }, (_, index) =>
      anonymous.send("/api/session", "POST", { code: wrongCode }, { "X-Forwarded-For": `192.0.2.${index}` })));
    assert.equal(responses.filter((r) => r.status === 401).length, 10);
    assert.equal(responses.filter((r) => r.status === 429).length, 5);
    for (const response of responses.filter((r) => r.status === 429)) {
      assert.deepEqual(response.body, { error: "rate_limited" });
      assert.ok(Number(response.headers.get("Retry-After")) > 0);
      assert.ok(Number(response.headers.get("Retry-After")) <= 900);
    }
    origin = await db.start();
    assert.equal((await anonymous.send("/api/session", "POST", { code: created.body.code })).status, 429);
    await db.query("UPDATE login_rate_limits SET expires_at = 0;");
    assert.equal((await anonymous.send("/api/session", "POST", { code: created.body.code })).status, 200);
    const [[counter]] = await db.query("SELECT attempts FROM login_rate_limits;");
    assert.equal(counter.attempts, 1);
    for (let index = 0; index < 9; index++) {
      assert.equal((await anonymous.send("/api/session", "POST", { code: "bad-format" })).status, 400);
    }
    assert.equal((await anonymous.send("/api/session", "POST", { code: created.body.code })).status, 429);
  });

  await t.test("HTTPS sets Secure on creation, login and deletion cookies", async () => {
    await db.query("DELETE FROM login_rate_limits;");
    origin = await db.start("https");
    const secureClient = client(() => origin);
    const result = await secureClient.send("/api/groups", "POST", await invitation(), { "Sec-Fetch-Site": "same-origin" });
    assert.equal(result.status, 201);
    checkCookie(result.headers.get("Set-Cookie"), true);
    assert.equal((await secureClient.send("/api/session")).status, 200);
    const login = await secureClient.send("/api/session", "POST", { code: result.body.code });
    assert.equal(login.status, 200);
    checkCookie(login.headers.get("Set-Cookie"), true);
    checkCookie((await secureClient.send("/api/session", "DELETE")).headers.get("Set-Cookie"), true, true);
  });
});
