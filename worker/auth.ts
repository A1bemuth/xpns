const COOKIE_NAME = "vmeste_session";
const SESSION_SECONDS = 30 * 24 * 60 * 60;
const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const LOGIN_ATTEMPTS = 10;
const MAX_BODY_BYTES = 1024;
const FAMILY_FIELDS = "id, currency, time_zone AS timeZone, created_at AS createdAt";

class ApiError extends Error {
  constructor(readonly status: number, message: string, readonly headers?: HeadersInit) {
    super(message);
  }
}

function json(data: unknown, status = 200, headers?: HeadersInit) {
  const responseHeaders = new Headers(headers);
  responseHeaders.set("Cache-Control", "no-store");
  return Response.json(data, { status, headers: responseHeaders });
}

function hex(bytes: Uint8Array) {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function randomSecret(bytes: number) {
  return hex(crypto.getRandomValues(new Uint8Array(bytes)));
}

async function hash(kind: string, value: string) {
  return hex(new Uint8Array(await crypto.subtle.digest(
    "SHA-256", new TextEncoder().encode(`${kind}:${value}`),
  )));
}

function cookie(request: Request, token: string, expiresAt?: number) {
  const secure = new URL(request.url).protocol === "https:" ? "; Secure" : "";
  const maxAge = expiresAt === undefined ? 0 : SESSION_SECONDS;
  return `${COOKIE_NAME}=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${maxAge}; Expires=${new Date(expiresAt ?? 0).toUTCString()}${secure}`;
}

function sessionToken(request: Request) {
  const values = (request.headers.get("Cookie") ?? "").split(";")
    .map((part) => part.trim()).filter((part) => part.startsWith(`${COOKIE_NAME}=`));
  if (values.length !== 1) return null;
  const token = values[0].slice(COOKIE_NAME.length + 1);
  return /^[0-9a-f]{64}$/.test(token) ? token : null;
}

function checkCsrf(request: Request) {
  // Require a browser-generated Origin even for login/creation (login CSRF).
  // No CORS allow headers are emitted; same-site sibling origins are not trusted.
  const site = request.headers.get("Sec-Fetch-Site");
  if (request.headers.get("Origin") !== new URL(request.url).origin
    || (site !== null && site !== "same-origin")) {
    throw new ApiError(403, "forbidden");
  }
}

async function readObject(request: Request): Promise<Record<string, unknown>> {
  if (request.headers.get("Content-Type")?.split(";")[0].trim().toLowerCase() !== "application/json") {
    throw new ApiError(415, "unsupported_media_type");
  }
  const reader = request.body?.getReader();
  if (!reader) throw new ApiError(400, "invalid_request");
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_BODY_BYTES) {
        await reader.cancel();
        throw new ApiError(413, "payload_too_large");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  try {
    const value: unknown = JSON.parse(new TextDecoder("utf-8", { fatal: true, ignoreBOM: false }).decode(bytes));
    if (value === null || typeof value !== "object" || Array.isArray(value)) throw new Error();
    return value as Record<string, unknown>;
  } catch {
    throw new ApiError(400, "invalid_request");
  }
}

async function limitLogin(request: Request, db: D1Database) {
  const now = Date.now();
  // Cloudflare supplies this header at the edge. Without it, all local clients
  // share one bucket. Never trust X-Forwarded-For or a client-supplied bucket ID.
  const key = await hash("login-source", request.headers.get("CF-Connecting-IP") ?? "local-shared");
  const results = await db.batch([
    db.prepare("DELETE FROM login_rate_limits WHERE expires_at <= ?").bind(now),
    db.prepare(`INSERT INTO login_rate_limits (key_hash, attempts, expires_at)
      VALUES (?, 1, ?) ON CONFLICT(key_hash) DO UPDATE SET
      attempts = min(login_rate_limits.attempts + 1, ?)
      RETURNING attempts, expires_at`).bind(key, now + LOGIN_WINDOW_MS, LOGIN_ATTEMPTS + 1),
  ]);
  const counter = results[1].results[0] as { attempts: number; expires_at: number };
  if (counter.attempts > LOGIN_ATTEMPTS) {
    throw new ApiError(429, "rate_limited", {
      "Retry-After": String(Math.max(1, Math.ceil((counter.expires_at - now) / 1000))),
    });
  }
}

async function newSession(db: D1Database, familyId: string, now: number) {
  const token = randomSecret(32);
  const expiresAt = now + SESSION_SECONDS * 1000;
  const statement = db.prepare(`INSERT INTO sessions
    (id, family_id, token_hash, created_at, expires_at) VALUES (?, ?, ?, ?, ?)`)
    .bind(crypto.randomUUID(), familyId, await hash("session", token), now, expiresAt);
  return { token, expiresAt, statement };
}

async function createFamily(request: Request, db: D1Database) {
  const input = await readObject(request);
  if (Object.keys(input).length !== 0) throw new ApiError(400, "invalid_request");
  const now = Date.now();
  const id = crypto.randomUUID();
  const code = `VMESTE-${randomSecret(16).toUpperCase().match(/.{4}/g)!.join("-")}`;
  const session = await newSession(db, id, now);
  // D1 batch is a transaction: a failed code/session insert rolls back the family.
  const results = await db.batch([
    db.prepare(`INSERT INTO families (id, created_at) VALUES (?, ?) RETURNING ${FAMILY_FIELDS}`)
      .bind(id, new Date(now).toISOString()),
    db.prepare("INSERT INTO family_access_codes (family_id, code_hash, created_at) VALUES (?, ?, ?)")
      .bind(id, await hash("access-code", code), now),
    session.statement,
  ]);
  return json({ family: results[0].results[0], code, session: { expiresAt: new Date(session.expiresAt).toISOString() } },
    201, { "Set-Cookie": cookie(request, session.token, session.expiresAt) });
}

async function login(request: Request, db: D1Database) {
  // Count malformed and successful attempts too; neither resets the budget.
  await limitLogin(request, db);
  const input = await readObject(request);
  if (Object.keys(input).length !== 1 || typeof input.code !== "string") {
    throw new ApiError(400, "invalid_request");
  }
  const code = input.code.trim().toUpperCase();
  if (!/^VMESTE-(?:[0-9A-F]{4}-){7}[0-9A-F]{4}$/.test(code)) {
    throw new ApiError(400, "invalid_request");
  }
  const access = await db.prepare("SELECT family_id FROM family_access_codes WHERE code_hash = ?")
    .bind(await hash("access-code", code)).first<{ family_id: string }>();
  if (!access) throw new ApiError(401, "unauthorized");
  const session = await newSession(db, access.family_id, Date.now());
  await session.statement.run();
  const family = await db.prepare(`SELECT ${FAMILY_FIELDS} FROM families WHERE id = ?`)
    .bind(access.family_id).first();
  return json({ family, session: { expiresAt: new Date(session.expiresAt).toISOString() } },
    200, { "Set-Cookie": cookie(request, session.token, session.expiresAt) });
}

async function currentSession(request: Request, db: D1Database) {
  const token = sessionToken(request);
  if (!token) throw new ApiError(401, "unauthorized");
  const row = await db.prepare(`SELECT f.id, f.currency, f.time_zone AS timeZone,
    f.created_at AS createdAt, s.expires_at AS expiresAt FROM sessions s
    JOIN families f ON f.id = s.family_id
    WHERE s.token_hash = ? AND s.revoked = 0 AND s.expires_at > ?`)
    .bind(await hash("session", token), Date.now())
    .first<{ id: string; currency: string; timeZone: string; createdAt: string; expiresAt: number }>();
  if (!row) throw new ApiError(401, "unauthorized");
  const { expiresAt, ...family } = row;
  return json({ family, session: { expiresAt: new Date(expiresAt).toISOString() } });
}

async function logout(request: Request, db: D1Database) {
  const token = sessionToken(request);
  if (token) {
    await db.prepare("UPDATE sessions SET revoked = 1 WHERE token_hash = ? AND revoked = 0")
      .bind(await hash("session", token)).run();
  }
  return json({ ok: true }, 200, { "Set-Cookie": cookie(request, "") });
}

export async function handleAuth(request: Request, db: D1Database): Promise<Response | null> {
  const url = new URL(request.url);
  let action: typeof currentSession | undefined;
  if (url.pathname === "/api/families" && request.method === "POST") action = createFamily;
  if (url.pathname === "/api/session") {
    switch (request.method) {
      case "GET": action = currentSession; break;
      case "POST": action = login; break;
      case "DELETE": action = logout; break;
    }
  }
  if (!action) return null;
  try {
    if (request.method !== "GET") checkCsrf(request);
    if (url.search) throw new ApiError(400, "invalid_request");
    return await action(request, db);
  } catch (error) {
    if (error instanceof ApiError) return json({ error: error.message }, error.status, error.headers);
    // Do not log requests, secrets, bound SQL values or internal D1 exceptions.
    return json({ error: "unavailable" }, 503);
  }
}
