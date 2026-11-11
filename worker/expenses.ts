import { categories, isValidDate, MAX_AMOUNT, type Expense } from "../src/model";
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

async function createExpense(request: Request, db: D1Database, familyId: string) {
  const input = await readObject(request);
  const { amount, description, category, date } = expenseFields(input);
  const { operationId } = input;
  if (Object.keys(input).length !== 5
    || typeof operationId !== "string" || !/^[A-Za-z0-9_-]{1,128}$/.test(operationId)) {
    throw new ApiError(400, "invalid_request");
  }
  // Fixed key order makes comparison independent of JSON whitespace/property order.
  const requestJson = JSON.stringify({ amount, description, category, date });
  const expense: Expense = {
    id: crypto.randomUUID(), amount, description, category: category as Expense["category"],
    date, version: 1, createdAt: new Date().toISOString(),
  };
  const responseJson = JSON.stringify({ expense });
  // D1 serializes this transactional batch. A repeat inserts neither row; failures
  // roll back both rows. No in-memory lock or check-before-transaction is needed.
  const results = await db.batch([
    db.prepare(`INSERT INTO expenses
      (id, family_id, amount, description, category, date, version, created_at, updated_at)
      SELECT ?, ?, ?, ?, ?, ?, 1, ?, ?
      WHERE NOT EXISTS (SELECT 1 FROM expense_operations WHERE family_id = ? AND operation_id = ?)`)
      .bind(expense.id, familyId, amount, description, category, date, expense.createdAt, expense.createdAt,
        familyId, operationId),
    db.prepare(`INSERT INTO expense_operations (family_id, operation_id, request_json, response_json, expense_id)
      SELECT ?, ?, ?, ?, id FROM expenses WHERE id = ?
      ON CONFLICT(family_id, operation_id) DO NOTHING`)
      .bind(familyId, operationId, requestJson, responseJson, expense.id),
    db.prepare("SELECT request_json, response_json FROM expense_operations WHERE family_id = ? AND operation_id = ?")
      .bind(familyId, operationId),
  ]);
  const saved = results[2].results[0] as { request_json: string; response_json: string };
  if (saved.request_json !== requestJson) throw new ApiError(409, "operation_conflict");
  return json(JSON.parse(saved.response_json), 201);
}

async function updateExpense(request: Request, db: D1Database, familyId: string, id: string) {
  const input = await readObject(request);
  const { amount, description, category, date } = expenseFields(input);
  const { version } = input;
  if (Object.keys(input).length !== 5
    || typeof version !== "number" || !Number.isSafeInteger(version) || version < 1) {
    throw new ApiError(400, "invalid_request");
  }
  // Keep the conditional write and conflict snapshot in one transaction so another
  // edit cannot interleave between them. Both statements enforce family ownership.
  const [updated, current] = await db.batch<Expense>([
    db.prepare(`UPDATE expenses SET amount = ?, description = ?, category = ?, date = ?,
      version = version + 1, updated_at = ?
      WHERE id = ? AND family_id = ? AND deleted_at IS NULL AND version = ? RETURNING ${FIELDS}`)
      .bind(amount, description, category, date, new Date().toISOString(), id, familyId, version),
    db.prepare(`SELECT ${FIELDS} FROM expenses WHERE id = ? AND family_id = ? AND deleted_at IS NULL`).bind(id, familyId),
  ]);
  if (updated.results[0]) return json({ expense: updated.results[0] });
  if (current.results[0]) return json({ error: "version_conflict", expense: current.results[0] }, 409);
  throw new ApiError(404, "not_found");
}

async function deleteExpense(request: Request, db: D1Database, familyId: string, id: string) {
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
      WHERE id = ? AND family_id = ? AND deleted_at IS NULL AND version = ? RETURNING ${FIELDS}`)
      .bind(timestamp, timestamp, id, familyId, version),
    db.prepare(`SELECT ${FIELDS} FROM expenses WHERE id = ? AND family_id = ? AND deleted_at IS NULL`)
      .bind(id, familyId),
  ]);
  if (deleted.results[0]) return json({ deleted: true });
  if (current.results[0]) return json({ error: "version_conflict", expense: current.results[0] }, 409);
  throw new ApiError(404, "not_found");
}

export async function handleExpenses(request: Request, db: D1Database): Promise<Response | null> {
  const url = new URL(request.url);
  const edit = ["PUT", "DELETE"].includes(request.method) ? /^\/api\/expenses\/([^/]+)$/.exec(url.pathname) : null;
  if (!edit && (url.pathname !== "/api/expenses" || !["GET", "POST"].includes(request.method))) return null;
  try {
    if (request.method !== "GET") checkCsrf(request);
    if (url.search) throw new ApiError(400, "invalid_request");
    const family = await requireSession(request, db);
    if (edit) return request.method === "DELETE"
      ? await deleteExpense(request, db, family.id, edit[1])
      : await updateExpense(request, db, family.id, edit[1]);
    if (request.method === "POST") return await createExpense(request, db, family.id);
    const rows = await db.prepare(`SELECT ${FIELDS} FROM expenses
      WHERE family_id = ? AND deleted_at IS NULL ORDER BY date DESC, created_at DESC, id ASC`).bind(family.id).all<Expense>();
    return json({ expenses: rows.results });
  } catch (error) {
    if (error instanceof ApiError) return json({ error: error.message }, error.status, error.headers);
    return json({ error: "unavailable" }, 503);
  }
}
