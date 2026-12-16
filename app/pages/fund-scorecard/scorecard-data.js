/**
 * Data for one Fund Scorecard category and plan, loaded once per visit and shared.
 *
 * scorecardData(category, plan) → Promise<{ asOf, funds, benchmark, schemes, peerStats, metadataAsOf } | { error }>
 *   funds: [{ code, name, series, aum, benchmarkSeries?, benchmarkName? }] — every listed fund of the category with
 *   stored NAV history. Sector / thematic funds are measured against their own index (from the peer statistics'
 *   verified mapping); every other category against its SEBI benchmark (research-config.js).
 */

import { loadBenchmarkHistories, loadFundMetadata, loadNavHistories, loadPeerStats, loadValuationData } from "../../shared/market-data.js";
import { RESEARCH_YEARS } from "../fund-research/research-config.js";
import { isIndexFund } from "../../../calculation-engine/index.js";
import { ETF_EQUITY_AMFI, ETF_PLAN, etfNameMatch } from "./scorecard-config.js";

const cache = new Map();
// Categories where each fund is rated vs its own peer-stats benchmark rather than a single category benchmark.
// Sectoral/thematic: each fund has its own sector index. Hybrid blends: each fund has its own composite benchmark.
export const OWN_INDEX_CATEGORIES = new Set(["sectoral-thematic"]);

export function scorecardData(category, plan) {
  const key = `${category.slug}|${plan}`;
  if (!cache.has(key)) {
    cache.set(key, load(category, plan).then((result) => {
      if (result.error) cache.delete(key);
      return result;
    }));
  }
  return cache.get(key);
}

/**
 * Index-fund sub-category (scorecard-config INDEX_SCORECARD): the plan's index funds whose verified benchmark (peer
 * statistics' mapping) is the sub-category's index, each measured against that index.
 */
async function loadIndex(category, plan, market) {
  const all = market.schemes.filter((s) => s.plan === plan && s.active !== false && isIndexFund(s));
  const allStats = await loadPeerStats(all.map((s) => s.schemeCode));
  // Index Funds & ETFs are one category: the ETFs tracking the same index join (one plan, so in both views).
  const match = etfNameMatch(category.slug);
  const etfs = match ? market.schemes.filter((s) => s.plan === ETF_PLAN && s.active !== false && ETF_EQUITY_AMFI.includes(s.category) && match(s.schemeName)) : [];
  const schemes = [...all.filter((s) => allStats?.funds?.[String(s.schemeCode)]?.benchmark?.code === category.index.code), ...etfs];
  if (!schemes.length) return { error: `No ${plan} plan index funds or ETFs tracking ${category.index.name} are listed.` };
  const codes = schemes.map((s) => s.schemeCode);
  const [navs, metadata, indices] = await Promise.all([
    loadNavHistories(codes, { years: RESEARCH_YEARS }), loadFundMetadata(codes), loadBenchmarkHistories([category.index.code], { years: RESEARCH_YEARS }),
  ]);
  if (navs.error) return { error: `NAV history is not available right now (${navs.error}).` };
  if (!metadata) return { error: "Fund details (AUM) are not available right now — funds cannot be checked against the AUM condition." };
  const benchmark = indices?.[category.index.code]?.series ?? null;
  if (!benchmark) return { error: `The ${category.index.name} index history is not available right now.` };
  const funds = schemes.map((s) => ({ code: s.schemeCode, name: s.schemeName, scheme: s, series: navs.histories[s.schemeCode],
    aum: metadata.funds?.[String(s.schemeCode)]?.aum ?? null, benchmarkSeries: benchmark })).filter((f) => f.series?.dates.length);
  if (!funds.length) return { error: "None of these funds has stored NAV history yet." };
  const asOf = funds.reduce((latest, f) => (f.series.last > latest ? f.series.last : latest), "");
  return { asOf, funds, benchmark, peerStats: allStats, metadataAsOf: metadata.generatedAt ?? null };
}

/**
 * ETF sub-category (scorecard-config ETF_SCORECARD): the listed ETFs of its AMFI categories (matched to the index by
 * name for equity ETFs), each measured against the tracked index. ETFs have one plan, so the plan switch does not apply.
 */
