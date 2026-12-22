// The request handler: who is asking → sign-in (every visitor, this PC included: admin or team) → dev hooks → API
// → website files. A team login sees everything except the Fund Scorecard tab (the website hides it; changing its
// settings is refused here) and cannot change the Portfolio Builder funds (routes/model-picks.js).
import { writeFile } from "node:fs/promises";
import { LIMITS, TEST_RESULTS_FILE } from "./config.js";
import { readBody, sendJson, sendText } from "./lib/http.js";
import { log } from "./lib/logger.js";
import { clientAddress, isLoopback, isPrivateAddress } from "./lib/network.js";
import { handleApi } from "./routes/api.js";
import { handlePlanner } from "./routes/planner.js";
import { handlePlannerWeb } from "./routes/planner-web.js";
import { serveStatic } from "./routes/static.js";
import { ROLES, teamGate } from "./routes/team-auth.js";

// Office-network mode (owner, 2026-12-09: "full admin, no login"): started with --lan, every visitor on this PC or a
// private network opens the site straight away with the admin view — no sign-in. Public addresses stay refused.
let openAccess = false;
export function setOpenAccess(on) { openAccess = Boolean(on); }

export async function handleRequest(req, res) {
  try {
    const client = clientAddress(req);
    const isLocalPc = isLoopback(client);
    if (!isLocalPc && !isPrivateAddress(client)) return sendText(res, 403, "Forbidden");

    const url = new URL(req.url, "http://localhost");
    const ctx = { req, res, client, isLocalPc, role: null, pathname: url.pathname, query: url.searchParams };

    if (openAccess) {
      ctx.role = ROLES.ADMIN;
      // Sign-in / sign-out have nothing to do here; an old tab calling them gets a plain OK.
      if (req.method === "POST" && (ctx.pathname === "/__login" || ctx.pathname === "/__logout")) return sendJson(res, 200, { ok: true });
    } else if (await teamGate(ctx)) return;   // nothing but the sign-in page opens before a correct ID + password

    // Who is signed in, for the website (which tabs to show; the sign-out button).
    if (req.method === "GET" && ctx.pathname === "/api/whoami") return sendJson(res, 200, { role: ctx.role, signedIn: !openAccess, open: openAccess });
    // The team may read the scorecard settings (its Portfolio Builder ranks funds with them) but never change them.
    if (ctx.role !== ROLES.ADMIN && ctx.pathname.startsWith("/api/scorecard-settings") && !(req.method === "GET" && ctx.pathname === "/api/scorecard-settings")) {
      return sendJson(res, 403, { error: "The Fund Scorecard is available to the admin login only" });
    }

    // Dev-only (this PC, signed in): test pages POST their result text here so headless runs can read it.
    if (isLocalPc && req.method === "POST" && ctx.pathname === "/__test-results") {
      await writeFile(TEST_RESULTS_FILE, await readBody(req, LIMITS.testResultsBody), "utf8");
      return sendText(res, 200, "ok");
    }

    if (await handlePlannerWeb(ctx)) return;
    if (await handlePlanner(ctx)) return;
    if (await handleApi(ctx)) return;
    if (req.method !== "GET" && req.method !== "HEAD") return sendText(res, 405, "Method not allowed");
    await serveStatic(ctx);
  } catch (error) {
    log(`request failed: ${error.message}`);
    if (!res.headersSent) sendText(res, 500, "Server error");
    else res.destroy();
  }
}
