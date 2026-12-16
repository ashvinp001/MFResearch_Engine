/**
 * Model Portfolio — backtest, bear-phase drawdowns and investment simulation.
 *
 * Hypothetical: today's fund selection, held from the start of each period, no rebalancing.
 *   Portfolio growth = Σ weightᵢ × (NAVᵢ at end / NAVᵢ at start), over the slots that have history on the start date
 *   (`coverage` reports the share of weight that did). Short Duration and Liquid use APPROX_ANNUAL_RETURN, and so does
 *   Arbitrage or Gold when no fund was picked.
 *
 * loadBacktestInputs(benchmarkCode) → Promise<{ bench, n50, n500 }>   index series, cached
 * effectiveAllocation(allocation, { debt, commodity }) → allocation with the switched-off sleeves moved to equity
 * portfolioSlots(portfolio, optionKey, funds, allocation) → [{ label, kind, weight, series, approxAnnual }]
 * backtest(slots, bench, n500) → [{ period, cagr, benchCagr, n500Cagr, alpha, alpha500, absolute, coverage }]
 * bearPhases(slots, n50, n500) → [{ name, short, start, end, portfolio, nifty50, nifty500, path, note }]
 * simulate(slots, bench, { mode, amount, years }) → { dates, invested, portfolio, benchmark, ...totals } (lumpsum / SIP)
 * riskFigures(slots, bench) → { portfolio: { alpha, beta, stdDev, sharpe }, benchmark: { beta, stdDev, sharpe } } | null
 *   3-year risk from 36 month-end returns (engine riskMetrics, as the Portfolio Analysis report); null when the chosen
 *   funds do not cover the whole window.
 */

import { anchorNav, daysBetween, navOn, periodStart, xirr } from "../../../calculation-engine/analytics/returns.js";
import { lastCompletedMonthEnd, monthEnds, riskMetrics } from "../../../calculation-engine/analytics/risk.js";
import { RISK } from "../../../calculation-engine/config.js";
import { loadBenchmarkHistories, loadNavHistories } from "../../shared/market-data.js";
import { APPROX_ANNUAL_RETURN, DEFENSIVE_SPLIT, GOLD_FOF_SLUG } from "../../../calculation-engine/model-portfolio/config.js";
import { weightMap } from "../../../calculation-engine/model-portfolio/weights.js";

export const PERIODS = [
  { label: "1Y", years: 1 }, { label: "3Y", years: 3 }, { label: "5Y", years: 5 }, { label: "7Y", years: 7 }, { label: "10Y", years: 10 },
];

export const BEAR_PHASES = [
  { name: "Global Financial Crisis", short: "2008–09", start: "2008-01-08", end: "2009-03-09", story: "Lehman collapse and the global credit freeze; FIIs pulled out and Indian equities more than halved." },
  { name: "2015–16 Correction", short: "2015–16", start: "2015-03-03", end: "2016-02-29", story: "China devaluation, falling commodities and bank NPA worries dragged markets lower for a year." },
  { name: "IL&FS / NBFC Crisis", short: "2018–19", start: "2018-08-28", end: "2019-02-19", story: "IL&FS defaults froze NBFC funding; mid and small caps were hit hardest." },
  { name: "COVID-19 Crash", short: "2020", start: "2020-01-17", end: "2020-03-23", story: "The fastest crash on record: the nationwide lockdown wiped out over a third of index value in nine weeks." },
  { name: "Rate-Hike Selloff", short: "2022", start: "2022-01-17", end: "2022-06-17", story: "Global inflation, aggressive Fed hikes and the Russia–Ukraine war drove record FII selling." },
];

const DIRECT_PLANS_FROM = "2013-01-01";
// Stored index prices (Pulse) begin in Sep 2016. For earlier phases NIFTY 50 is read from this index fund's NAV
// (stored from Jan 2015); it tracks the index to within its small expense ratio. No NIFTY 500 fund existed before 2021.
const NIFTY50_PROXY = { code: 120716, name: "UTI Nifty 50 Index Fund (Direct)" };
const RECOVERY_DAYS = 120;   // the phase chart runs at least this far past the crash end to show the recovery
const RECOVERY_SEARCH_DAYS = 3 * 365;   // how long after the crash a return to the starting value is looked for

const indexCache = new Map();
function loadIndex(code) {
  if (!indexCache.has(code)) {
    indexCache.set(code, loadBenchmarkHistories([code], { years: 20 }).then((r) => r?.[code]?.series ?? null).catch(() => null));
  }
  return indexCache.get(code);
}

let proxyJob = null;
const loadN50Proxy = () => (proxyJob ??= loadNavHistories([NIFTY50_PROXY.code], { years: 20 })
  .then((r) => r?.histories?.[NIFTY50_PROXY.code] ?? null).catch(() => null));