async function loadEtf(category, market) {
  const schemes = market.schemes.filter((s) => s.plan === ETF_PLAN && s.active !== false && category.amfi.includes(s.category)
    && (!category.nameMatch || category.nameMatch(s.schemeName)));
  if (!schemes.length) return { error: `No ETFs tracking ${category.index.name} are listed.` };
  const codes = schemes.map((s) => s.schemeCode);
  const [navs, metadata, indices, peerStats] = await Promise.all([
    loadNavHistories(codes, { years: RESEARCH_YEARS }), loadFundMetadata(codes), loadBenchmarkHistories([category.index.code], { years: RESEARCH_YEARS }), loadPeerStats(codes),
  ]);
  if (navs.error) return { error: `NAV history is not available right now (${navs.error}).` };
  if (!metadata) return { error: "Fund details (AUM) are not available right now — ETFs cannot be checked against the AUM condition." };
  const benchmark = indices?.[category.index.code]?.series ?? null;
  if (!benchmark) return { error: `The ${category.index.name} history is not available right now.` };
  const funds = schemes.map((s) => ({ code: s.schemeCode, name: s.schemeName, scheme: s, series: navs.histories[s.schemeCode],
    aum: metadata.funds?.[String(s.schemeCode)]?.aum ?? null, benchmarkSeries: benchmark })).filter((f) => f.series?.dates.length);
  if (!funds.length) return { error: "None of these ETFs has stored NAV history yet." };
  const asOf = funds.reduce((latest, f) => (f.series.last > latest ? f.series.last : latest), "");
  return { asOf, funds, benchmark, peerStats, metadataAsOf: metadata.generatedAt ?? null };
}

async function load(category, plan) {
  const market = await loadValuationData();
  if (market.error) return { error: `The fund list could not be loaded: ${market.error}` };
  if (category.etf) return loadEtf(category, market);
  if (category.kind === "index") return loadIndex(category, plan, market);
  const schemes = market.schemes.filter((s) => s.plan === plan && s.active !== false && category.amfi.includes(s.category));
  if (!schemes.length) return { error: `No ${plan} plan funds are listed in ${category.name}.` };
  const codes = schemes.map((s) => s.schemeCode);
  const own = OWN_INDEX_CATEGORIES.has(category.slug) || Boolean(category.ownBenchmark);
  // Load category benchmark concurrently with NAVs/peer stats; own-fund benchmarks come after peer stats resolves.
  const [navs, peerStats, metadata, categoryIndices] = await Promise.all([
    loadNavHistories(codes, { years: RESEARCH_YEARS }), loadPeerStats(codes), loadFundMetadata(codes),
    loadBenchmarkHistories([category.benchmark.code], { years: RESEARCH_YEARS }),
  ]);
  if (navs.error) return { error: `NAV history is not available right now (${navs.error}).` };
  if (!metadata) return { error: "Fund details (AUM) are not available right now — funds cannot be checked against the AUM condition." };

  const ownCodes = own ? [...new Set(codes.map((c) => peerStats?.funds?.[String(c)]?.benchmark?.code).filter(Boolean))] : [];
  const ownIndices = ownCodes.length ? await loadBenchmarkHistories(ownCodes, { years: RESEARCH_YEARS }) : {};
  const indices = { ...(categoryIndices ?? {}), ...(ownIndices ?? {}) };
  const benchmark = indices?.[category.benchmark.code]?.series ?? null;
  if (!benchmark) return { error: `The ${category.benchmark.name} index history is not available right now.` };

  const funds = schemes.map((s) => {
    const series = navs.histories[s.schemeCode];
    const ownIndex = own ? peerStats?.funds?.[String(s.schemeCode)]?.benchmark : null;
    const ownSeries = ownIndex?.code ? indices?.[ownIndex.code]?.series ?? null : null;
    return {
      code: s.schemeCode, name: s.schemeName, scheme: s, series,
      aum: metadata.funds?.[String(s.schemeCode)]?.aum ?? null,
      ...(ownSeries ? { benchmarkSeries: ownSeries, benchmarkName: ownIndex.name } : {}),
    };
  }).filter((f) => f.series?.dates.length);
  if (!funds.length) return { error: "None of these funds has stored NAV history yet." };
  const asOf = funds.reduce((latest, f) => (f.series.last > latest ? f.series.last : latest), "");
  return { asOf, funds, benchmark, peerStats, metadataAsOf: metadata.generatedAt ?? null };
}
