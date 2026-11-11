import { handleAuth } from "./auth";
import { handleExpenses } from "./expenses";

export default {
  async fetch(request, env) {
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
  },
} satisfies ExportedHandler<Env>;
