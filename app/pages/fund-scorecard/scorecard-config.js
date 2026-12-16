/**
 * Fund Scorecard — which categories are shown. Independent of Fund Research's own switch (research-config.js).
 *
 * SCORECARD_LIVE: slugs that have live ratings (others show "Mapping pending" on the category page).
 * HOME_SECTIONS: all asset-class sections shown on the home page, each with its category cards.
 */

import { INDEX_FAMILY, TRACKED_INDICES } from "../../../calculation-engine/index.js";

export const SCORECARD_LIVE = new Set([
  // Equity — all categories
  "large-cap", "mid-cap", "large-mid-cap", "small-cap", "multi-cap", "flexi-cap",
  "focused", "value", "contra", "dividend-yield", "elss", "sectoral-thematic",
  // Hybrid — all categories
  "aggressive-hybrid", "balanced-advantage", "multi-asset", "equity-savings", "conservative-hybrid", "arbitrage",
  // Other Funds
  "fof-domestic", "fof-overseas", "retirement", "childrens",
]);

/**
 * Hybrid fund categories — mirroring the EQUITY_CATEGORIES shape so the scorecard page can load and render them.
 * Multi Asset, Balanced Advantage and Equity Savings use each fund's own peer-stats benchmark (OWN_BENCHMARK_CATEGORIES).
 */
export const HYBRID_CATEGORIES = [
  { slug: "aggressive-hybrid",   accent: "green",  icon: "trend",   name: "Aggressive Hybrid",       benchmark: { code: "AUB11", name: "CRISIL Hybrid 35+65 – Aggressive Index" }, amfi: ["Aggressive Hybrid Fund"] },
  { slug: "balanced-advantage",  accent: "teal",   icon: "pie",     name: "Balanced Advantage",      benchmark: { code: "OB48",  name: "NIFTY 50" },                               amfi: ["Balanced Advantage / Dynamic Asset Allocation"], ownBenchmark: true },
  { slug: "multi-asset",         accent: "amber",  icon: "layers",  name: "Multi Asset Allocation",  benchmark: { code: "OB48",  name: "NIFTY 50" },                               amfi: ["Multi Asset Allocation"],                        ownBenchmark: true },
  { slug: "equity-savings",      accent: "blue",   icon: "wallet",  name: "Equity Savings",          benchmark: { code: "OB48",  name: "NIFTY 50" },                               amfi: ["Equity Savings"],                                ownBenchmark: true },
  { slug: "conservative-hybrid", accent: "olive",  icon: "shield",  name: "Conservative Hybrid",     benchmark: { code: "AUB8",  name: "CRISIL Hybrid 85+15 – Conservative Index" },amfi: ["Conservative Hybrid Fund"] },
  { slug: "arbitrage",           accent: "steel",  icon: "refresh", name: "Arbitrage",               benchmark: { code: "OB49",  name: "NIFTY 50 Arbitrage Index" },               amfi: ["Arbitrage Fund"] },
];

/**
 * Other Funds — fund of funds and goal-based funds hold very different things (gold, equity, debt, overseas), so each
 * fund is measured against its own peer-stats benchmark (ownBenchmark); NIFTY 50 is used only where none is mapped.
 */
const OWN = { code: "OB48", name: "NIFTY 50" };
export const OTHER_CATEGORIES = [
  { slug: "fof-domestic", accent: "teal",   icon: "layers",  name: "FoF – Domestic",  benchmark: OWN, amfi: ["FoF Domestic"],      ownBenchmark: true },
  { slug: "fof-overseas", accent: "violet", icon: "pie",     name: "FoF – Overseas",  benchmark: OWN, amfi: ["FoF Overseas"],      ownBenchmark: true },
  { slug: "retirement",   accent: "green",  icon: "shield",  name: "Retirement",      benchmark: OWN, amfi: ["Retirement Fund"],   ownBenchmark: true },
  { slug: "childrens",    accent: "amber",  icon: "sparkle", name: "Children's",      benchmark: OWN, amfi: ["Children's Fund"],   ownBenchmark: true },
];

/** Any rated category (equity, hybrid, other, index) by slug, or null. */
export function scorecardCategory(slug, equity = []) {
  return equity.find((c) => c.slug === slug) ?? HYBRID_CATEGORIES.find((c) => c.slug === slug) ?? OTHER_CATEGORIES.find((c) => c.slug === slug)
    ?? INDEX_SCORECARD.find((c) => c.slug === (ETF_ALIAS[slug] ?? slug)) ?? ETF_SCORECARD.find((c) => c.slug === slug) ?? null;
}

