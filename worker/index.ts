import type { Env } from "./types";
import { applySecurityHeaders, generateCspNonce } from "./lib/security";
import { handleApiRoute, handleHealthz, handleMetricsBeacon } from "./routes/api";
import { handleOgRoute } from "./routes/og";
import { handleSharePageRoute } from "./routes/share";
import { handlePairRoute } from "./routes/pair";

export { PairRoom } from "./durable-objects/PairRoom";

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const path = url.pathname;

    // WebSocket upgrades must be returned unmodified without wrapping headers
    if (path === "/pair/ws" && request.headers.get("Upgrade") === "websocket") {
      return handlePairRoute(request, env);
    }

    let response: Response;
    const nonce = generateCspNonce();

    if (path === "/healthz") {
      response = await handleHealthz(env);
    } else if (path === "/m") {
      response = await handleMetricsBeacon(request, env);
    } else if (path.startsWith("/api/")) {
      response = await handleApiRoute(request, env);
    } else if (path.startsWith("/s/")) {
      response = await handleSharePageRoute(request, env);
    } else if (path.startsWith("/og/")) {
      response = await handleOgRoute(request, env);
    } else if (path.startsWith("/pair/")) {
      response = await handlePairRoute(request, env);
    } else if (env.ASSETS) {
      response = await env.ASSETS.fetch(request);
    } else {
      response = new Response("Not Found", { status: 404 });
    }

    return applySecurityHeaders(response, nonce);
  }
} satisfies ExportedHandler<Env>;
