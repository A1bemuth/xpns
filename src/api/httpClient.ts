export type HttpErrorKind =
  | "unauthorized" | "invalid_code" | "rate_limited" | "conflict"
  | "unavailable" | "invalid_response" | "request_failed";

/** Payload is retained for adapters (for example, the latest expense on 409).
 * Never put response bodies or submitted credentials in error messages. */
export class HttpError extends Error {
  constructor(
    public readonly kind: HttpErrorKind,
    public readonly status?: number,
    public readonly payload?: unknown,
    public readonly retryAfter?: string,
  ) {
    super(`API request failed: ${kind}`);
    this.name = "HttpError";
  }
}

type Options = {
  method?: "GET" | "POST" | "PUT" | "DELETE";
  body?: unknown;
  signal?: AbortSignal;
};

/** Same-origin JSON transport. No retries: a failed write may have committed.
 * Success payloads are unknown until validated by the domain adapter. */
export class HttpClient {
  constructor(private readonly fetcher: typeof fetch = globalThis.fetch.bind(globalThis)) {}

  async request(path: string, options: Options = {}): Promise<unknown> {
    if (!path.startsWith("/api/") || /[\\?#]/.test(path) || /(^|\/)\.{1,2}(\/|$)/.test(path) || /%/i.test(path))
      throw new TypeError("Expected an absolute /api/ path");
    const method = options.method ?? "GET";
    let response: Response;
    try {
      response = await this.fetcher(path, {
        method,
        credentials: "same-origin",
        cache: "no-store",
        redirect: "error",
        headers: {
          Accept: "application/json",
          ...(options.body === undefined ? {} : { "Content-Type": "application/json" }),
        },
        body: options.body === undefined ? undefined : JSON.stringify(options.body),
        signal: options.signal,
      });
    } catch (error) {
      if (options.signal?.aborted) throw error;
      throw new HttpError("unavailable");
    }
    let payload: unknown;
    try {
      if (response.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json")
        throw new Error("Expected JSON");
      payload = await response.json();
    } catch {
      // HTTP error classification remains useful even for an HTML proxy error.
      if (response.ok) throw new HttpError("invalid_response", response.status);
    }
    if (response.ok) return payload;
    const kind: HttpErrorKind = response.status === 401
      ? method === "POST" && path === "/api/session" ? "invalid_code" : "unauthorized"
      : response.status === 429 ? "rate_limited"
      : response.status === 409 ? "conflict"
      : response.status >= 500 ? "unavailable"
      : "request_failed";
    throw new HttpError(kind, response.status, payload, response.headers.get("Retry-After") ?? undefined);
  }
}