/**
 * Index Funds: one category card; its sub-categories are the indices in calculation-engine/index-funds.js
 * TRACKED_INDICES, grouped by family. Each is rated against funds tracking the same index.
 */
export const INDEX_CARD = { slug: "index-funds", name: "Index Funds", accent: "steel", icon: "pie", note: "rated on tracking" };
export const INDEX_SCORECARD = TRACKED_INDICES.map((t) => ({ ...t, kind: "index", index: { code: t.code, name: t.name }, benchmark: { code: t.code, name: t.name } }));
const SHORT = { broad: "Broad market", factor: "Factor", sector: "Sector" };
const INDEX_ONLY_GROUPS = ["broad", "factor", "sector"].map((family) => ({ family, label: SHORT[family], title: INDEX_FAMILY[family].label, items: INDEX_SCORECARD.filter((c) => c.family === family) }));

/**
 * Index Funds & ETFs — one category (owner, 2026-12-10). Both are rated on how closely they track their index, so each
 * index (NIFTY 50, Sensex, Bank…) ranks its index funds AND its ETFs together. Index funds belong to an index by their
 * verified benchmark; ETFs by the index in their scheme name (most ETFs have no verified benchmark in the peer statistics).
 * ETFs have one plan, so they appear under both the Regular and the Direct view. Gold and Silver ETFs (verified domestic
 * gold price, price of silver) are their own group; debt and overseas ETFs each track their own index (too few per index
 * to rank), so they stay "mapping in progress".
 */
const norm = (name) => ` ${String(name).toLowerCase().replace(/[^a-z0-9:]+/g, " ").replace(/\b(nifty|bse)(\d)/g, "$1 $2").replace(/\s+/g, " ")} `;
const ETF_NAME = {
  "idx-nifty-50": (n) => / nifty 50 /.test(n) && !/ (equal|value|shariah|next|quality|momentum|arbitrage) /.test(n),
  "idx-sensex": (n) => / sensex /.test(n) && !/ (next|top) /.test(n),
  "idx-next-50": (n) => / nifty next 50 /.test(n),
  "idx-midcap-150": (n) => / nifty midcap 150 /.test(n) && !/ (momentum|quality) /.test(n),
  "idx-smallcap-250": (n) => / nifty smallcap 250 /.test(n) && !/ (momentum|quality) /.test(n),
  "idx-nifty-500": (n) => / nifty 500 /.test(n) && !/ (momentum|value|quality|low|healthcare|multicap|flexicap|growth) /.test(n),
  "idx-momentum-30": (n) => / nifty 200 momentum 30 /.test(n),
  "idx-equal-weight-50": (n) => / nifty 50 equal weight /.test(n),
  "idx-bank": (n) => / nifty bank /.test(n),
  "idx-it": (n) => / nifty it /.test(n),
};
export const ETF_EQUITY_AMFI = ["Equity ETF", "Other ETFs", "Other ETF"];
export const ETF_PLAN = "ETF";
/** The ETFs that track an index of the Index Funds list, by scheme name; null for other indices. */
export const etfNameMatch = (indexSlug) => (ETF_NAME[indexSlug] ? (name) => ETF_NAME[indexSlug](norm(name)) : null);
export const isEtfScheme = (scheme) => scheme?.plan === ETF_PLAN;

/** Gold and Silver ETFs: their own group of the Index Funds & ETFs category (ETFs only). */
export const ETF_SCORECARD = [
  { slug: "gold-etf", name: "Gold", code: "SBGOLD", indexName: "Domestic Gold Price", family: "commodity", accent: "amber", icon: "sparkle", amfi: ["Gold ETF"] },
  { slug: "silver-etf", name: "Silver", code: "OB202", indexName: "Price of Silver", family: "commodity", accent: "steel", icon: "sparkle", amfi: ["Silver ETF"] },
].map((c) => ({ ...c, kind: "index", etf: true, index: { code: c.code, name: c.indexName }, benchmark: { code: c.code, name: c.indexName } }));
/** Earlier ETF addresses and the home cards: an equity ETF group opens its index's combined page. */
export const ETF_ALIAS = {
  "equity-etf": "idx-nifty-50",
  ...Object.fromEntries(TRACKED_INDICES.map((t) => [`etf-${t.slug.replace(/^idx-/, "")}`, t.slug])),
};
/** Kept for links from the ETF cards (Equity ETF → NIFTY 50; Gold; Silver). */
export const ETF_HOME_LINK = { "equity-etf": "idx-nifty-50", "gold-etf": "gold-etf", "silver-etf": "silver-etf" };
/** Debt and overseas ETFs: shown on the home page as mapping in progress. */
export const ETF_PENDING = [
  { slug: "debt-etf", accent: "blue", icon: "shield", name: "Debt ETF", sub: "fixed income", amfi: ["Debt ETF", "Index Funds - Debt"] },
  { slug: "overseas-etf", accent: "violet", icon: "pie", name: "Overseas ETF", sub: "international markets", amfi: ["ETFs investing overseas"] },
];

