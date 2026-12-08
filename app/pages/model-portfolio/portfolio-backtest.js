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
 */

import { anchorNav, daysBetween, navOn, periodStart, xirr } from "../../../calculation-engine/analytics/returns.js";
import { loadBenchmarkHistories, loadNavHistories } from "../../shared/market-data.js";
import { APPROX_ANNUAL_RETURN, DEFENSIVE_SPLIT, GOLD_FOF_SLUG } from "../../../calculation-engine/model-portfolio/config.js";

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
const RECOVERY_DAYS = 120;   // the phase chart runs this far past the trough to show the recovery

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

export function effectiveAllocation(allocation, { debt = true, commodity = true } = {}) {
  const a = { ...allocation };
  if (!debt) { a.equity += a.defensive; a.defensive = 0; }
  if (!commodity) { a.equity += a.gold; a.gold = 0; }
  return a;
}

export function portfolioSlots(portfolio, optionKey, funds, allocation = portfolio.allocation) {
  const f = funds ?? {};
  const slots = portfolio.equityOptions[optionKey].categories.map(({ slug, weight }) =>
    ({ label: slug, kind: "equity", weight: (weight / 100) * allocation.equity, series: f[slug]?.series ?? null }));
  const hybrid = portfolio.hybrid[optionKey];
  slots.push({ label: hybrid, kind: "hybrid", weight: allocation.hybrid, series: f[hybrid]?.series ?? null });
  const def = allocation.defensive;
  slots.push({ label: "arbitrage", kind: "debt", weight: (DEFENSIVE_SPLIT.arbitrage / 100) * def, series: f.arbitrage?.series ?? null, approxAnnual: APPROX_ANNUAL_RETURN.liquid });
  slots.push({ label: "shortDuration", kind: "debt", weight: (DEFENSIVE_SPLIT.shortDuration / 100) * def, series: null, approxAnnual: APPROX_ANNUAL_RETURN.shortDuration });
  slots.push({ label: "liquid", kind: "debt", weight: (DEFENSIVE_SPLIT.liquid / 100) * def, series: null, approxAnnual: APPROX_ANNUAL_RETURN.liquid });
  slots.push({ label: GOLD_FOF_SLUG, kind: "commodity", weight: allocation.gold, series: f[GOLD_FOF_SLUG]?.series ?? null, approxAnnual: APPROX_ANNUAL_RETURN.gold });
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

const trough = (path) => (path?.some((v) => v !== null) ? Math.min(...path.filter((v) => v !== null)) / 100 - 1 : null);

/**
 * Each bear phase: the portfolio's value path (weekly, 100 at the phase start) and its deepest fall, next to NIFTY 50
 * and NIFTY 500. The portfolio is measured only when funds holding most of the equity had a NAV at the phase start.
 */
export function bearPhases(slots, n50, n500, n50Proxy = null) {
  const equityWeight = slots.filter((s) => s.kind === "equity").reduce((a, s) => a + s.weight, 0);
  return BEAR_PHASES.map((phase) => {
    const chartEnd = new Date(Date.parse(`${phase.end}T00:00:00Z`) + RECOVERY_DAYS * 864e5).toISOString().slice(0, 10);
    const dates = weeklyDates(phase.start, chartEnd);
    const inPhase = dates.map((d) => d <= phase.end);
    const coveredEquity = slots.filter((s) => s.kind === "equity" && s.series && navOn(s.series, phase.start, "previous"))
      .reduce((a, s) => a + s.weight, 0);
    let path = null, note = null;
    if (phase.start < DIRECT_PLANS_FROM) note = "Direct plans began in January 2013 — the portfolio cannot be measured this far back.";
    else if (!equityWeight || coveredEquity / equityWeight < 0.6) note = "Most of today's selected funds were not yet launched in this phase.";
    else path = dates.map((d) => { const g = growthBetween(slots, phase.start, d); return g ? 100 * g.growth : null; });
    let p50 = indexPath(n50, phase.start, dates);
    const p50FromFund = !p50 && Boolean(p50 = indexPath(n50Proxy, phase.start, dates));
    const p500 = indexPath(n500, phase.start, dates);
    const sources = [];
    if (p50FromFund) sources.push(`NIFTY 50 is read from ${NIFTY50_PROXY.name} NAV, as index prices are stored from Sep 2016.`);
    else if (!p50) sources.push("NIFTY 50 prices are not available this far back (index data starts Sep 2016).");
    if (!p500) sources.push("NIFTY 500 prices are not available this far back (index data starts Sep 2016; no NIFTY 500 fund existed then).");
    const fall = (p) => trough(p?.map((v, i) => (inPhase[i] ? v : null)));
    return { ...phase, dates, inPhase, path, n50Path: p50, n500Path: p500, n50FromFund: p50FromFund,
      portfolio: fall(path), nifty50: fall(p50), nifty500: fall(p500), note, sources };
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