export async function loadBacktestInputs(benchmarkCode = "OB56") {
  const [bench, n50, n500, n50Proxy] = await Promise.all([loadIndex(benchmarkCode), loadIndex("OB48"), loadIndex("OB56"), loadN50Proxy()]);
  return { bench, n50, n500, n50Proxy };
}

/**
 * The basket's allocation after the "Tailor this basket" switches. Debt can be tailored line by line (owner,
 * 2026-12-11): a debt line switched off passes its share to the debt lines still on, so Debt keeps its percentage;
 * with every debt line off it is the same as Debt off (the share moves to equity). a.debtSplit = the debt lines' split.
 */
export const DEBT_LINES = [
  { key: "arbitrage", label: "Arbitrage" },
  { key: "shortDuration", label: "Short Duration" },
  { key: "liquid", label: "Liquid" },
];
export function effectiveAllocation(allocation, { debt = true, commodity = true, debtLines = {} } = {}) {
  const a = { ...allocation };
  const split = Object.fromEntries(DEBT_LINES.map(({ key }) => [key, debtLines[key] === false ? 0 : DEFENSIVE_SPLIT[key]]));
  const anyDebt = Object.values(split).some((x) => x > 0);
  a.debtSplit = split;
  if (!debt || !anyDebt) { a.equity += a.defensive; a.defensive = 0; }
  if (!commodity) { a.equity += a.gold; a.gold = 0; }
  return a;
}

export function portfolioSlots(portfolio, optionKey, funds, allocation = portfolio.allocation) {
  const f = funds ?? {};
  const w = weightMap(portfolio, optionKey, allocation);   // rounded to 2.5% steps (owner)
  const slots = portfolio.equityOptions[optionKey].categories.map(({ slug }) =>
    ({ label: slug, kind: "equity", weight: w[slug] ?? 0, series: f[slug]?.series ?? null }));
  const hybrid = portfolio.hybrid[optionKey];
  slots.push({ label: hybrid, kind: "hybrid", weight: w[hybrid] ?? 0, series: f[hybrid]?.series ?? null });
  slots.push({ label: "arbitrage", kind: "debt", weight: w.arbitrage ?? 0, series: f.arbitrage?.series ?? null, approxAnnual: APPROX_ANNUAL_RETURN.liquid });
  slots.push({ label: "shortDuration", kind: "debt", weight: w["short-duration"] ?? 0, series: null, approxAnnual: APPROX_ANNUAL_RETURN.shortDuration });
  slots.push({ label: "liquid", kind: "debt", weight: w.liquid ?? 0, series: null, approxAnnual: APPROX_ANNUAL_RETURN.liquid });
  slots.push({ label: GOLD_FOF_SLUG, kind: "commodity", weight: w[GOLD_FOF_SLUG] ?? 0, series: f[GOLD_FOF_SLUG]?.series ?? null, approxAnnual: APPROX_ANNUAL_RETURN.gold });
  return slots.filter((s) => s.weight > 0);
}

/** Growth of each slot from `start` to `date`: NAV ratio, or the approximate rate; null when the fund has no NAV then. */
function slotGrowth(slot, start, date) {
  if (slot.series) {
    const a = navOn(slot.series, start, "previous");
    const b = anchorNav(slot.series, date);
    if (a && b && b.date >= a.date) return b.nav / a.nav;
    if (slot.approxAnnual === undefined) return null;
  }
  if (slot.approxAnnual === undefined) return null;
  const days = Math.max(0, daysBetween(start, date));
  return (1 + slot.approxAnnual) ** (days / 365);
}

/** Weighted growth over the slots that have data; coverage = share of total weight used. */
function growthBetween(slots, start, date) {
  let sum = 0, used = 0, total = 0;
  for (const slot of slots) {
    total += slot.weight;
    const g = slotGrowth(slot, start, date);
    if (g === null) continue;
    sum += slot.weight * g;
    used += slot.weight;
  }
  return used ? { growth: sum / used, coverage: used / total } : null;
}

function endDateOf(slots) {
  const lasts = slots.filter((s) => s.series?.last).map((s) => s.series.last).sort();
  return lasts[0] ?? new Date().toISOString().slice(0, 10);
}

function indexCagr(series, start, end) {
  if (!series) return null;
  const a = navOn(series, start, "previous");
  const b = anchorNav(series, end);
  if (!a || !b) return null;
  const days = daysBetween(a.date, b.date);
  return days > 0 ? (b.nav / a.nav) ** (365 / days) - 1 : null;
}