/** All sections shown on the Fund Scorecard home page, in display order. */
export const HOME_SECTIONS = [
  {
    slug: "equity", icon: "equity", accent: "navy", title: "Equity Funds",
    text: "Funds investing predominantly in equity shares of companies, measured within their SEBI category.",
    categories: [
      { slug: "large-cap",        accent: "blue",   icon: "building",  name: "Large Cap",          sub: "vs NIFTY 100",             amfi: ["Large Cap Fund"] },
      { slug: "mid-cap",          accent: "teal",   icon: "layers",    name: "Mid Cap",             sub: "vs NIFTY Midcap 150",      amfi: ["Mid Cap Fund"] },
      { slug: "large-mid-cap",    accent: "violet", icon: "pie",       name: "Large & Mid Cap",     sub: "vs NIFTY LargeMidcap 250", amfi: ["Large & Mid Cap Fund"] },
      { slug: "small-cap",        accent: "green",  icon: "sparkle",   name: "Small Cap",           sub: "vs NIFTY Smallcap 250",    amfi: ["Small Cap Fund"] },
      { slug: "multi-cap",        accent: "amber",  icon: "layers",    name: "Multi Cap",           sub: "vs NIFTY 500 Multicap",    amfi: ["Multi Cap Fund"] },
      { slug: "flexi-cap",        accent: "navy",   icon: "trend",     name: "Flexi Cap",           sub: "vs NIFTY 500",             amfi: ["Flexi Cap Fund"] },
      { slug: "focused",          accent: "red",    icon: "bolt",      name: "Focused",             sub: "vs NIFTY 500",             amfi: ["Focused Fund"] },
      { slug: "value",            accent: "olive",  icon: "wallet",    name: "Value",               sub: "vs NIFTY 500",             amfi: ["Value Fund"] },
      { slug: "contra",           accent: "steel",  icon: "refresh",   name: "Contra",              sub: "vs NIFTY 500",             amfi: ["Contra Fund"] },
      { slug: "dividend-yield",   accent: "green",  icon: "invested",  name: "Dividend Yield",      sub: "vs NIFTY 500",             amfi: ["Dividend Yield Fund"] },
      { slug: "elss",             accent: "violet", icon: "shield",    name: "ELSS (Tax Saver)",    sub: "vs NIFTY 500",             amfi: ["ELSS (Tax Saver)"] },
      { slug: "sectoral-thematic",accent: "teal",   icon: "pie",       name: "Sectoral / Thematic", sub: "own sector index",         amfi: ["Sectoral/Thematic", "Thematic Fund", "Sectoral Fund"] },
    ],
  },
  {
    slug: "hybrid", icon: "hybrid", accent: "green", title: "Hybrid Funds",
    text: "Funds combining equity and fixed income, balancing growth with stability.",
    categories: [
      { slug: "aggressive-hybrid",   accent: "green",  icon: "trend",   name: "Aggressive Hybrid",          sub: "65–80% equity",    amfi: ["Aggressive Hybrid Fund"] },
      { slug: "balanced-advantage",  accent: "teal",   icon: "pie",     name: "Balanced Advantage",          sub: "dynamic equity",   amfi: ["Balanced Advantage / Dynamic Asset Allocation"] },
      { slug: "multi-asset",         accent: "amber",  icon: "layers",  name: "Multi Asset Allocation",      sub: "3+ asset classes", amfi: ["Multi Asset Allocation"] },
      { slug: "equity-savings",      accent: "blue",   icon: "wallet",  name: "Equity Savings",              sub: "equity + arb + debt", amfi: ["Equity Savings"] },
      { slug: "conservative-hybrid", accent: "olive",  icon: "shield",  name: "Conservative Hybrid",         sub: "10–25% equity",    amfi: ["Conservative Hybrid Fund"] },
      { slug: "arbitrage",           accent: "steel",  icon: "refresh", name: "Arbitrage",                   sub: "arbitrage + debt", amfi: ["Arbitrage Fund"] },
    ],
  },
  {
    slug: "index", icon: "index", accent: "blue", title: "Index Funds & ETFs",
    text: "Index funds and exchange-traded funds that replicate a market index, gold or silver — ranked together, on tracking accuracy.",
    categories: "index",   // special: rendered as INDEX_CARD
  },
  {
    slug: "debt", icon: "debt", accent: "steel", title: "Debt Funds",
    text: "Funds investing in fixed income securities, aiming for steady returns with capital preservation.",
    categories: [
      { slug: "liquid",             accent: "blue",   icon: "wallet",  name: "Liquid",               sub: "up to 91 days",           amfi: ["Liquid Fund"] },
      { slug: "overnight",          accent: "teal",   icon: "clock",   name: "Overnight",             sub: "1-day maturity",          amfi: ["Overnight Fund"] },
      { slug: "ultra-short",        accent: "green",  icon: "bolt",    name: "Ultra Short Duration",  sub: "3–6 months",              amfi: ["Ultra Short Duration Fund", "Ultra Short Term Fund", "Ultra Short to Short Term Fund"] },
      { slug: "low-duration",       accent: "olive",  icon: "trend",   name: "Low Duration",          sub: "6–12 months",             amfi: ["Low Duration Fund"] },
      { slug: "money-market",       accent: "amber",  icon: "pie",     name: "Money Market",          sub: "up to 1 year",            amfi: ["Money Market Fund"] },
      { slug: "short-duration",     accent: "navy",   icon: "layers",  name: "Short Duration",        sub: "1–3 years",               amfi: ["Short Duration Fund", "Short Term Fund"] },
      { slug: "medium-duration",    accent: "violet", icon: "shield",  name: "Medium Duration",       sub: "3–4 years",               amfi: ["Medium Duration Fund", "Medium Term Fund"] },
      { slug: "medium-long",        accent: "steel",  icon: "trend",   name: "Medium to Long Duration",sub: "4–7 years",              amfi: ["Medium to Long Duration Fund", "Medium to Long Term Fund"] },
      { slug: "long-duration",      accent: "red",    icon: "trend",   name: "Long Duration",         sub: "7+ years",                amfi: ["Long Term Fund", "Long Duration Fund"] },
      { slug: "dynamic-bond",       accent: "teal",   icon: "refresh", name: "Dynamic Bond",          sub: "flexible duration",       amfi: ["Dynamic Bond", "Dynamic Term Fund"] },
      { slug: "corporate-bond",     accent: "blue",   icon: "building",name: "Corporate Bond",        sub: "AA+ rated",               amfi: ["Corporate Bond Fund"] },
      { slug: "credit-risk",        accent: "amber",  icon: "alert",   name: "Credit Risk",           sub: "below AA rated",          amfi: ["Credit Risk Fund"] },
      { slug: "banking-psu",        accent: "navy",   icon: "shield",  name: "Banking & PSU",         sub: "bank & govt bonds",       amfi: ["Banking and PSU Fund"] },
      { slug: "gilt",               accent: "green",  icon: "shield",  name: "Gilt",                  sub: "government securities",   amfi: ["Gilt Fund"] },
      { slug: "gilt-10yr",          accent: "olive",  icon: "shield",  name: "Gilt – 10 Year",        sub: "constant 10yr maturity",  amfi: ["10-year Constant Maturity Gilt Fund"] },
      { slug: "floater",            accent: "steel",  icon: "trend",   name: "Floater",               sub: "floating rate bonds",     amfi: ["Floating Interest Rates Fund"] },
    ],
  },
  {
    slug: "other", icon: "pie", accent: "amber", title: "Other Funds",
    text: "Goal-based, fund-of-funds and other specialised categories.",
    categories: [
      { slug: "fof-domestic",   accent: "teal",   icon: "layers", name: "FoF – Domestic",    sub: "fund of funds",         amfi: ["FoF Domestic"] },
      { slug: "fof-overseas",   accent: "violet", icon: "pie",    name: "FoF – Overseas",    sub: "international FoFs",    amfi: ["FoF Overseas"] },
      { slug: "retirement",     accent: "green",  icon: "shield", name: "Retirement Fund",   sub: "long-term goal",        amfi: ["Retirement Fund"] },
      { slug: "childrens",      accent: "amber",  icon: "sparkle",name: "Children's Fund",   sub: "long-term goal",        amfi: ["Children's Fund"] },
    ],
  },
];

/** The Index Funds & ETFs category's groups: the index families, then Gold & Silver (ETFs). */
export const INDEX_GROUPS = [...INDEX_ONLY_GROUPS,
  { family: "commodity", label: "Gold & Silver", title: "Gold & Silver ETFs", items: ETF_SCORECARD }];
