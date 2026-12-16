/**
 * Portfolio Builder — every Direct-plan mutual fund, not only the Fund Scorecard's top picks (owner, 2026-12-16:
 * "the funds I want to give are not there").
 *
 * UNIVERSE_GROUPS   the categories the Scorecard does not rate (debt, index, FoF, solution-oriented), by AMFI category
 * groupFunds(slug, plan) → Promise<{ funds: FundInfo[], all: FundInfo[], reason }>   ranked by 3-year return (else 1-year)
 * searchFunds(query, plan, limit) → Promise<[{ code, name, amc, category, slug, cls }]>   name search over the universe
 * fundForCode(code, plan) → Promise<{ slug, cls, fund: FundInfo } | null>   a searched fund with its figures: a rated
 *   category gives the Scorecard's score and rank; any other fund gets its NAV history and returns
 * classOf(slug) → "equity" | "hybrid" | "debt" | "commodity" | null   for the groups defined here
 *
 * FundInfo is the shape portfolio-data.js uses ({ code, isin, name, amc, score, rank, series, r1y, r3y, r5y, … }).
 * ETFs are left out: they need a demat account (owner: Gold FoF, not Gold ETF, for the same reason).
 */

import { EQUITY_CATEGORIES } from "../fund-research/research-config.js";
import { HYBRID_CATEGORIES } from "../fund-scorecard/scorecard-config.js";
import { trailingReturn } from "../../../calculation-engine/analytics/returns.js";
import { GOLD_FOF_FILTER, GOLD_FOF_SLUG } from "../../../calculation-engine/model-portfolio/config.js";
import { loadNavHistories, loadValuationData } from "../../shared/market-data.js";
import { categoryFunds, extractAmc } from "./portfolio-data.js";

const GOLD_SILVER = /\b(gold|silver|precious)\b/i;
const DEBT_WORDS = /\b(gilt|g-?sec|sdl|bond|psu|debt|crisil|t-?bill|treasury|liquid|money market|overnight|target maturity|corporate|state development|ibx)\b/i;

/** Categories outside the Scorecard. `test` (optional) narrows a broad AMFI category by fund name. */
export const UNIVERSE_GROUPS = [
  { slug: "u-liquid",        cls: "debt", group: "Debt", name: "Liquid",              amfi: ["Liquid Fund"] },
  { slug: "u-overnight",     cls: "debt", group: "Debt", name: "Overnight",           amfi: ["Overnight Fund"] },
  { slug: "u-money-market",  cls: "debt", group: "Debt", name: "Money Market",        amfi: ["Money Market Fund"] },
  { slug: "u-ultra-short",   cls: "debt", group: "Debt", name: "Ultra / Low Duration", amfi: ["Ultra Short Term Fund", "Ultra Short Duration Fund", "Ultra Short to Short Term Fund", "Low Duration Fund"] },
  { slug: "u-short",         cls: "debt", group: "Debt", name: "Short Duration",      amfi: ["Short Term Fund", "Short Duration Fund"] },
  { slug: "u-corporate",     cls: "debt", group: "Debt", name: "Corporate Bond",      amfi: ["Corporate Bond Fund"] },
  { slug: "u-banking-psu",   cls: "debt", group: "Debt", name: "Banking & PSU",       amfi: ["Banking and PSU Fund"] },
  { slug: "u-gilt",          cls: "debt", group: "Debt", name: "Gilt",                amfi: ["Gilt Fund", "10-year Constant Maturity Gilt Fund", "Gilt (legacy)"] },
  { slug: "u-dynamic-bond",  cls: "debt", group: "Debt", name: "Dynamic Bond",        amfi: ["Dynamic Term Fund", "Dynamic Bond"] },
  { slug: "u-medium",        cls: "debt", group: "Debt", name: "Medium / Long Duration", amfi: ["Medium Term Fund", "Medium Duration Fund", "Medium to Long Term Fund", "Medium to Long Duration Fund", "Long Term Fund", "Income (legacy)"] },
  { slug: "u-credit",        cls: "debt", group: "Debt", name: "Credit Risk",         amfi: ["Credit Risk Fund"] },
  { slug: "u-floater",       cls: "debt", group: "Debt", name: "Floater",             amfi: ["Floating Interest Rates Fund"] },
  { slug: "u-debt-index",    cls: "debt", group: "Debt", name: "Debt Index / Target Maturity", amfi: ["Index Funds - Debt", "Index Funds"], test: (n) => DEBT_WORDS.test(n) && !GOLD_SILVER.test(n) },
  { slug: "u-equity-index",  cls: "equity", group: "Index & Global", name: "Equity Index Funds", amfi: ["Index Funds - Equity", "Index Funds"], test: (n) => !DEBT_WORDS.test(n) && !GOLD_SILVER.test(n) },
  { slug: "u-overseas",      cls: "equity", group: "Index & Global", name: "International (FoF Overseas)", amfi: ["FoF Overseas"] },
  { slug: "u-fof-domestic",  cls: "hybrid", group: "Index & Global", name: "FoF – Domestic",  amfi: ["FoF Domestic"], test: (n) => !GOLD_SILVER.test(n) },
  { slug: "u-silver",        cls: "commodity", group: "Commodity", name: "Silver Fund of Funds", amfi: ["FoF Domestic", "Index Funds"], test: (n) => /\bsilver\b/i.test(n) && !/\bgold\b/i.test(n) },
  { slug: "u-retirement",    cls: "hybrid", group: "Solution", name: "Retirement",       amfi: ["Retirement Fund"] },
  { slug: "u-childrens",     cls: "hybrid", group: "Solution", name: "Children's",       amfi: ["Children's Fund"] },
];
const GROUP_BY_SLUG = new Map(UNIVERSE_GROUPS.map((g) => [g.slug, g]));
export const universeGroup = (slug) => GROUP_BY_SLUG.get(slug) ?? null;
export const classOf = (slug) => GROUP_BY_SLUG.get(slug)?.cls ?? null;

