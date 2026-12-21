// /api/* — market data for the website. Each route validates its input, then asks the Python data
// pipeline (which reads Supabase / PulseDB with the keys in .env); the browser never sees a key.
import { BodyTooLarge, readBody, sendJson } from "../lib/http.js";
import { log } from "../lib/logger.js";
import { runPipeline } from "../lib/python.js";
import { downloadObject } from "../lib/supabase.js";
import { LIMITS } from "../config.js";
import { modelPicks, picksEvents } from "./model-picks.js";

const YEARS = /^([1-9]|1\d|20)$/;
const SCHEME_CODES = (max) => new RegExp(`^\\d{1,7}(,\\d{1,7}){0,${max - 1}}$`);
const BENCH = "((OB|OHB|AB|AHB|AUB)\\d{1,5}|SB(GOLD|GS|(OB|OHB|AB|AHB|AUB)\\d{1,5}))";
const BENCH_CODES = new RegExp(`^${BENCH}(,${BENCH}){0,79}$`);
const ISINS = /^IN[A-Z0-9]{9}[0-9](,IN[A-Z0-9]{9}[0-9]){0,79}$/;

// Answers kept in memory for a short while: the data changes once a day (07:00 IST job), while the same lists are asked
// again and again (a category opened twice, the team opening the same page) — each pipeline call costs 1–3 s. Identical
// requests arriving together share one call. Bounded by age and total size; failures are never kept.
const ANSWER_TTL_MS = 15 * 60 * 1000;
const ANSWER_MAX_BYTES = 200 * 1024 * 1024;
const answers = new Map();   // key → { at, body, bytes } (oldest first)
const inFlight = new Map();  // key → Promise<body>
let answerBytes = 0;
function remember(key, body) {
  const bytes = Buffer.byteLength(body);
  if (bytes > ANSWER_MAX_BYTES / 4) return;
  if (answers.has(key)) { answerBytes -= answers.get(key).bytes; answers.delete(key); }
  answers.set(key, { at: Date.now(), body, bytes });
  answerBytes += bytes;
  for (const [k, v] of answers) { if (answerBytes <= ANSWER_MAX_BYTES) break; answers.delete(k); answerBytes -= v.bytes; }
}
function recall(key) {
  const hit = answers.get(key);
  if (!hit) return null;
  if (Date.now() - hit.at > ANSWER_TTL_MS) { answers.delete(key); answerBytes -= hit.bytes; return null; }
  return hit.body;
}

// A GET route that passes a validated list (and optional years) to a pipeline script.
function listRoute({ param, pattern, script, years = false, upper = false, invalid, unavailable }) {
  return async ({ res, query }) => {
    let list = query.get(param) ?? "";
    if (upper) list = list.toUpperCase();
    const y = years ? query.get("years") ?? "" : "";
    if (!pattern.test(list) || (y && !YEARS.test(y))) return sendJson(res, 400, { error: invalid });
    const key = `${script}|${y}|${list}`;
    try {
      let body = recall(key);
      if (!body) {
        if (!inFlight.has(key)) {
          inFlight.set(key, runPipeline(script, [...(y ? [`--years=${y}`] : []), ...list.split(",")])
            .then(({ stdout }) => { if (!stdout) throw new Error(`${script} returned nothing`); remember(key, stdout); return stdout; })
            .finally(() => inFlight.delete(key)));
        }
        body = await inFlight.get(key);
      }
      sendJson(res, 200, body);
    } catch (error) {
      log(`${script}: ${error.message}`);
      sendJson(res, 503, { error: unavailable });
    }
  };
}

const codesError = "codes must be a comma-separated list of scheme codes";

// GET /api/latest-nav -> nav/latest.json from the private Supabase bucket. Cached 10 minutes.
const navCache = { body: null, at: 0 };
async function latestNav({ res }) {
  try {
    if (!navCache.body || Date.now() - navCache.at >= LIMITS.latestNavCacheMs) {
      navCache.body = await downloadObject("nav/latest.json");
      navCache.at = Date.now();
    }
    sendJson(res, 200, navCache.body);
  } catch (error) {
    log(`latest-nav: ${error.message}`);
    sendJson(res, 503, { error: "Latest NAVs are not available right now" });
  }
}

