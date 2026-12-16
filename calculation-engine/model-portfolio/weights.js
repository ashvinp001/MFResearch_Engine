/**
 * Model portfolio line weights, rounded (owner, 2026-12-11): every fund's share of the portfolio is a multiple of
 * WEIGHT_STEP (2.5%: 5, 7.5, 12.5, 17.5, 20…), never 4.5% or 16.25%.
 *
 * Each asset class (equity, hybrid, debt, commodity) keeps its exact share, and the whole portfolio adds to 100%:
 * the lines inside a class are rounded by the largest-remainder method so they still add to the class's share, and a
 * line the logic gives a share never rounds away to 0 (it keeps one step, taken from the class's largest line).
 *
 * lineWeights(portfolio, optionKey, allocation) → [{ cls, slug, weight }] in display order:
 *   equity categories, the hybrid fund, the debt sleeve (arbitrage, short-duration, liquid), the gold fund of fund.
 * roundWeights(shares, total) → the same shares rounded to WEIGHT_STEP, adding to `total`.
 */

import { DEFENSIVE_SPLIT, GOLD_FOF_SLUG } from "./config.js";

export const WEIGHT_STEP = 2.5;

const EPS = 1e-9;

export function roundWeights(shares, total) {
  const n = shares.length;
  if (!n) return [];
  const units = Math.round(total / WEIGHT_STEP);        // the class's share in steps (asset-class shares are whole steps)
  const sum = shares.reduce((a, x) => a + x, 0) || 1;
  const exact = shares.map((x) => (x / sum) * units);
  const out = exact.map((x) => Math.floor(x + EPS));
  // Largest remainders take the steps left over; ties go to the larger line, then to the earlier one.
  const order = exact.map((x, i) => i).sort((a, b) => (exact[b] - out[b]) - (exact[a] - out[a]) || exact[b] - exact[a] || a - b);
  for (let k = 0, left = units - out.reduce((a, x) => a + x, 0); left > 0; k++, left--) out[order[k % n]] += 1;
  // A line with a share keeps at least one step (when the class has room for one per line).
  if (units >= shares.filter((x) => x > 0).length) {
    for (let i = 0; i < n; i++) {
      if (shares[i] > 0 && out[i] === 0) {
        const donor = out.reduce((best, x, j) => (x > out[best] ? j : best), 0);
        out[donor] -= 1;
        out[i] = 1;
      }
    }
  }
  return out.map((u) => u * WEIGHT_STEP);
}

export function lineWeights(portfolio, optionKey, allocation = portfolio.allocation) {
  const a = allocation;
  const lines = [];
  const add = (cls, slugs, shares, total) => {
    if (!(total > 0)) return;
    roundWeights(shares, total).forEach((weight, i) => lines.push({ cls, slug: slugs[i], weight }));
  };
  const cats = portfolio.equityOptions[optionKey].categories;
  add("equity", cats.map((c) => c.slug), cats.map((c) => c.weight), a.equity);
  add("hybrid", [portfolio.hybrid[optionKey]], [1], a.hybrid);
  // a.debtSplit: the debt lines the advisor kept (a line switched off is 0); the logic's split otherwise.
  const split = a.debtSplit ?? DEFENSIVE_SPLIT;
  add("debt", ["arbitrage", "short-duration", "liquid"], [split.arbitrage, split.shortDuration, split.liquid], a.defensive);
  add("commodity", [GOLD_FOF_SLUG], [1], a.gold);
  return lines.filter((l) => l.weight > 0);
}

/** { slug: weight } of one option, for lookups. */
export const weightMap = (portfolio, optionKey, allocation) =>
  Object.fromEntries(lineWeights(portfolio, optionKey, allocation).map((l) => [l.slug, l.weight]));
