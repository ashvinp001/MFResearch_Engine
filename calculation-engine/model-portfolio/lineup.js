/**
 * Changing a basket line's category (owner, 2026-12-11). In "Change funds" the admin may put another category in a
 * line's place — e.g. Focused instead of Value — keeping the line's weight; the fund is then chosen from that
 * category's Fund Scorecard ranking. The change is saved with the quarter's funds (entry.swaps) and applies on every
 * page, the client PDF and Arth. Shared by the server (validation) and the website (display), so both follow one rule.
 *
 * Which category can take a line's place:
 *   equity lines  → any of SWAP_CHOICES.equity (Contra is left out — owner's rule; ELSS too: its 3-year lock-in does not
 *                   suit a model portfolio). The "second sector" line may also stay a second sector pick.
 *   hybrid line   → any of SWAP_CHOICES.hybrid
 *   arbitrage, Gold Fund of Fund → fixed (not changeable)
 * A category appears at most once in an option.
 *
 * lineKind(basket, key, slot)                  → "equity" | "hybrid" | "fixed"
 * swapChoices(basket, key, slot, swaps)        → the categories that may take the slot's place (its own first)
 * cleanSwaps(basket, raw)                      → { A: { slot: slug }, B } checked, without no-op entries; throws LineupError
 * applySwaps(basket, swaps)                    → the basket with the swapped categories (same weights); unchanged when none
 * slotOf(basket, key, slug, swaps)             → the original slot a (possibly swapped-in) category sits in
 */

import { GOLD_FOF_SLUG } from "./config.js";

export class LineupError extends Error {}

export const SWAP_CHOICES = Object.freeze({
  equity: ["large-cap", "mid-cap", "large-mid-cap", "small-cap", "multi-cap", "flexi-cap", "focused", "value", "dividend-yield", "sectoral-thematic"],
  hybrid: ["aggressive-hybrid", "balanced-advantage", "multi-asset", "equity-savings", "conservative-hybrid"],
});

const FIXED = new Set(["arbitrage", GOLD_FOF_SLUG]);

export function lineKind(basket, key, slot) {
  if (FIXED.has(slot)) return "fixed";
  if (basket.hybrid[key] === slot) return "hybrid";
  return basket.equityOptions[key].categories.some((c) => c.slug === slot) ? "equity" : "fixed";
}

/** The option's categories after the swaps, slot by slot. */
function currentSlugs(basket, key, swaps) {
  const s = swaps?.[key] ?? {};
  return [...basket.equityOptions[key].categories.map((c) => s[c.slug] ?? c.slug), s[basket.hybrid[key]] ?? basket.hybrid[key]];
}

export function swapChoices(basket, key, slot, swaps = {}) {
  const kind = lineKind(basket, key, slot);
  if (kind === "fixed") return [slot];
  const mine = swaps?.[key]?.[slot] ?? slot;
  const taken = new Set(currentSlugs(basket, key, swaps).filter((x) => x !== mine));
  const pool = kind === "hybrid" ? SWAP_CHOICES.hybrid : SWAP_CHOICES.equity;
  // The line's own category first (e.g. the second sector pick), then every other one not already in the option.
  return [slot, ...pool.filter((x) => x !== slot && !taken.has(x))];
}

export function cleanSwaps(basket, raw) {
  const out = { A: {}, B: {} };
  if (raw === undefined || raw === null) return out;
  if (typeof raw !== "object") throw new LineupError("Category changes must be { A: { line: category }, B }");
  for (const key of ["A", "B"]) {
    const given = raw[key] ?? {};
    if (typeof given !== "object") throw new LineupError(`Option ${key}: category changes are not readable`);
    for (const [slot, slug] of Object.entries(given)) {
      if (typeof slug !== "string") throw new LineupError(`Option ${key}: not a category`);
      if (lineKind(basket, key, slot) === "fixed") throw new LineupError(`Option ${key}: the ${slot} line cannot change category`);
      if (slug === slot) continue;
      const pool = lineKind(basket, key, slot) === "hybrid" ? SWAP_CHOICES.hybrid : SWAP_CHOICES.equity;
      if (!pool.includes(slug)) throw new LineupError(`Option ${key}: ${slug} cannot take that line's place`);
      out[key][slot] = slug;
    }
    const slugs = currentSlugs(basket, key, out);
    if (new Set(slugs).size !== slugs.length) throw new LineupError(`Option ${key}: a category appears twice`);
  }
  return out;
}