// GET /api/nse-indices -> latest price-index close values from NSE India (Market Pulse / Live Band display).
// PulseDB stores TRI for NIFTY indices; NSE provides the price return values users expect. Cached 15 min.
const nseCache = { body: null, at: 0 };
let nseFlight = null;
async function nseIndices({ res }) {
  try {
    if (!nseCache.body || Date.now() - nseCache.at >= ANSWER_TTL_MS) {
      nseFlight ??= runPipeline("nse_indices.py", []).then(({ stdout }) => {
        if (!stdout) throw new Error("nse_indices.py returned nothing");
        nseCache.body = stdout;
        nseCache.at = Date.now();
        return stdout;
      }).finally(() => { nseFlight = null; });
      await nseFlight;
    }
    sendJson(res, 200, nseCache.body);
  } catch (error) {
    log(`nse-indices: ${error.message}`);
    sendJson(res, 200, '{"indices":{},"error":"NSE data is not available right now"}');
  }
}

// /api/scorecard-settings — GET for both logins (the team's Portfolio Builder ranks funds with the owner's settings, so
// both see the same lists; the reply says whether the visitor may edit). Changes: admin only (app.js refuses a team login). POST save, /verify and /password: admin, and the pipeline script also checks the edit password.
const SETTINGS_COMMANDS = {
  "/api/scorecard-settings": "set",
  "/api/scorecard-settings/verify": "verify",
  "/api/scorecard-settings/password": "password",
};
async function scorecardSettings({ req, res, pathname, role }) {
  const isAdmin = role === "admin";   // the admin login
  try {
    if (req.method === "GET" && pathname === "/api/scorecard-settings") {
      const { stdout } = await runPipeline("scorecard_settings.py", ["get", `--can-edit=${isAdmin}`]);
      if (!stdout) throw new Error("scorecard_settings get returned nothing");
      return sendJson(res, 200, stdout);
    }
    if (req.method !== "POST" || !isAdmin) {
      return sendJson(res, 403, { error: "Only the owner can change the scorecard settings" });
    }
    const body = await readBody(req, LIMITS.settingsBody);
    const command = SETTINGS_COMMANDS[pathname];
    const { stdout, code } = await runPipeline("scorecard_settings.py", [command], { input: body, allowFailure: true });
    if (!stdout) throw new Error(`scorecard_settings ${command} returned nothing`);
    sendJson(res, code === 0 ? 200 : 400, stdout);
  } catch (error) {
    if (error instanceof BodyTooLarge) return sendJson(res, 403, { error: "Only the owner can change the scorecard settings" });
    log(`scorecard-settings: ${error.message}`);
    sendJson(res, 503, { error: "Scorecard settings are not available right now" });
  }
}

const GET_ROUTES = {
  "/api/nav-history": listRoute({
    param: "codes", pattern: SCHEME_CODES(80), script: "nav_api.py", years: true,
    invalid: codesError, unavailable: "NAV history is not available right now",
  }),
  "/api/benchmark-history": listRoute({
    param: "codes", pattern: BENCH_CODES, script: "benchmark_api.py", years: true,
    invalid: "codes must be a comma-separated list of benchmark codes", unavailable: "Benchmark history is not available right now",
  }),
  "/api/peer-stats": listRoute({
    param: "codes", pattern: SCHEME_CODES(80), script: "peer_stats_api.py",
    invalid: codesError, unavailable: "Peer statistics are not available right now",
  }),
  "/api/fund-metadata": listRoute({
    param: "codes", pattern: SCHEME_CODES(400), script: "fund_metadata_api.py",
    invalid: codesError, unavailable: "Fund details are not available right now",
  }),
  "/api/fund-holdings": listRoute({
    param: "isins", pattern: ISINS, script: "holdings_api.py", upper: true,
    invalid: "isins must be a comma-separated list of ISINs", unavailable: "Fund holdings are not available right now",
  }),
  "/api/latest-nav": latestNav,
  "/api/nse-indices": nseIndices,
};

// Optional routes kept out of the repository (the research assistant, assistant-routes.js): used when the file is
// present; the site runs the same without it.
const OPTIONAL_ROUTES = await import("./assistant-routes.js").then((m) => m.ROUTES).catch((error) => {
  if (error?.code !== "ERR_MODULE_NOT_FOUND") log(`assistant routes not loaded: ${error.message}`);
  return {};
});

/** Handles the request when it is an API route; returns false otherwise. */
export async function handleApi(ctx) {
  const { req, pathname } = ctx;
  if (pathname in SETTINGS_COMMANDS) { await scorecardSettings(ctx); return true; }
  if (pathname === "/api/model-portfolio-picks") { await modelPicks(ctx); return true; }
  if (pathname === "/api/model-portfolio-picks/events") { picksEvents(ctx); return true; }
  const route = req.method === "GET" ? GET_ROUTES[pathname] ?? OPTIONAL_ROUTES[pathname] : undefined;
  if (!route) return false;
  await route(ctx);
  return true;
}
