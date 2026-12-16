// /api/model-portfolio-picks — the Portfolio Builder's fixed fund line-up (owner, 2026-12-10): the funds of each basket
// are set once a quarter (Jan–Mar, Apr–Jun, Jul–Sep, Oct–Dec) through the admin login and stay as they are until the
// admin changes them; NAVs, returns and every analysis stay live. Admin and team read the same file on this server, so
// a change shows for both at once.
//   GET   any signed-in login → { picks: { version, baskets: { [id]: { quarter, savedAt, A: {slug: code}, B } } } | null, canEdit }
//   POST  admin login + the Fund Scorecard edit password → { basketId, quarter, A, B, swaps?, mix? } replaces that basket's line-up
// Saved to config/model-portfolio-picks.json (config/ is never served). Every value is checked against the basket
// definitions before it is written; the password is checked by the pipeline (only its salted hash is stored).
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { ROOT } from "../config.js";
import { BodyTooLarge, readBody, sendJson } from "../lib/http.js";
import { log } from "../lib/logger.js";
import { runPipeline } from "../lib/python.js";
import { GOLD_FOF_SLUG, MODEL_PORTFOLIOS } from "../../calculation-engine/model-portfolio/config.js";
import { LineupError, applyLineup, cleanMix, cleanSwaps } from "../../calculation-engine/model-portfolio/lineup.js";

export const PICKS_FILE = process.env.PROSPERR_PICKS_FILE || path.join(ROOT, "config", "model-portfolio-picks.json");
const MAX_BODY = 8 * 1024;
const QUARTER = /^20\d\d-Q[1-4]$/;

class PicksError extends Error {}

/** The slugs an option holds: its equity categories, its hybrid, arbitrage and the Gold FoF. */
export function optionSlugs(basket, key) {
  return [...new Set([...basket.equityOptions[key].categories.map((c) => c.slug), basket.hybrid[key], "arbitrage", GOLD_FOF_SLUG])];
}

/** One basket's line-up from the request, checked: known basket, both options, each slug once, scheme codes only. */
export function validateBasket(raw) {
  if (!raw || typeof raw !== "object") throw new PicksError("Send { basketId, quarter, A, B }");
  const basket = MODEL_PORTFOLIOS.find((p) => p.id === raw.basketId);
  if (!basket) throw new PicksError("Unknown basket");
  if (!QUARTER.test(String(raw.quarter ?? ""))) throw new PicksError("The quarter must look like 2027-Q1");
  // A line's category may be changed (lineup.js); the funds are then checked against the changed categories.
  let swaps;
  try { swaps = cleanSwaps(basket, raw.swaps); } catch (error) { throw new PicksError(error instanceof LineupError ? error.message : "Category changes are not readable"); }
  // The mix (asset split and equity shares) may be changed too; checked against the basket's own lines.
  let mix;
  try { mix = cleanMix(basket, raw.mix); } catch (error) { throw new PicksError(error instanceof LineupError ? error.message : "The mix is not readable"); }
  const effective = applyLineup(basket, { swaps, mix });
  const out = { quarter: raw.quarter };
  if (Object.keys(swaps.A).length || Object.keys(swaps.B).length) out.swaps = swaps;
  if (mix) out.mix = mix;
  for (const key of ["A", "B"]) {
    const given = raw[key];
    if (!given || typeof given !== "object") throw new PicksError(`Option ${key} is missing`);
    const slugs = optionSlugs(effective, key);
    if (Object.keys(given).some((slug) => !slugs.includes(slug))) throw new PicksError(`Option ${key} has a category that is not in this basket`);
    out[key] = {};
    for (const slug of slugs) {
      const code = given[slug];
      if (code === null || code === undefined) continue;   // no fund for that line (the page then shows why)
      if (!Number.isInteger(code) || code < 1 || code > 9_999_999) throw new PicksError(`Option ${key}: not a scheme code`);
      out[key][slug] = code;
    }
  }
  return out;
}

export async function readPicks() {
  try {
    const data = JSON.parse(await readFile(PICKS_FILE, "utf8"));
    return data && typeof data === "object" && data.baskets ? data : null;
  } catch (error) {
    if (error.code !== "ENOENT") log(`model picks: ${error.message}`);
    return null;
  }
}

async function writePicks(data) {
  await mkdir(path.dirname(PICKS_FILE), { recursive: true });
  const temp = `${PICKS_FILE}.tmp`;
  await writeFile(temp, `${JSON.stringify(data, null, 2)}\n`, "utf8");
  await rename(temp, PICKS_FILE);   // whole file or nothing: a reader never sees half a write
}

async function passwordOk(password) {
  if (typeof password !== "string" || !password || password.length > 200) return false;
  const { code } = await runPipeline("scorecard_settings.py", ["verify"], { input: JSON.stringify({ password }), allowFailure: true });
  return code === 0;
}

// Live updates: every open Portfolio Builder page (admin or team) keeps one Server-Sent Events stream; a save is pushed
// to all of them at once, so the team sees the new funds within a second (the page's 60-second re-read stays as a backup).
const listeners = new Set();
const HEARTBEAT_MS = 25_000;
const MAX_LISTENERS = 200;

export function picksEvents({ req, res }) {
  if (req.method !== "GET") return sendJson(res, 405, { error: "GET only" });
  if (listeners.size >= MAX_LISTENERS) return sendJson(res, 503, { error: "Too many open pages" });
  res.writeHead(200, { "Content-Type": "text/event-stream; charset=utf-8", "Cache-Control": "no-store", Connection: "keep-alive", "X-Accel-Buffering": "no" });
  res.write("retry: 5000\n: connected\n\n");
  const beat = setInterval(() => res.write(": ping\n\n"), HEARTBEAT_MS);
  listeners.add(res);
  const close = () => { clearInterval(beat); listeners.delete(res); };
  req.on("close", close);
  res.on("error", close);
}

export function announce(basketId, savedAt) {   // exported for the tests
  const message = `event: picks\ndata: ${JSON.stringify({ basketId, savedAt })}\n\n`;
  for (const res of listeners) { try { res.write(message); } catch { listeners.delete(res); } }
}

let saving = Promise.resolve();   // one save at a time, so two admins cannot overwrite each other's basket

export async function modelPicks({ req, res, role }) {
  const isAdmin = role === "admin";
  try {
    if (req.method === "GET") return sendJson(res, 200, { picks: await readPicks(), canEdit: isAdmin });
    if (req.method !== "POST" || !isAdmin) return sendJson(res, 403, { error: "Only the admin login can change the Portfolio Builder funds" });
    const body = JSON.parse(await readBody(req, MAX_BODY) || "null");
    const line = validateBasket(body);
    if (!(await passwordOk(body.password))) return sendJson(res, 403, { error: "The edit password is not correct" });
    const result = (saving = saving.catch(() => {}).then(async () => {
      const data = (await readPicks()) ?? { version: 1, baskets: {} };
      data.baskets[body.basketId] = { ...line, savedAt: new Date().toISOString() };
      await writePicks(data);
      return data;
    }));
    const saved = await result;
    announce(body.basketId, saved.baskets[body.basketId].savedAt);
    return sendJson(res, 200, { picks: saved, canEdit: true });
  } catch (error) {
    if (error instanceof PicksError || error instanceof SyntaxError) return sendJson(res, 400, { error: error instanceof PicksError ? error.message : "Send JSON" });
    if (error instanceof BodyTooLarge) return sendJson(res, 413, { error: "Too large" });
    log(`model picks: ${error.message}`);
    return sendJson(res, 503, { error: "The Portfolio Builder funds are not available right now" });
  }
}
