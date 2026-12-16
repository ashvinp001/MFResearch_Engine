/**
 * Portfolio X-ray for the Portfolio Builder (owner, 2026-12-16: "industry level, overlap and other things").
 *
 * overlapMatrix(lines, fundHoldings) → { funds, cell(i, j), pairs, max, avg, asOn } | null
 *   lines: [{ id, label, category, weight, isin }] — the stock-holding funds of one portfolio (the caller leaves out
 *   arbitrage, debt and gold). Overlap = Σ min(weight in A, weight in B) over the stocks both hold, each fund's equity
 *   scaled to 100% — the same measure as the Portfolio Analysis report (fund-overlap.js), so the bands match:
 *   below 25% low, 25–50% moderate, 50% or more high.
 *   cell(i, j) → { overlap (0–1), count (stocks in common), shared: [{ name, weight }] (largest first, up to 8) }
 *   pairs: every pair, highest first; avg: weighted by the two funds' shares of the portfolio.
 *
 * healthChecks(input) → [{ key, label, status: "pass" | "watch" | "flag", value, detail }]
 *   The checks a research desk runs on a model portfolio before it goes to clients: number of funds, fund-house spread,
 *   overlap, stock and sector concentration, track record, fund size, small/mid tilt. Each needs only what is passed;
 *   a check without data is left out.
 */

import { fundOverlap, sharedStocks } from "../portfolio-analyzer/fund-overlap.js";

export const OVERLAP_LOW = 0.25;
export const OVERLAP_HIGH = 0.5;
export const overlapBand = (v) => (v >= OVERLAP_HIGH ? "high" : v >= OVERLAP_LOW ? "moderate" : "low");

export function overlapMatrix(lines, fundHoldings) {
  const funds = lines.filter((l) => l.isin && fundHoldings?.[l.isin] && fundOverlap(fundHoldings[l.isin], fundHoldings[l.isin]) > 0);
  if (funds.length < 2) return null;
  const n = funds.length;
  const grid = Array.from({ length: n }, () => Array(n).fill(null));
  const pairs = [];
  let wSum = 0, wTot = 0;
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const a = fundHoldings[funds[i].isin], b = fundHoldings[funds[j].isin];
      const overlap = (fundOverlap(a, b) ?? 0) / 100;
      const shared = sharedStocks(a, b, 500);
      const cell = { overlap, count: shared.length, shared: shared.slice(0, 8) };
      grid[i][j] = grid[j][i] = cell;
      pairs.push({ i, j, a: funds[i], b: funds[j], ...cell });
      const w = (funds[i].weight ?? 1) * (funds[j].weight ?? 1);
      wSum += overlap * w; wTot += w;
    }
  }
  pairs.sort((x, y) => y.overlap - x.overlap);
  const asOn = funds.map((f) => fundHoldings[f.isin]?.asOn).filter(Boolean).sort().at(-1) ?? null;
  return { funds, cell: (i, j) => (i === j ? null : grid[i][j]), pairs, max: pairs[0], avg: wTot ? wSum / wTot : 0, asOn };
}

/**
 * input: {
 *   lines: [{ label, weight, amc, cls, r5y, aum }]   every line of the portfolio (aum in ₹ crore, may be null)
 *   overlap: overlapMatrix result | null
 *   lookThrough: { top10, sectors: [{ sector, pct }], marketCap: { large, mid, small } } | null
 * }
 */
export function healthChecks({ lines = [], overlap = null, lookThrough = null } = {}) {
  const out = [];
  const real = lines.filter((l) => l.weight > 0 && !l.estimate);
  const n = real.length;
  if (n) {
    out.push({ key: "count", label: "Number of funds", value: String(n),
      status: n >= 3 && n <= 10 ? "pass" : "watch",
      detail: n < 3 ? "Few funds: one manager's style drives most of the result." : n > 10 ? "Many funds: they start to repeat each other and are harder to review." : "Enough to diversify, few enough to monitor." });

    const byAmc = new Map();
    for (const l of real) if (l.amc) byAmc.set(l.amc, (byAmc.get(l.amc) ?? 0) + l.weight);
    const [topAmc, topW] = [...byAmc].sort((a, b) => b[1] - a[1])[0] ?? [];
    if (topAmc) out.push({ key: "amc", label: "Largest fund house", value: `${fmt(topW)}%`,
      status: topW <= 35 ? "pass" : topW <= 50 ? "watch" : "flag",
      detail: `${topAmc}${byAmc.size > 1 ? ` · ${byAmc.size} fund houses in all` : ""}. Above 35% with one house adds fund-house risk.` });

    const young = real.filter((l) => l.cls !== "debt" && l.r5y === null);
    out.push({ key: "record", label: "5-year track record", value: young.length ? `${n - young.length} of ${n}` : "All funds",
      status: young.length === 0 ? "pass" : young.reduce((a, l) => a + l.weight, 0) <= 20 ? "watch" : "flag",
      detail: young.length ? `Younger than 5 years: ${young.map((l) => l.label).join(", ")}.` : "Every fund has run through at least one full market cycle." });

    const sized = real.filter((l) => Number.isFinite(l.aum));
    const small = sized.filter((l) => l.aum < 500);
    if (sized.length) out.push({ key: "aum", label: "Fund size (AUM)", value: small.length ? `${small.length} below ₹500 Cr` : "All ≥ ₹500 Cr",
      status: small.length ? "watch" : "pass",
      detail: small.length ? `Small funds can be merged or closed: ${small.map((l) => l.label).join(", ")}.` : "No fund is too small to be at risk of a merger." });
  }

  if (overlap) {
    const m = overlap.max;
    out.push({ key: "overlap", label: "Highest fund overlap", value: `${fmt(m.overlap * 100)}%`,
      status: m.overlap < OVERLAP_LOW ? "pass" : m.overlap < OVERLAP_HIGH ? "watch" : "flag",
      detail: `${m.a.label} and ${m.b.label} share ${m.count} stocks. Below 25% each fund adds something different; 50% or more is largely the same exposure.` });
  }

  if (lookThrough) {
    if (Number.isFinite(lookThrough.top10)) out.push({ key: "top10", label: "Top 10 stocks", value: `${fmt(lookThrough.top10)}% of equity`,
      status: lookThrough.top10 <= 40 ? "pass" : lookThrough.top10 <= 55 ? "watch" : "flag",
      detail: "How much of the equity sits in the ten largest companies; above 40% the portfolio leans on a few names." });
    const s = lookThrough.sectors?.[0];
    if (s) out.push({ key: "sector", label: "Largest sector", value: `${fmt(s.pct)}%`,
      status: s.pct <= 35 ? "pass" : s.pct <= 45 ? "watch" : "flag",
      detail: `Largest: ${s.sector}. Above 35% in one sector the portfolio leans on it (banks are usually the biggest part of Indian indices).` });
    const mc = lookThrough.marketCap;
    if (mc && Number.isFinite(mc.mid) && Number.isFinite(mc.small)) {
      const ms = mc.mid + mc.small;
      out.push({ key: "tilt", label: "Mid + small cap", value: `${fmt(ms)}% of equity`,
        status: ms <= 50 ? "pass" : ms <= 70 ? "watch" : "flag",
        detail: ms > 50 ? "A strong mid/small tilt: higher long-run growth, deeper falls in a crash — suits long horizons and high risk tolerance." : "Anchored in large companies, with a measured mid/small share." });
    }
  }
  return out;
}

const fmt = (v) => (Math.abs(v - Math.round(v)) < 0.05 ? String(Math.round(v)) : v.toFixed(1));
