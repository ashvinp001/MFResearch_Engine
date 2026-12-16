/**
 * Portfolio Builder — look-through of one option into the companies it actually owns, from each fund's latest disclosed
 * holdings (PulseDB, the Portfolio Analysis source), weighted by the fund's share of the option.
 *
 * optionLines(basket, key, funds, alloc) → [{ slug, cls, weight, fund, categoryLine }]   every line of the option
 * lookThrough(lines, fundHoldings) → {
 *   ...buildAllocation (composition, marketCap, sectors, funds: { [isin]: { marketCap, assetMix } }, coverage),
 *   companies: [{ name, sector, cap, pct }]   % of the option's equity, largest first (every company)
 *   companyCount, top10                       number of companies; share of equity in the ten largest
 *   contributions: [{ line, equityPct, cap }] each fund's slice of the option's equity and its own large/mid/small split
 *   asOn                                      latest disclosure month used
 * }
 * Arbitrage, short duration and liquid lines count as debt: an arbitrage fund's stock positions are fully hedged, so they
 * carry no market, size or sector exposure (the Builder page places it in Debt too).
 */

import { buildAllocation, normalisedHoldings } from "../../../calculation-engine/portfolio-analyzer/allocation.js";
import { lineWeights } from "../../../calculation-engine/model-portfolio/weights.js";

export function optionLines(p, key, funds, alloc) {
  const f = funds ?? {};
  // Rounded to 2.5% steps (owner); short-duration and liquid are category lines (no fund picked).
  return lineWeights(p, key, alloc).map((l) => (l.slug === "short-duration" || l.slug === "liquid"
    ? { ...l, fund: null, categoryLine: true }
    : { ...l, fund: f[l.slug] ?? null }));
}

const asDebt = (r) => r.categoryLine || r.slug === "arbitrage";
const EQUITY = new Set(["equity", "foreignEquity"]);

export function lookThrough(lines, fundHoldings) {
  const holdings = [], data = {};
  lines.forEach((r, i) => {
    const id = r.fund?.isin ?? `MPB-LINE-${i}`;
    if (asDebt(r)) data[id] = { asOn: null, holdings: [{ name: r.slug, assetType: "debt", weight: 100 }] };
    else if (r.fund?.isin && fundHoldings?.[r.fund.isin]) data[id] = fundHoldings[r.fund.isin];
    holdings.push({ status: "active", isin: id, raw: { marketValue: (r.weight * 1000).toFixed(2) } });
  });
  const allocation = buildAllocation({ portfolio: { holdings }, fundHoldings: data });

  // Company by company: each fund's equity rows × the fund's share of the option.
  const byCompany = new Map();
  const contributions = [];
  let equityTotal = 0;
  for (const r of lines) {
    if (asDebt(r) || !r.fund?.isin) continue;
    const rows = normalisedHoldings(fundHoldings?.[r.fund.isin]);
    if (!rows) continue;
    let fundEquity = 0;
    for (const h of rows) {
      if (!EQUITY.has(h.assetType)) continue;
      const part = (r.weight * h.weight) / 100;
      fundEquity += part;
      const key = h.isin || h.name;
      const c = byCompany.get(key) ?? { name: h.name, sector: h.sector ?? null, cap: h.assetType === "foreignEquity" ? "foreign" : h.marketCap ?? null, value: 0 };
      c.value += part;
      byCompany.set(key, c);
    }
    if (fundEquity > 0) contributions.push({ line: r, equity: fundEquity, cap: allocation.funds[r.fund.isin]?.marketCap ?? null });
    equityTotal += fundEquity;
  }
  const companies = equityTotal > 0
    ? [...byCompany.values()].map((c) => ({ name: c.name, sector: c.sector, cap: c.cap, pct: (c.value / equityTotal) * 100 })).sort((a, b) => b.pct - a.pct)
    : [];
  return {
    ...allocation,
    companies,
    companyCount: companies.length,
    top10: companies.slice(0, 10).reduce((a, c) => a + c.pct, 0),
    contributions: contributions.map((c) => ({ line: c.line, equityPct: (c.equity / equityTotal) * 100, cap: c.cap })).sort((a, b) => b.equityPct - a.equityPct),
    asOn: allocation.coverage?.asOn ?? null,
  };
}