export function applySwaps(basket, swaps) {
  const has = (k) => swaps?.[k] && Object.keys(swaps[k]).length;
  if (!has("A") && !has("B")) return basket;
  const equityOptions = {};
  const hybrid = { ...basket.hybrid };
  for (const key of ["A", "B"]) {
    const s = swaps?.[key] ?? {};
    const opt = basket.equityOptions[key];
    equityOptions[key] = { ...opt, categories: opt.categories.map((c) => (s[c.slug] ? { ...c, slug: s[c.slug], slot: c.slug } : c)) };
    if (s[basket.hybrid[key]]) hybrid[key] = s[basket.hybrid[key]];
  }
  return { ...basket, equityOptions: { ...basket.equityOptions, ...equityOptions }, hybrid, swaps, base: basket };
}

export function slotOf(basket, key, slug, swaps) {
  const s = swaps?.[key] ?? {};
  const hit = Object.entries(s).find(([, v]) => v === slug);
  return hit ? hit[0] : slug;
}

// ─── The basket's mix (owner, 2026-12-15) ───────────────────────────────────────────────────
// Besides the funds and categories, the admin may change a basket's mix for the quarter: the asset split
// (equity / debt / hybrid / gold, % of the portfolio) and each equity line's share of the equity (per option). Saved
// as entry.mix = { allocation: { equity, defensive, hybrid, gold }, A: { slot: weight }, B: { slot: weight } } — keyed
// by the line's original slot, so a category change keeps its share. Every value is a multiple of MIX_STEP.
//
// mixOf(basket)                 → the basket's mix as defined (the editor's starting point and "Reset")
// cleanMix(basket, raw)         → the checked mix, or null when absent or the same as defined; throws LineupError
// applyMix(basket, mix)         → the basket with that mix (unchanged when none)
// applyLineup(basket, entry)    → the basket as saved for the quarter: category changes, then the mix

export const MIX_STEP = 2.5;
const ALLOCATION_KEYS = ["equity", "defensive", "hybrid", "gold"];
const onStep = (x) => Number.isFinite(x) && x >= 0 && x <= 100 && Math.abs(x / MIX_STEP - Math.round(x / MIX_STEP)) < 1e-9;

export function mixOf(basket) {
  const option = (key) => Object.fromEntries(basket.equityOptions[key].categories.map((c) => [c.slot ?? c.slug, c.weight]));
  return { allocation: { ...basket.allocation }, A: option("A"), B: option("B") };
}

export function cleanMix(basket, raw) {
  if (raw === undefined || raw === null) return null;
  if (typeof raw !== "object") throw new LineupError("The mix is not readable");
  const a = raw.allocation ?? {};
  const allocation = {};
  for (const k of ALLOCATION_KEYS) {
    const v = Number(a[k]);
    if (!onStep(v)) throw new LineupError(`Asset split: ${k} must be 0–100 in steps of ${MIX_STEP}%`);
    allocation[k] = v;
  }
  if (Math.abs(ALLOCATION_KEYS.reduce((s, k) => s + allocation[k], 0) - 100) > 1e-9) throw new LineupError("The asset split must add up to 100%");
  if (!(allocation.equity > 0)) throw new LineupError("A basket needs some equity");
  const out = { allocation };
  for (const key of ["A", "B"]) {
    const slots = basket.equityOptions[key].categories.map((c) => c.slug);
    const given = raw[key] ?? {};
    if (typeof given !== "object" || Object.keys(given).some((s) => !slots.includes(s))) throw new LineupError(`Option ${key}: a line that is not in this basket`);
    out[key] = {};
    for (const slot of slots) {
      const v = Number(given[slot]);
      if (!onStep(v)) throw new LineupError(`Option ${key}: each equity share must be 0–100 in steps of ${MIX_STEP}%`);
      out[key][slot] = v;
    }
    const total = Object.values(out[key]).reduce((s, v) => s + v, 0);
    if (Math.abs(total - 100) > 1e-9) throw new LineupError(`Option ${key}: the equity shares must add up to 100%`);
  }
  return JSON.stringify(out) === JSON.stringify(mixOf(basket)) ? null : out;
}

export function applyMix(basket, mix) {
  if (!mix) return basket;
  const equityOptions = {};
  for (const key of ["A", "B"]) {
    const opt = basket.equityOptions[key];
    const w = mix[key] ?? {};
    // A line set to 0% stays in the option with no weight (it can be raised again; it holds no money meanwhile).
    equityOptions[key] = { ...opt, categories: opt.categories.map((c) => ({ ...c, weight: w[c.slot ?? c.slug] ?? c.weight })) };
  }
  return { ...basket, allocation: { ...basket.allocation, ...mix.allocation }, equityOptions: { ...basket.equityOptions, ...equityOptions }, mix };
}

export const applyLineup = (basket, entry) => applyMix(applySwaps(basket, entry?.swaps), entry?.mix ?? null);