// Scorecard categories by AMFI name (rated: score and rank come from the Scorecard). ELSS and Contra are rated too —
// the model baskets leave them out, but an adviser may still want one for a client.
const RATED = [...EQUITY_CATEGORIES.map((c) => ({ ...c, cls: "equity" })), ...HYBRID_CATEGORIES.map((c) => ({ ...c, cls: c.slug === "arbitrage" ? "debt" : "hybrid" }))];
const RATED_BY_AMFI = new Map(RATED.flatMap((c) => (c.amfi ?? []).map((a) => [a, c])));

const isGoldFof = (s) => s.category === GOLD_FOF_FILTER.amfi && GOLD_FOF_FILTER.include.test(s.schemeName) && !GOLD_FOF_FILTER.exclude.test(s.schemeName);

/** Where one listed scheme belongs: { slug, cls, label } (null when it is not offered, e.g. an ETF). */
function placeOf(s) {
  if (isGoldFof(s)) return { slug: GOLD_FOF_SLUG, cls: "commodity", label: "Gold Fund of Fund" };
  const rated = RATED_BY_AMFI.get(s.category);
  if (rated) return { slug: rated.slug, cls: rated.cls, label: rated.name };
  const g = UNIVERSE_GROUPS.find((x) => x.amfi.includes(s.category) && (!x.test || x.test(s.schemeName)));
  return g ? { slug: g.slug, cls: g.cls, label: g.name } : null;
}

let schemesJob = null;
async function schemes(plan) {
  schemesJob ??= loadValuationData().then((m) => (m.error ? { error: m.error, list: [] } : { list: m.schemes }));
  const r = await schemesJob;
  if (r.error) schemesJob = null;
  return { error: r.error ?? null, list: r.list.filter((s) => s.plan === plan && s.active !== false) };
}

const returnsOf = (series) => ({
  r1y: series ? trailingReturn(series, { years: 1 }) : null,
  r3y: series ? trailingReturn(series, { years: 3 }) : null,
  r5y: series ? trailingReturn(series, { years: 5 }) : null,
});
const infoOf = (s, series, place) => ({
  code: s.schemeCode, isin: s.isin ?? null, name: s.schemeName, amc: extractAmc(s.schemeName), score: null, rank: null, quartile: null,
  series: series ?? null, sector: null, category: place?.label ?? s.category, ...returnsOf(series), benchName: null, b1y: null, b3y: null, b5y: null,
});
const byReturn = (a, b) => (b.r3y ?? -Infinity) - (a.r3y ?? -Infinity) || (b.r1y ?? -Infinity) - (a.r1y ?? -Infinity);