export function backtest(slots, bench, n500) {
  const end = endDateOf(slots);
  return PERIODS.map(({ label, years }) => {
    const start = periodStart(end, { years });
    const g = growthBetween(slots, start, end);
    const days = daysBetween(start, end);
    const cagr = g && days > 0 ? g.growth ** (365 / days) - 1 : null;
    const benchCagr = indexCagr(bench, start, end);
    const n500Cagr = indexCagr(n500, start, end);
    return {
      period: label, years, start, end, cagr, benchCagr, n500Cagr,
      absolute: g ? g.growth - 1 : null,
      coverage: g?.coverage ?? 0,
      alpha: cagr !== null && benchCagr !== null ? cagr - benchCagr : null,
      alpha500: cagr !== null && n500Cagr !== null ? cagr - n500Cagr : null,
    };
  });
}

function dailyDates(start, end) {
  const dates = [];
  for (let d = start; d <= end; d = new Date(Date.parse(`${d}T00:00:00Z`) + 864e5).toISOString().slice(0, 10)) dates.push(d);
  return dates;
}

function weeklyDates(start, end) {
  const dates = [];
  for (let d = start; d < end; d = new Date(Date.parse(`${d}T00:00:00Z`) + 7 * 864e5).toISOString().slice(0, 10)) dates.push(d);
  dates.push(end);
  return dates;
}

function indexPath(series, start, dates) {
  if (!series) return null;
  const a = navOn(series, start, "previous");
  if (!a) return null;
  return dates.map((d) => { const b = anchorNav(series, d); return b && b.date >= a.date ? (100 * b.nav) / a.nav : null; });
}

/** Lowest point within the crash window and the first date after it back at 100 (the start value), for one path. */
function fallStats(path, dates, inPhase) {
  if (!path?.some((v) => v !== null)) return null;
  let low = Infinity, at = -1;
  path.forEach((v, i) => { if (inPhase[i] && v !== null && v < low) { low = v; at = i; } });
  if (at < 0) return null;
  const back = path.findIndex((v, i) => i > at && v !== null && v >= 100);
  return {
    fall: low / 100 - 1, bottom: dates[at], bottomIndex: at,
    daysToBottom: daysBetween(dates[0], dates[at]),
    recovered: back >= 0 ? dates[back] : null, recoveredIndex: back >= 0 ? back : null,
    daysToRecover: back >= 0 ? daysBetween(dates[at], dates[back]) : null,
  };
}

/**
 * Each bear phase: the portfolio's value path (daily through the crash, weekly after; 100 at the phase start) next to NIFTY 50 and NIFTY 500, with each
 * line's deepest fall, the date of the bottom, the weeks to it, and when it was back at its starting value (searched up to
 * RECOVERY_SEARCH_DAYS after the crash). The chart runs RECOVERY_DAYS past the crash end, or to the later of the two
 * recoveries when that comes sooner than the search limit. The portfolio is measured only when funds holding most of the
 * equity had a NAV at the phase start.
 *   → [{ name, short, start, end, story, dates, inPhase, path, n50Path, n500Path, portfolio, nifty50, nifty500,
 *        stats: { portfolio, nifty50, nifty500 } (fallStats | null), note, sources, n50FromFund }]
 */
export function bearPhases(slots, n50, n500, n50Proxy = null) {
  const equityWeight = slots.filter((s) => s.kind === "equity").reduce((a, s) => a + s.weight, 0);
  const lastData = endDateOf(slots);
  return BEAR_PHASES.map((phase) => {
    const plus = (iso, days) => new Date(Date.parse(`${iso}T00:00:00Z`) + days * 864e5).toISOString().slice(0, 10);
    const searchEnd = [plus(phase.end, RECOVERY_SEARCH_DAYS), lastData].sort()[0];
    // Daily through the crash (so the true bottom is caught), weekly after it.
    const all = [...dailyDates(phase.start, phase.end), ...weeklyDates(plus(phase.end, 7), searchEnd)];
    const inAll = all.map((d) => d <= phase.end);
    const coveredEquity = slots.filter((s) => s.kind === "equity" && s.series && navOn(s.series, phase.start, "previous"))
      .reduce((a, s) => a + s.weight, 0);
    let fullPath = null, note = null;
    if (phase.start < DIRECT_PLANS_FROM) note = "Direct plans began in January 2013 — the portfolio cannot be measured this far back.";
    else if (!equityWeight || coveredEquity / equityWeight < 0.6) note = "Most of today's selected funds were not yet launched in this phase.";
    else fullPath = all.map((d) => { const g = growthBetween(slots, phase.start, d); return g ? 100 * g.growth : null; });
    let full50 = indexPath(n50, phase.start, all);
    const p50FromFund = !full50 && Boolean(full50 = indexPath(n50Proxy, phase.start, all));
    const full500 = indexPath(n500, phase.start, all);
    const statsAll = { portfolio: fallStats(fullPath, all, inAll), nifty50: fallStats(full50, all, inAll), nifty500: fallStats(full500, all, inAll) };

    // Chart window: at least RECOVERY_DAYS past the crash end; longer to show the portfolio's recovery (and the index's).
    const minEnd = plus(phase.end, RECOVERY_DAYS);
    const wanted = [statsAll.portfolio?.recovered, statsAll.nifty50?.recovered].filter(Boolean).sort().at(-1) ?? null;
    const chartEnd = wanted && wanted > minEnd ? plus(wanted, 28) : minEnd;
    const n = Math.max(2, all.filter((d) => d <= chartEnd).length);
    const cut = (p) => (p ? p.slice(0, n) : null);
    const dates = all.slice(0, n), inPhase = inAll.slice(0, n);

    const sources = [];
    if (p50FromFund) sources.push(`NIFTY 50 is read from ${NIFTY50_PROXY.name} NAV, as index prices are stored from Sep 2016.`);
    else if (!full50) sources.push("NIFTY 50 prices are not available this far back (index data starts Sep 2016).");
    if (!full500) sources.push("NIFTY 500 prices are not available this far back (index data starts Sep 2016; no NIFTY 500 fund existed then).");
    return { ...phase, dates, inPhase, path: cut(fullPath), n50Path: cut(full50), n500Path: cut(full500), n50FromFund: p50FromFund,
      portfolio: statsAll.portfolio?.fall ?? null, nifty50: statsAll.nifty50?.fall ?? null, nifty500: statsAll.nifty500?.fall ?? null,
      stats: statsAll, note, sources };
  });
}

