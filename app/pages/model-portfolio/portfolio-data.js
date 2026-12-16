/**
 * Model Portfolio — fund selection.
 *
 * categoryFunds(slug, plan) → Promise<{ funds: FundInfo[], all: FundInfo[], reason: string | null }>
 *   funds: every rated fund of the category, best first; all: every listed fund (rated first) — a fixed pick is found
 *   here even when it is no longer rated. `reason` says why the list is empty (shown to the user).
 *   FundInfo: { code, isin, name, amc, score, rank, quartile, series, sector, r1y, r3y, r5y,
 *               benchName, b1y, b3y, b5y }   the fund's benchmark (its own index where the category uses one) and its
 *               returns over the same periods, to the fund's latest NAV date
 * topNFunds(slug, plan, n) → Promise<FundInfo[]>
 * loadPortfolioOption(categorySlugs, hybridSlug, plan, optionKey, otherOption)
 *   → Promise<{ [slug]: FundInfo | null, _reasons: { [slug]: string } }>
 * loadFixedOption(slugs, codes, plan) — the admin's fixed line-up ({ slug: scheme code }), same shape, live figures
 * loadBasketFunds(basket, entry, plan, rule) → { A, B, fixed }: the fixed line-up when the admin has set one (entry from
 *   /api/model-portfolio-picks), else the automatic selection below
 * selectionCodes(selection, slugs) → { slug: scheme code } (what the admin saves)
 *
 * Selection rules, per option:
 *   1. A fund house appears at most once in the option.
 *   2. PREFERRED_AMCS (config) are tried first, in their order — e.g. Large Cap: Nippon India, then ICICI Prudential.
 *   3. Option B prefers a different fund house than Option A for the same category, so the two options differ.
 *   4. "sectoral-thematic-2" is the best-ranked sectoral fund from a different sector than the option's first pick.
 *   5. "gold-fof" (Commodity) is a Gold Fund of Fund, ranked by 3-year return, always one of the top GOLD_TOP_N (owner).
 */

import { EQUITY_CATEGORIES } from "../fund-research/research-config.js";
import { HYBRID_CATEGORIES, INDEX_SCORECARD } from "../fund-scorecard/scorecard-config.js";
import { scorecardData } from "../fund-scorecard/scorecard-data.js";
import { scoreCategory, scoreIndexCategory } from "../../../calculation-engine/index.js";
import { anchorNav, trailingReturn } from "../../../calculation-engine/analytics/returns.js";
import { GOLD_BEES_CODE, GOLD_FOF_FILTER, GOLD_TOP_N, GOLD_FOF_SLUG, PREFERRED_AMCS, SECOND_SECTOR_SLUG } from "../../../calculation-engine/model-portfolio/config.js";
import { loadNavHistories, loadScorecardSettings, loadValuationData } from "../../shared/market-data.js";

const ALL_CATS = [...EQUITY_CATEGORIES, ...HYBRID_CATEGORIES, ...INDEX_SCORECARD];
const baseSlug = (slug) => (slug === SECOND_SECTOR_SLUG ? "sectoral-thematic" : slug);
const findCat = (slug) => ALL_CATS.find((c) => c.slug === baseSlug(slug)) ?? null;

const KNOWN_AMCS = [
  "ICICI Prudential", "Nippon India", "Aditya Birla Sun Life", "Mirae Asset", "Kotak Mahindra", "Franklin Templeton",
  "Franklin India", "Canara Robeco", "Parag Parikh", "Motilal Oswal", "WhiteOak Capital", "White Oak", "Invesco India",
  "Baroda BNP Paribas", "Mahindra Manulife", "PGIM India", "JM Financial", "HSBC", "HDFC", "SBI", "Axis", "Kotak", "DSP",
  "Quant", "UTI", "Tata", "Edelweiss", "Sundaram", "Bandhan", "360 ONE", "Navi", "Union", "LIC", "IDBI", "Quantum",
  "Groww", "Zerodha", "Helios", "Old Bridge", "Samco", "ITI", "Shriram", "Bank of India", "Trust",
];

// Longest name first, so "Quantum" is not read as "Quant" (nor "Kotak Mahindra" as "Kotak").
const AMCS_LONGEST_FIRST = [...KNOWN_AMCS].sort((a, b) => b.length - a.length);

export function extractAmc(fundName) {
  const upper = fundName.toUpperCase();
  const hit = AMCS_LONGEST_FIRST.find((amc) => upper.startsWith(amc.toUpperCase()));
  return hit ?? fundName.split(" ").slice(0, 2).join(" ");
}

const returns = (series) => ({
  r1y: series ? trailingReturn(series, { years: 1 }) : null,
  r3y: series ? trailingReturn(series, { years: 3 }) : null,
  r5y: series ? trailingReturn(series, { years: 5 }) : null,
});

