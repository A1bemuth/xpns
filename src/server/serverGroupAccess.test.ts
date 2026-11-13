import { afterEach, expect, it, vi } from "vitest";
import { HttpClient, HttpError } from "../api/httpClient";
import { InvalidCodeError } from "../repository";
import { ServerGroupAccess } from "./serverGroupAccess";

const code = "XPNS-0123-4567-89AB-CDEF-0123-4567-89AB-CDEF";
const session = {
  group: { id: "group-1", currency: "VND", timeZone: "Asia/Ho_Chi_Minh", createdAt: "2026-11-11T00:00:00.000Z" },
  session: { expiresAt: "2026-12-11T00:00:00.000Z" },
};
const active = { schema: 1, expenses: [], session: true, code: null };
const empty = { ...active, session: false };
const json = (body: unknown, status = 200, headers = {}) => new Response(JSON.stringify(body), {
  status, headers: { "Content-Type": "application/json", ...headers },
});
function setup() {
  const fetcher = vi.fn<typeof fetch>();
  return { fetcher, access: new ServerGroupAccess(new HttpClient(fetcher)) };
}
afterEach(() => vi.unstubAllGlobals());

it("creates an empty group with cookies and keeps the code only in this instance", async () => {
  const { access, fetcher } = setup();
  for (const name of ["localStorage", "sessionStorage", "indexedDB"]) {
    vi.stubGlobal(name, new Proxy({}, { get() { throw new Error("Persistent storage accessed"); } }));
  }
  fetcher.mockResolvedValueOnce(json({ ...session, code }, 201)).mockImplementation(async () => json(session));
  expect(await access.create("ABC234")).toEqual({ ...active, code });
  expect(fetcher).toHaveBeenNthCalledWith(1, "/api/groups", expect.objectContaining({ method: "POST", body: JSON.stringify({ invitationCode: "ABC234" }), credentials: "same-origin" }));
  expect(await access.restore()).toEqual({ ...active, code });
  expect(await new ServerGroupAccess(new HttpClient(fetcher)).restore()).toEqual(active);
});

it("normalizes login and forgets even a previously known creation code", async () => {
  const { access, fetcher } = setup();
  fetcher.mockResolvedValueOnce(json({ ...session, code })).mockResolvedValueOnce(json(session));
  await access.create("ABC234");
  expect(await access.enter(`  ${code.toLowerCase()}  `)).toEqual(active);
  expect(fetcher).toHaveBeenLastCalledWith("/api/session", expect.objectContaining({ method: "POST", body: JSON.stringify({ code }) }));
});

it.each(["", "XPNS-123456", code.replace("0123", "G123"), code.replace("0123", "01 23"), `${code}-0000`])("rejects malformed code locally: %s", async (input) => {
  const { access, fetcher } = setup();
  await expect(access.enter(input)).rejects.toBeInstanceOf(InvalidCodeError);
  expect(fetcher).not.toHaveBeenCalled();
});

it("maps an unknown code to InvalidCodeError", async () => {
  const { access, fetcher } = setup();
  fetcher.mockResolvedValue(json({ error: "unauthorized" }, 401));
  await expect(access.enter(code)).rejects.toBeInstanceOf(InvalidCodeError);
});

it("clears expired access and the known code on restore 401", async () => {
  const { access, fetcher } = setup();
  fetcher.mockResolvedValueOnce(json({ ...session, code })).mockResolvedValueOnce(json({}, 401)).mockResolvedValueOnce(json(session));
  await access.create("ABC234");
  expect(await access.restore()).toEqual(empty);
  expect(await access.restore()).toEqual(active);
});

it("forgets the code when the cookie points to another group", async () => {
  const { access, fetcher } = setup();
  fetcher.mockResolvedValueOnce(json({ ...session, code })).mockResolvedValueOnce(json({ ...session, group: { ...session.group, id: "group-2" } }));
  await access.create("ABC234");
  expect(await access.restore()).toEqual(active);
});

it("clears state only after confirmed logout", async () => {
  const { access, fetcher } = setup();
  fetcher.mockResolvedValueOnce(json({ ...session, code })).mockResolvedValueOnce(json({ ok: true })).mockResolvedValueOnce(json(session));
  await access.create("ABC234");
  expect(await access.leave()).toEqual(empty);
  expect(fetcher).toHaveBeenNthCalledWith(2, "/api/session", expect.objectContaining({ method: "DELETE", body: undefined }));
  expect(await access.restore()).toEqual(active);
});

it.each(["restore", "leave", "login"] as const)("propagates network and server errors from %s", async (action) => {
  const { access, fetcher } = setup();
  const run = () => action === "login" ? access.enter(code) : access[action]();
  fetcher.mockRejectedValueOnce(new TypeError("network")).mockResolvedValueOnce(json({}, 503));
  await expect(run()).rejects.toEqual(new HttpError("unavailable"));
  await expect(run()).rejects.toMatchObject({ kind: "unavailable", status: 503 });
  expect(fetcher).toHaveBeenCalledTimes(2);
});

