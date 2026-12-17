import { handleAuth } from "./auth";
import { handleExpenses } from "./expenses";

async function dispatch(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url);

  if (request.method === "GET" && url.pathname === "/api/health") {
    try {
      await env.DB.prepare("SELECT 1").first();
      return Response.json({ status: "ok", database: "ok" });
    } catch {
      return Response.json(
        { status: "error", database: "unavailable" },
        { status: 503 },
      );
    }
  }

  return await handleAuth(request, env.DB)
    ?? await handleExpenses(request, env.DB)
    ?? Response.json({ error: "Not found" }, { status: 404 });
}

export default {
  async fetch(request, env) {
    const response = await dispatch(request, env);
    if (response.status >= 500) {
      const path = new URL(request.url).pathname;
      const route = ["/api/health", "/api/groups", "/api/session", "/api/expenses", "/api/expenses/import"].includes(path)
        ? path : /^\/api\/expenses\/[^/]+$/.test(path) ? "/api/expenses/:id" : "unknown";
      console.error({
        event: "api_server_error",
        method: ["GET", "POST", "PUT", "DELETE"].includes(request.method) ? request.method : "OTHER",
        route,
        status: response.status,
      });
    }
    return response;
  },
} satisfies ExportedHandler<Env>;