/** The benchmark's returns over the fund's own periods (to the fund's latest NAV date). */
function benchReturns(bench, series) {
  const end = series && bench ? anchorNav(bench, series.last) : null;
  const r = (years) => (end ? trailingReturn(bench, { years }, end) : null);
  return { b1y: r(1), b3y: r(3), b5y: r(5) };
}

/** Domestic gold price, read from the Gold BeES NAV (no verified gold price index is stored — as on Fund Research). */
export const GOLD_BENCH_NAME = "Domestic Price of Gold";

let settingsJob = null;
const settingsOnce = () => (settingsJob ??= loadScorecardSettings().catch(() => null));

async function loadScorecardCategory(slug, plan) {
  const cat = findCat(slug);
  if (!cat) return { funds: [], reason: "This category is not part of the Fund Scorecard." };
  // The owner's saved scorecard settings, so each pick matches the Fund Scorecard page's ranking.
  const [loaded, saved] = await Promise.all([scorecardData(cat, plan), settingsOnce()]);
  if (!loaded || loaded.error) return { funds: [], reason: loaded?.error ?? "The scorecard could not be loaded." };
  const card = cat.kind === "index"
    ? scoreIndexCategory({ funds: loaded.funds, asOf: loaded.asOf })
    : scoreCategory({ funds: loaded.funds, benchmark: loaded.benchmark, asOf: loaded.asOf, settings: saved?.settings ?? {} });
  const info = (fund, r = null) => {
    const bench = fund.benchmarkSeries ?? loaded.benchmark ?? null;
    return { code: fund.code, isin: fund.scheme?.isin ?? null, name: fund.name, amc: extractAmc(fund.name), score: r?.score ?? null, rank: r?.rank ?? null,
      quartile: r?.quartile ?? null, series: fund.series ?? null, sector: fund.benchmarkName ?? null, ...returns(fund.series),
      benchName: fund.benchmarkName ?? cat.benchmark?.name ?? null, ...benchReturns(bench, fund.series) };
  };
  const byCode = new Map(loaded.funds.map((f) => [f.code, f]));
  const funds = card.rated.filter((r) => byCode.has(r.code)).map((r) => info(byCode.get(r.code), r));
  const ratedCodes = new Set(funds.map((f) => f.code));
  const all = [...funds, ...loaded.funds.filter((f) => !ratedCodes.has(f.code)).map((f) => info(f))];
  if (!funds.length) return { funds: [], all, reason: card.categoryReason ?? "No fund in this category meets the scorecard conditions yet." };
  return { funds, all, reason: null };
}

/** Gold Fund of Funds: no scorecard category yet, so ranked by 3-year return (all track the gold price). */
async function loadGoldFof(plan) {
  const market = await loadValuationData();
  if (market.error) return { funds: [], reason: `The fund list could not be loaded: ${market.error}` };
  const schemes = market.schemes.filter((s) => s.plan === plan && s.active !== false && s.category === GOLD_FOF_FILTER.amfi
    && GOLD_FOF_FILTER.include.test(s.schemeName) && !GOLD_FOF_FILTER.exclude.test(s.schemeName));
  if (!schemes.length) return { funds: [], reason: `No ${plan} plan Gold Fund of Funds are listed.` };
  const navs = await loadNavHistories([...schemes.map((s) => s.schemeCode), GOLD_BEES_CODE], { years: 12 });
  if (navs.error) return { funds: [], reason: `NAV history is not available right now (${navs.error}).` };
  const gold = navs.histories[GOLD_BEES_CODE] ?? null;
  const funds = schemes
    .map((s) => ({ code: s.schemeCode, isin: s.isin ?? null, name: s.schemeName, amc: extractAmc(s.schemeName), score: null, quartile: null,
      series: navs.histories[s.schemeCode] ?? null, sector: "Gold", ...returns(navs.histories[s.schemeCode]),
      benchName: gold ? GOLD_BENCH_NAME : null, ...benchReturns(gold, navs.histories[s.schemeCode]) }))
    .filter((f) => f.r3y !== null)
    .sort((a, b) => b.r3y - a.r3y)
    .map((f, i) => ({ ...f, rank: i + 1 }));
  return funds.length ? { funds, all: funds, reason: null } : { funds: [], all: [], reason: "No Gold Fund of Fund has a 3-year record yet." };
}

const cache = new Map();

export function categoryFunds(slug, plan = "Direct") {
  const key = `${slug === GOLD_FOF_SLUG ? slug : baseSlug(slug)}|${plan}`;
  if (!cache.has(key)) {
    const job = (slug === GOLD_FOF_SLUG ? loadGoldFof(plan) : loadScorecardCategory(slug, plan))
      .catch((error) => ({ funds: [], reason: `Could not load this category (${error.message}).` }));
    cache.set(key, job.then((r) => { if (!r.funds.length) cache.delete(key); return r; }));
  }
  return cache.get(key);
}

