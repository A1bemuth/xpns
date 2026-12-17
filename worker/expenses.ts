import { categories, isValidDate, MAX_AMOUNT, MAX_IMPORT_ROWS, type Expense } from "../src/model";
import { requireSession } from "./auth";
import { ApiError, checkCsrf, json, readObject } from "./http";

const FIELDS = "id, amount, description, category, date, version, created_at AS createdAt";

function expenseFields(input: Record<string, unknown>) {
  const { amount, description, category, date } = input;
  if (typeof amount !== "number" || !Number.isSafeInteger(amount) || amount < 1 || amount > MAX_AMOUNT
    || typeof description !== "string" || description.length > 140
    || typeof category !== "string" || !categories.some((item) => item.id === category)
    || typeof date !== "string" || !isValidDate(date)) {
    throw new ApiError(400, "invalid_request");
  }
  return { amount, description, category: category as Expense["category"], date };
}

function importFields(rows: unknown) {
  if (!Array.isArray(rows) || !rows.length || rows.length > MAX_IMPORT_ROWS)
    throw new ApiError(400, "invalid_request");
  return rows.map((row) => {
    if (!row || typeof row !== "object" || Array.isArray(row) || Object.keys(row).length !== 4)
      throw new ApiError(400, "invalid_request");
    return expenseFields(row);
  });
}

async function createExpenses(request: Request, db: D1Database, groupId: string, isImport: boolean) {
  const input = await readObject(request, isImport ? 48 * 1024 : undefined);
  const { operationId } = input;
  if (Object.keys(input).length !== (isImport ? 2 : 5)
    || typeof operationId !== "string" || !/^[A-Za-z0-9_-]{1,128}$/.test(operationId)) {
    throw new ApiError(400, "invalid_request");
  }
  // Canonical fields keep old single-expense replays valid. Array order and
  // number of items are significant, even when every field in two rows matches.
  const fields = isImport ? importFields(input.expenses) : [expenseFields(input)];
  const requestJson = JSON.stringify(isImport ? { expenses: fields } : fields[0]);
  const createdAt = new Date().toISOString();
  const expenses: Expense[] = fields.map((row) => ({
    ...row, id: crypto.randomUUID(), version: 1, createdAt,
  }));
  const responseJson = JSON.stringify(isImport ? { expenses } : { expense: expenses[0] });
  // One transactional D1 batch, even for a full list. json_each keeps the query
  // and bind counts fixed. The first row anchors the whole operation's replay.
  const results = await db.batch([
    db.prepare(`INSERT INTO expenses
      (id, group_id, amount, description, category, date, version, created_at, updated_at)
      SELECT json_extract(value, '$.id'), ?, json_extract(value, '$.amount'),
        json_extract(value, '$.description'), json_extract(value, '$.category'),
        json_extract(value, '$.date'), 1, ?, ?
      FROM json_each(?)
      WHERE NOT EXISTS (SELECT 1 FROM expense_operations WHERE group_id = ? AND operation_id = ?)`)
      .bind(groupId, createdAt, createdAt, JSON.stringify(expenses), groupId, operationId),
    db.prepare(`INSERT INTO expense_operations (group_id, operation_id, request_json, response_json, expense_id)
      SELECT ?, ?, ?, ?, id FROM expenses WHERE id = ?
      ON CONFLICT(group_id, operation_id) DO NOTHING`)
      .bind(groupId, operationId, requestJson, responseJson, expenses[0].id),
    db.prepare("SELECT request_json, response_json FROM expense_operations WHERE group_id = ? AND operation_id = ?")
      .bind(groupId, operationId),
  ]);
  const saved = results[2].results[0] as { request_json: string; response_json: string };
  if (saved.request_json !== requestJson) throw new ApiError(409, "operation_conflict");
  return json(JSON.parse(saved.response_json), 201);
}

async function updateExpense(request: Request, db: D1Database, groupId: string, id: string) {
  const input = await readObject(request);
  const { amount, description, category, date } = expenseFields(input);
  const { version } = input;
  if (Object.keys(input).length !== 5
    || typeof version !== "number" || !Number.isSafeInteger(version) || version < 1) {
    throw new ApiError(400, "invalid_request");
  }
  // Keep the conditional write and conflict snapshot in one transaction so another
  // edit cannot interleave between them. Both statements enforce group ownership.
  const [updated, current] = await db.batch<Expense>([
    db.prepare(`UPDATE expenses SET amount = ?, description = ?, category = ?, date = ?,
      version = version + 1, updated_at = ?
      WHERE id = ? AND group_id = ? AND deleted_at IS NULL AND version = ? RETURNING ${FIELDS}`)
      .bind(amount, description, category, date, new Date().toISOString(), id, groupId, version),
    db.prepare(`SELECT ${FIELDS} FROM expenses WHERE id = ? AND group_id = ? AND deleted_at IS NULL`).bind(id, groupId),
  ]);
  if (updated.results[0]) return json({ expense: updated.results[0] });
  if (current.results[0]) return json({ error: "version_conflict", expense: current.results[0] }, 409);
  throw new ApiError(404, "not_found");
}

async function deleteExpense(request: Request, db: D1Database, groupId: string, id: string) {
  const input = await readObject(request);
  const { version } = input;
  if (Object.keys(input).length !== 1
    || typeof version !== "number" || !Number.isSafeInteger(version) || version < 1) {
    throw new ApiError(400, "invalid_request");
  }
  const timestamp = new Date().toISOString();
  // Serialize the conditional deletion and conflict snapshot with competing edits.
  // Keep the row and its operation result so creation retries never resurrect it.
  const [deleted, current] = await db.batch<Expense>([
    db.prepare(`UPDATE expenses SET deleted_at = ?, updated_at = ?, version = version + 1
      WHERE id = ? AND group_id = ? AND deleted_at IS NULL AND version = ? RETURNING ${FIELDS}`)
      .bind(timestamp, timestamp, id, groupId, version),
    db.prepare(`SELECT ${FIELDS} FROM expenses WHERE id = ? AND group_id = ? AND deleted_at IS NULL`)
      .bind(id, groupId),
  ]);
  if (deleted.results[0]) return json({ deleted: true });
  if (current.results[0]) return json({ error: "version_conflict", expense: current.results[0] }, 409);
  throw new ApiError(404, "not_found");
}

export async function handleExpenses(request: Request, db: D1Database): Promise<Response | null> {
  const url = new URL(request.url);
  const edit = ["PUT", "DELETE"].includes(request.method) ? /^\/api\/expenses\/([^/]+)$/.exec(url.pathname) : null;
  const isImport = request.method === "POST" && url.pathname === "/api/expenses/import";
  if (!edit && !isImport && (url.pathname !== "/api/expenses" || !["GET", "POST"].includes(request.method))) return null;
  try {
    if (request.method !== "GET") checkCsrf(request);
    if (url.search) throw new ApiError(400, "invalid_request");
    const group = await requireSession(request, db);
    if (edit) return request.method === "DELETE"
      ? await deleteExpense(request, db, group.id, edit[1])
      : await updateExpense(request, db, group.id, edit[1]);
    if (request.method === "POST") return await createExpenses(request, db, group.id, isImport);
    const rows = await db.prepare(`SELECT ${FIELDS} FROM expenses
      WHERE group_id = ? AND deleted_at IS NULL ORDER BY date DESC, created_at DESC, id ASC`).bind(group.id).all<Expense>();
    return json({ expenses: rows.results });
  } catch (error) {
    if (error instanceof ApiError) return json({ error: error.message }, error.status, error.headers);
    return json({ error: "unavailable" }, 503);
  }
}