it.each(["create", "login", "leave"] as const)("preserves rate limits for %s without retry", async (action) => {
  const { access, fetcher } = setup();
  fetcher.mockResolvedValue(json({}, 429, { "Retry-After": "60" }));
  await expect(action === "leave" ? access.leave() : action === "login" ? access.enter(code) : access.create("ABC234"))
    .rejects.toMatchObject({ kind: "rate_limited", status: 429, retryAfter: "60" });
  expect(fetcher).toHaveBeenCalledTimes(1);
});

it.each([null, {}, { ...session, group: null }, { ...session, group: { ...session.group, id: "" } },
  { ...session, group: { ...session.group, currency: "USD" } },
  { ...session, group: { ...session.group, timeZone: "UTC" } },
  { ...session, group: { ...session.group, createdAt: "bad" } },
  { ...session, session: { expiresAt: 123 } },
])("validates restore and login responses: %j", async (payload) => {
  const { access, fetcher } = setup();
  fetcher.mockImplementation(async () => json(payload));
  await expect(access.restore()).rejects.toMatchObject({ kind: "invalid_response" });
  await expect(access.enter(code)).rejects.toMatchObject({ kind: "invalid_response" });
});

it.each([json({}, 503), json({ ok: false }), json(null)])("retains known access after unsuccessful logout", async (response) => {
  const { access, fetcher } = setup();
  fetcher.mockResolvedValueOnce(json({ ...session, code })).mockResolvedValueOnce(response).mockResolvedValueOnce(json(session));
  await access.create("ABC234");
  await expect(access.leave()).rejects.toBeInstanceOf(HttpError);
  expect(await access.restore()).toEqual({ ...active, code });
});

it.each(["network", "server", "invalid", "missing-code"])("reconciles uncertain creation (%s) without repeating POST", async (failure) => {
  const { access, fetcher } = setup();
  if (failure === "network") fetcher.mockRejectedValueOnce(new TypeError("lost response"));
  else fetcher.mockResolvedValueOnce(failure === "server" ? json({}, 503) : failure === "invalid" ? json(null) : json(session));
  fetcher.mockResolvedValueOnce(json(session));
  expect(await access.create("ABC234")).toEqual(active);
  expect(fetcher.mock.calls.map(([path, init]) => [path, init?.method])).toEqual([["/api/groups", "POST"], ["/api/session", "GET"]]);
});

it("allows a new explicit creation only after reconciliation confirms no session", async () => {
  const { access, fetcher } = setup();
  fetcher.mockRejectedValueOnce(new Error("lost")).mockResolvedValueOnce(json({}, 401)).mockResolvedValueOnce(json({ ...session, code }));
  await expect(access.create("ABC234")).rejects.toMatchObject({ kind: "unavailable" });
  expect(fetcher).toHaveBeenCalledTimes(2);
  expect(await access.create("ABC234")).toEqual({ ...active, code });
});

it("keeps uncertainty through failed checks and retries GET before any new creation", async () => {
  const { access, fetcher } = setup();
  fetcher.mockRejectedValueOnce(new Error("lost"))
    .mockResolvedValueOnce(json({}, 503)).mockRejectedValueOnce(new Error("offline"))
    .mockResolvedValueOnce(json({})).mockResolvedValueOnce(json(session));
  await expect(access.create("ABC234")).rejects.toMatchObject({ kind: "unavailable" });
  await expect(access.create("ABC234")).rejects.toMatchObject({ kind: "unavailable" });
  await expect(access.create("ABC234")).rejects.toMatchObject({ kind: "invalid_response" });
  expect(await access.create("ABC234")).toEqual(active);
  expect(fetcher.mock.calls.map(([, init]) => init?.method)).toEqual(["POST", "GET", "GET", "GET", "GET"]);
});

it("shares concurrent creation including its cookie reconciliation", async () => {
  const { access, fetcher } = setup();
  let resolve!: (response: Response) => void;
  fetcher.mockRejectedValueOnce(new Error("lost"))
    .mockImplementationOnce(() => new Promise<Response>((done) => { resolve = done; }));
  const first = access.create("ABC234");
  const second = access.create("ABC234");
  expect(second).toBe(first);
  await vi.waitFor(() => expect(fetcher).toHaveBeenCalledTimes(2));
  const third = access.create("ABC234");
  expect(third).toBe(first);
  resolve(json(session));
  expect(await Promise.all([first, second, third])).toEqual([active, active, active]);
  expect(fetcher).toHaveBeenCalledTimes(2);
});

it("reports invalid creation responses if reconciliation finds no session", async () => {
  const { access, fetcher } = setup();
  fetcher.mockResolvedValueOnce(json({ ...session, code: "bad" })).mockResolvedValueOnce(json({}, 401));
  await expect(access.create("ABC234")).rejects.toMatchObject({ kind: "invalid_response" });
});

it("explicitly rejects unsupported actions without HTTP", async () => {
  const { access, fetcher } = setup();
  await expect(access.rotateCode()).rejects.toThrow("not supported");
  await expect(access.endOtherSessions()).rejects.toThrow("not supported");
  expect(fetcher).not.toHaveBeenCalled();
});