export async function topNFunds(slug, plan = "Direct", n = 5) {
  return (await categoryFunds(slug, plan)).funds.slice(0, n);
}

function choose(slug, pool, usedAmcs, otherAmc) {
  const unused = (c) => !usedAmcs.has(c.amc);
  const tests = [];
  for (const amc of PREFERRED_AMCS[slug] ?? []) tests.push((c) => c.amc.startsWith(amc) && unused(c) && c.amc !== otherAmc);
  for (const amc of PREFERRED_AMCS[slug] ?? []) tests.push((c) => c.amc.startsWith(amc) && unused(c));
  tests.push((c) => unused(c) && c.amc !== otherAmc, unused, () => true);
  for (const test of tests) {
    const pick = pool.find(test);
    if (pick) return pick;
  }
  return null;
}

/**
 * options.requireFiveYears: pick only funds with a 5-year NAV record when the category has any (else any rated fund),
 * so the 5-year figures are the chosen funds' own.
 */
export async function loadPortfolioOption(categorySlugs, hybridSlug, plan = "Direct", optionKey = "A", otherOption = null, options = {}) {
  const slugs = [...new Set([...categorySlugs, hybridSlug, "arbitrage", GOLD_FOF_SLUG])];
  const lists = Object.fromEntries(await Promise.all(slugs.map(async (slug) => [slug, await categoryFunds(slug, plan)])));

  const usedAmcs = new Set();
  const takenCodes = new Set();
  const result = { _reasons: {} };
  for (const slug of slugs) {
    let pool = lists[slug].funds.filter((f) => !takenCodes.has(f.code));
    // Commodity: only from the top Gold Funds of Funds by 3-year return (owner, 2026-12-10).
    if (slug === GOLD_FOF_SLUG) pool = pool.filter((f) => f.rank <= GOLD_TOP_N);
    if (options.requireFiveYears && pool.some((f) => f.r5y !== null)) pool = pool.filter((f) => f.r5y !== null);
    if (slug === SECOND_SECTOR_SLUG) {
      const firstSector = result["sectoral-thematic"]?.sector;
      pool = pool.filter((f) => f.sector && f.sector !== firstSector);
    }
    const pick = choose(slug, pool, usedAmcs, optionKey === "B" ? otherOption?.[slug]?.amc ?? null : null);
    result[slug] = pick;
    if (pick) { usedAmcs.add(pick.amc); takenCodes.add(pick.code); }
    else result._reasons[slug] = lists[slug].reason ?? "No second sector is available in the scorecard.";
  }
  return result;
}

const slugsOf = (basket, key) => [...new Set([...basket.equityOptions[key].categories.map((c) => c.slug), basket.hybrid[key], "arbitrage", GOLD_FOF_SLUG])];

/** The admin's fixed line-up for one option, with today's figures (found among every listed fund of the category). */
export async function loadFixedOption(slugs, codes, plan = "Direct") {
  const result = { _reasons: {} };
  await Promise.all(slugs.map(async (slug) => {
    const code = codes?.[slug];
    if (!code) {
      result[slug] = null;
      result._reasons[slug] = "No fund is set for this line in the fixed line-up.";
      return;
    }
    const list = await categoryFunds(slug, plan);
    const fund = list.funds.find((f) => f.code === code) ?? list.all?.find((f) => f.code === code) ?? null;
    result[slug] = fund;
    if (!fund) result._reasons[slug] = list.funds.length || list.all?.length
      ? "The fixed fund is no longer listed in this category; the admin can choose another."
      : list.reason ?? "This category could not be loaded.";
  }));
  return result;
}

/** Both options of a basket: the admin's fixed line-up when set, else the automatic selection. */
export async function loadBasketFunds(basket, entry, plan = "Direct", rule = {}) {
  if (entry?.A && entry?.B) {
    const [A, B] = await Promise.all(["A", "B"].map((k) => loadFixedOption(slugsOf(basket, k), entry[k], plan)));
    return { A, B, fixed: true };
  }
  const A = await loadPortfolioOption(basket.equityOptions.A.categories.map((c) => c.slug), basket.hybrid.A, plan, "A", null, rule);
  const B = await loadPortfolioOption(basket.equityOptions.B.categories.map((c) => c.slug), basket.hybrid.B, plan, "B", A, rule);
  return { A, B, fixed: false };
}

export const optionSlugs = slugsOf;

/** A selection as scheme codes per line — what the admin saves. */
export function selectionCodes(selection, slugs) {
  return Object.fromEntries(slugs.map((slug) => [slug, selection?.[slug]?.code ?? null]).filter(([, code]) => code));
}