const groupCache = new Map();
/** Every fund of one universe group with its NAV history, best 3-year return first (1-year for younger funds). */
export function groupFunds(slug, plan = "Direct") {
  const g = GROUP_BY_SLUG.get(slug);
  if (!g) return Promise.resolve({ funds: [], all: [], reason: "Unknown category." });
  const key = `${slug}|${plan}`;
  if (!groupCache.has(key)) {
    const job = (async () => {
      const { error, list } = await schemes(plan);
      if (error) return { funds: [], all: [], reason: `The fund list could not be loaded: ${error}` };
      const picked = list.filter((s) => g.amfi.includes(s.category) && (!g.test || g.test(s.schemeName)) && !isGoldFof(s));
      if (!picked.length) return { funds: [], all: [], reason: `No ${plan} plan ${g.name} funds are listed.` };
      const navs = await loadNavHistories(picked.map((s) => s.schemeCode), { years: 6 });
      if (navs.error) return { funds: [], all: [], reason: `NAV history is not available right now (${navs.error}).` };
      const funds = picked.map((s) => infoOf(s, navs.histories[s.schemeCode], g)).filter((f) => f.r1y !== null).sort(byReturn).map((f, i) => ({ ...f, rank: i + 1 }));
      return { funds, all: funds, reason: funds.length ? null : `No ${g.name} fund has a one-year record yet.` };
    })().catch((e) => ({ funds: [], all: [], reason: `Could not load this category (${e.message}).` }));
    groupCache.set(key, job.then((r) => { if (!r.funds.length) groupCache.delete(key); return r; }));
  }
  return groupCache.get(key);
}

/** The list for any category the page offers: a Scorecard category, Gold FoF or one of the groups above. */
export const listFor = (slug, plan = "Direct") => (GROUP_BY_SLUG.has(slug) ? groupFunds(slug, plan) : categoryFunds(slug, plan));

const norm = (s) => s.toLowerCase().replace(/[^a-z0-9&]+/g, " ").trim();

/** Funds whose name holds every word of the query (fund house, category, theme…), best match first. */
export async function searchFunds(query, plan = "Direct", limit = 12) {
  const words = norm(query).split(" ").filter(Boolean);
  if (!words.length) return [];
  const { list } = await schemes(plan);
  const hits = [];
  for (const s of list) {
    const name = norm(s.schemeName);
    const hay = `${name} ${norm(s.category ?? "")}`;
    if (!words.every((w) => hay.includes(w))) continue;
    const place = placeOf(s);
    if (!place) continue;
    // Starts-with matches and shorter names first (the plain fund rather than a series or plan variant).
    const score = (name.startsWith(words[0]) ? 0 : 1) * 1000 + name.length;
    hits.push({ code: s.schemeCode, name: s.schemeName, amc: extractAmc(s.schemeName), category: place.label, slug: place.slug, cls: place.cls, score });
  }
  return hits.sort((a, b) => a.score - b.score).slice(0, limit);
}

/** A fund chosen from the search, with its figures (the rated list's entry when its category is rated). */
export async function fundForCode(code, plan = "Direct") {
  const { list } = await schemes(plan);
  const s = list.find((x) => x.schemeCode === code);
  if (!s) return null;
  const place = placeOf(s);
  if (!place) return null;
  const fromList = await listFor(place.slug, plan).catch(() => null);
  const known = fromList?.funds.find((f) => f.code === code) ?? fromList?.all?.find((f) => f.code === code);
  if (known) return { slug: place.slug, cls: place.cls, fund: known };
  const navs = await loadNavHistories([code], { years: 6 });
  return { slug: place.slug, cls: place.cls, fund: infoOf(s, navs.histories?.[code], place) };
}