/**
 * Lumpsum or monthly SIP into the slots (by weight) and, alike, into the benchmark index over `years`.
 * Returns month-end values, money invested, final values and XIRR for both.
 */
export function simulate(slots, bench, { mode = "lumpsum", amount = 100000, years = 5 } = {}) {
  const end = endDateOf(slots);
  const start = periodStart(end, { years });
  const months = years * 12;
  const flows = mode === "sip" ? Array.from({ length: months }, (_, k) => periodStart(end, { months: months - k })) : [start];
  const each = amount;
  const dates = [...Array.from({ length: months }, (_, k) => periodStart(end, { months: months - k })), end];

  const valueAt = (growthFn, date) => flows.filter((t) => t <= date).reduce((v, t) => { const g = growthFn(t, date); return g === null ? v : v + each * g; }, 0);
  const portGrowth = (t, d) => growthBetween(slots, t, d)?.growth ?? null;
  const benchGrowth = (t, d) => { if (!bench) return null; const a = navOn(bench, t, "previous"); const b = anchorNav(bench, d); return a && b ? b.nav / a.nav : null; };

  const investedAt = (date) => each * flows.filter((t) => t <= date).length;
  const portfolio = dates.map((d) => valueAt(portGrowth, d));
  const benchmark = bench ? dates.map((d) => valueAt(benchGrowth, d)) : null;
  const invested = dates.map(investedAt);
  const finalP = portfolio.at(-1), finalB = benchmark?.at(-1) ?? null;
  const cash = (finalValue) => [...flows.map((t) => ({ date: t, amount: -each })), { date: end, amount: finalValue }];
  return {
    mode, years, start, end, dates, invested, portfolio, benchmark,
    totalInvested: invested.at(-1), finalPortfolio: finalP, finalBenchmark: finalB,
    xirrPortfolio: finalP ? xirr(cash(finalP)) : null, xirrBenchmark: finalB ? xirr(cash(finalB)) : null,
  };
}

/** Month-to-month growth of the portfolio (weights held each month) and of the index, over the last 36 months. */
export function riskFigures(slots, bench) {
  if (!bench) return null;
  const dates = monthEnds(lastCompletedMonthEnd(endDateOf(slots)), RISK.windowMonths + 1);
  const port = [], index = [];
  for (let i = 1; i < dates.length; i++) {
    const g = growthBetween(slots, dates[i - 1], dates[i]);
    const a = navOn(bench, dates[i - 1], "previous"), b = navOn(bench, dates[i], "previous");
    if (!g || g.coverage < 0.95 || !a || !b) return null;
    port.push(g.growth - 1);
    index.push(b.nav / a.nav - 1);
  }
  const cagr = (monthly) => monthly.reduce((v, r) => v * (1 + r), 1) ** (12 / monthly.length) - 1;
  const p = riskMetrics({ monthly: port, cagr3y: cagr(port), benchmarkMonthly: index, benchmarkCagr3y: cagr(index) });
  const b = riskMetrics({ monthly: index, cagr3y: cagr(index) });
  return p ? { portfolio: p, benchmark: b ? { ...b, beta: 1 } : null } : null;
}
