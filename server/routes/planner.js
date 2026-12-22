// /api/planner/* — the Goal Planner for prospects, proxied to mf-engine-v2. The browser never sees the planner key:
// this server adds it (PLANNER_API_KEY, from .env) to each forwarded request. Only the four prospect routes are
// forwarded; anything else under /api/planner/ is refused. Sign-in (the team gate in app.js) runs before this.
import { LIMITS } from "../config.js";
import { readEnv } from "../lib/env.js";
import { BodyTooLarge, readBody, send, sendJson } from "../lib/http.js";
import { log } from "../lib/logger.js";

const TIMEOUT_MS = 30_000;

// Route → upstream method and path (relative to PLANNER_API_BASE, which ends with the planner's financial_plans path).
const ROUTES = {
  "GET /api/planner/assumptions": { method: "GET", path: "/assumptions" },
  "POST /api/planner/preview": { method: "POST", path: "/preview" },
  "POST /api/planner/preview/report.pdf": { method: "POST", path: "/preview/report.pdf" },
  "POST /api/planner/preview/workbook.xlsx": { method: "POST", path: "/preview/workbook.xlsx" },
};

export function plannerConfigured(env = readEnv()) {
  return Boolean(env.PLANNER_API_BASE && env.PLANNER_API_KEY);
}

/** Forwards a planner request. Returns false when the path is not a planner path. */
export async function handlePlanner(ctx, { env = readEnv(), fetchImpl = fetch } = {}) {
  const { req, res, pathname } = ctx;
  if (!pathname.startsWith("/api/planner/")) return false;

  // The app calls /api/planner/financial_plans/<route>; the short form /api/planner/<route> is accepted too.
  const short = pathname.replace(/^\/api\/planner\/financial_plans\//, "/api/planner/");
  const route = ROUTES[`${req.method} ${short}`];
  if (!route) { sendJson(res, 404, { error: "Not a planner route" }); return true; }
  if (!plannerConfigured(env)) { sendJson(res, 503, { error: "The planner is not configured on this server" }); return true; }

  let body = null;
  if (route.method === "POST") {
    try {
      body = await readBody(req, LIMITS.plannerBody);
    } catch (error) {
      if (error instanceof BodyTooLarge) { sendJson(res, 413, { error: "The plan is too large" }); return true; }
      throw error;
    }
  }

  const base = env.PLANNER_API_BASE.replace(/\/+$/, "");
  const upstreamHeaders = { "x-api-key": env.PLANNER_API_KEY };
  if (body !== null) upstreamHeaders["Content-Type"] = "application/json";

  let upstream;
  try {
    upstream = await fetchImpl(`${base}${route.path}`, {
      method: route.method,
      headers: upstreamHeaders,
      body: body ?? undefined,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (error) {
    log(`planner: upstream unreachable: ${error.message}`);
    sendJson(res, 502, { error: "The planner did not answer. Try again." });
    return true;
  }

  const data = Buffer.from(await upstream.arrayBuffer());
  const headers = {};
  const disposition = upstream.headers.get("content-disposition");
  if (disposition) headers["Content-Disposition"] = disposition;
  send(res, upstream.status, upstream.headers.get("content-type") || "application/octet-stream", data, headers);
  return true;
}
