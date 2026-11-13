import { HttpClient, HttpError } from "../api/httpClient";
import type { Snapshot } from "../model";
import { InvalidCodeError, type GroupAccess } from "../repository";

const CODE = /^XPNS-(?:[0-9A-F]{4}-){7}[0-9A-F]{4}$/;
const object = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const date = (value: unknown) => typeof value === "string" && Number.isFinite(Date.parse(value));

function sessionGroup(payload: unknown): string {
  if (!object(payload) || !object(payload.group) || !object(payload.session)
    || typeof payload.group.id !== "string" || !payload.group.id.trim()
    || payload.group.currency !== "VND" || payload.group.timeZone !== "Asia/Ho_Chi_Minh"
    || !date(payload.group.createdAt) || !date(payload.session.expiresAt))
    throw new HttpError("invalid_response");
  return payload.group.id;
}

/** Cookie authentication only; access secrets never enter persistent browser storage. */
export class ServerGroupAccess implements GroupAccess {
  private groupId: string | null = null;
  private code: string | null = null;
  private creation: Promise<Snapshot> | undefined;
  private uncertainCreation: HttpError | undefined;

  constructor(private readonly client = new HttpClient()) {}

  private snapshot(): Snapshot {
    return { schema: 1, expenses: [], code: this.code, session: this.groupId !== null };
  }

  private clear() {
    this.groupId = null;
    this.code = null;
    this.uncertainCreation = undefined;
  }

  async restore(): Promise<Snapshot> {
    let payload: unknown;
    try {
      payload = await this.client.request("/api/session");
    } catch (error) {
      if (!(error instanceof HttpError) || error.status !== 401) throw error;
      this.clear();
      return this.snapshot();
    }
    const groupId = sessionGroup(payload);
    if (this.groupId !== groupId || this.uncertainCreation) this.code = null;
    this.groupId = groupId;
    this.uncertainCreation = undefined;
    return this.snapshot();
  }

  enter(code?: string): Promise<Snapshot> {
    if (code !== undefined) return this.login(code);
    return Promise.reject(new Error("Invitation required"));
  }

  create(invitationCode: string): Promise<Snapshot> {
    // Share the entire POST + reconciliation, including concurrent explicit retries.
    if (!this.creation) {
      this.creation = this.createGroup(invitationCode).finally(() => { this.creation = undefined; });
    }
    return this.creation;
  }

  private async login(input: string): Promise<Snapshot> {
    const code = input.trim().toUpperCase();
    if (!CODE.test(code)) throw new InvalidCodeError();
    let payload: unknown;
    try {
      payload = await this.client.request("/api/session", { method: "POST", body: { code } });
    } catch (error) {
      if (error instanceof HttpError && error.kind === "invalid_code") throw new InvalidCodeError();
      throw error;
    }
    this.groupId = sessionGroup(payload);
    this.code = null;
    this.uncertainCreation = undefined;
    return this.snapshot();
  }

  private async reconcileCreation(): Promise<Snapshot> {
    const error = this.uncertainCreation!;
    const snapshot = await this.restore();
    if (!snapshot.session) throw error;
    return snapshot;
  }

  private async createGroup(invitationCode: string): Promise<Snapshot> {
    if (this.uncertainCreation) return this.reconcileCreation();
    try {
      const payload = await this.client.request("/api/groups", { method: "POST", body: { invitationCode } });
      const groupId = sessionGroup(payload);
      if (!object(payload) || typeof payload.code !== "string" || !CODE.test(payload.code))
        throw new HttpError("invalid_response");
      this.groupId = groupId;
      this.code = payload.code;
      return this.snapshot();
    } catch (error) {
      // Both a transport failure and an unusable success body can hide a committed write.
      if (!(error instanceof HttpError)
        || (error.kind !== "unavailable" && error.kind !== "invalid_response")) throw error;
      this.uncertainCreation = error;
      return this.reconcileCreation();
    }
  }

  async leave(): Promise<Snapshot> {
    const payload = await this.client.request("/api/session", { method: "DELETE" });
    if (!object(payload) || payload.ok !== true) throw new HttpError("invalid_response");
    this.clear();
    return this.snapshot();
  }

  async rotateCode(): Promise<Snapshot> {
    throw new Error("Server group code rotation is not supported");
  }

  async endOtherSessions(): Promise<void> {
    throw new Error("Ending other server sessions is not supported");
  }
}
