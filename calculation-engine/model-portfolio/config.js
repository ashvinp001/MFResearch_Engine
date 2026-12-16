/**
 * Model Portfolio definitions for Prosperr Wealth.
 *
 * Five portfolio types × two equity options (A and B).
 * Each option selects a distinct set of equity categories; the top-ranked fund from each category's
 * scorecard is used automatically — no manual fund picks.
 *
 * Weights:
 *   - equityOptions[x].categories: each weight is a % OF the equity allocation (sums to 100)
 *   - defensive.split: each weight is a % OF the defensive allocation (sums to 100)
 *   - allocation: overall split (equity + defensive + hybrid + gold = 100)
 *
 * Market-cap look-through assumptions (% of equity exposure within that category's holdings):
 *   Based on SEBI category mandates and typical fund-of-fund industry data.
 */

export const MARKET_CAP_MIX = {
  "large-cap":          { large: 95, mid:  5, small:  0 },
  "mid-cap":            { large:  5, mid: 85, small: 10 },
  "small-cap":          { large:  0, mid: 15, small: 85 },
  "flexi-cap":          { large: 55, mid: 30, small: 15 },
  "large-mid-cap":      { large: 50, mid: 50, small:  0 },
  "value":              { large: 65, mid: 25, small: 10 },
  "contra":             { large: 60, mid: 25, small: 15 },
  "sectoral-thematic":  { large: 45, mid: 35, small: 20 },
  "sectoral-thematic-2":{ large: 45, mid: 35, small: 20 },
  "idx-nifty-500":      { large: 72, mid: 20, small:  8 },
  "focused":            { large: 65, mid: 25, small: 10 },
  "multi-cap":          { large: 33, mid: 34, small: 33 },
  "dividend-yield":     { large: 70, mid: 20, small: 10 },
};

/** Compute underlying market-cap exposure for an equity option. */
export function equityLookThrough(categories) {
  let large = 0, mid = 0, small = 0;
  for (const { slug, weight } of categories) {
    const mix = MARKET_CAP_MIX[slug] ?? { large: 60, mid: 30, small: 10 };
    large += (weight / 100) * mix.large;
    mid   += (weight / 100) * mix.mid;
    small += (weight / 100) * mix.small;
  }
  const total = large + mid + small || 100;
  return { large: Math.round((large / total) * 100), mid: Math.round((mid / total) * 100), small: Math.round((small / total) * 100) };
}

/**
 * Defensive allocation — same split across all portfolios, applied to each portfolio's
 * defensive % of the total portfolio.
 */
export const DEFENSIVE_SPLIT = { arbitrage: 60, shortDuration: 30, liquid: 10 };

/**
 * Fixed approximate annual return used in the backtest for categories without a scorecard NAV series.
 * These are conservative estimates; replace once a debt/gold scorecard is live.
 */
export const APPROX_ANNUAL_RETURN = {
  shortDuration: 0.075,   // 7.5% p.a.
  liquid:        0.060,   // 6.0% p.a.
  gold:          0.110,   // 11.0% p.a. (long-term INR gold average)
};

/** AMFI scheme code for Gold BeES (Nippon India ETF Gold BeES) — used in the backtest for gold exposure. */
export const GOLD_BEES_CODE = 140088;

/**
 * Commodity sleeve: Gold Fund of Funds (AMFI "FoF Domestic" whose name says Gold; mining and silver funds excluded).
 * No demat needed and SIP-friendly. Ranked by 3-year return among funds with a 3-year record.
 */
export const GOLD_FOF_SLUG = "gold-fof";
export const GOLD_FOF_FILTER = { amfi: "FoF Domestic", include: /\bgold\b/i, exclude: /mining|silver|overseas|world/i };
/** Commodity is always one of the top Gold Funds of Funds by 3-year return (owner, 2026-12-10). */
export const GOLD_TOP_N = 3;

/**
 * Preferred AMCs for specific category slugs — used to bias fund selection in model portfolios.
 * The AMC-diversity logic picks the highest-ranked fund whose AMC matches a preferred AMC first.
 * Key = category slug, value = ordered list of preferred AMC name prefixes (checked via startsWith).
 */
export const PREFERRED_AMCS = {
  "large-cap":          ["Nippon India", "ICICI Prudential"],
  "sectoral-thematic":  ["ICICI Prudential"],
  "balanced-advantage": ["DSP", "ICICI Prudential"],
  "multi-asset":        ["WhiteOak Capital", "DSP"],
  "arbitrage":          ["Kotak", "Invesco India"],
};

/** Second sectoral pick for Core + Satellite: the best-ranked fund from a different sector than the first pick. */
export const SECOND_SECTOR_SLUG = "sectoral-thematic-2";

/**
 * Pick only funds with a 5-year NAV record (when the category has any), so every 5-year figure shown is the chosen
 * funds' own and not borrowed from the others. Applies to every basket; the Custom builder still lists all funds.
 */
export const REQUIRE_FIVE_YEAR_RECORD = true;

export const MODEL_PORTFOLIOS = [
  {
    id: "conservative-moderate",
    name: "Conservative–Moderate",
    horizon: "2–3 years",
    accent: "blue",
    riskLabel: "Low to Moderate",
    description: "Capital preservation with modest equity participation. Suitable for near-term goals.",
    benchmark: { code: "AUB8", name: "CRISIL Hybrid 85+15 – Conservative" },
    allocation: { equity: 30, defensive: 55, hybrid: 10, gold: 5 },
    hybrid: { A: "multi-asset", B: "balanced-advantage" },
    equityOptions: {
      A: {
        shortName: "Stability Shield",
        label: "Quality-focused large cap tilt",
        categories: [
          { slug: "large-cap",           weight: 60 },
          { slug: "flexi-cap",           weight: 25 },
          { slug: "sectoral-thematic",   weight: 15 },
        ],
      },
      B: {
        shortName: "Diversified Guard",
        label: "Large-dominant blend with a thematic tilt",
        categories: [
          { slug: "large-cap",          weight: 70 },
          { slug: "large-mid-cap",      weight: 20 },
          { slug: "sectoral-thematic",  weight: 10 },
        ],
      },
    },
  },

  {
    id: "balanced",
    name: "Balanced",
    horizon: "3–5 years",
    accent: "teal",
    riskLabel: "Moderate",
    description: "Balanced equity and defensive exposure for medium-term wealth creation.",
    benchmark: { code: "AUB11", name: "CRISIL Hybrid 35+65 – Aggressive" },
    allocation: { equity: 50, defensive: 35, hybrid: 10, gold: 5 },
    hybrid: { A: "multi-asset", B: "balanced-advantage" },
    equityOptions: {
      A: {
        shortName: "Core Compounder",
        label: "Core large-cap with broad participation",
        categories: [
          { slug: "large-cap",      weight: 40 },
          { slug: "large-mid-cap",  weight: 25 },
          { slug: "flexi-cap",      weight: 25 },
          { slug: "mid-cap",        weight: 10 },
        ],
      },
      B: {
        shortName: "Dynamic Blend",
        label: "Multi-cap led with mid-cap and thematic tilt",
        categories: [
          { slug: "large-cap",          weight: 35 },
          { slug: "multi-cap",          weight: 30 },
          { slug: "mid-cap",            weight: 20 },
          { slug: "sectoral-thematic",  weight: 15 },
        ],
      },
    },
  },

  {
    id: "growth",
    name: "Growth",
    horizon: "5–7 years",
    accent: "violet",
    riskLabel: "Moderately High",
    description: "Broad equity participation with meaningful mid and small cap exposure for long-term growth.",
    benchmark: { code: "OB56", name: "NIFTY 500" },
    allocation: { equity: 65, defensive: 20, hybrid: 10, gold: 5 },
    hybrid: { A: "multi-asset", B: "balanced-advantage" },
    equityOptions: {
      A: {
        shortName: "All-Cap Growth",
        label: "Diversified across all market caps",
        categories: [
          { slug: "large-cap",          weight: 30 },
          { slug: "flexi-cap",          weight: 25 },
          { slug: "mid-cap",            weight: 25 },
          { slug: "small-cap",          weight: 15 },
          { slug: "sectoral-thematic",  weight:  5 },
        ],
      },
      B: {
        shortName: "Structured Ascent",
        label: "Structured large-to-small cap ladder with thematic tilt",
        categories: [
          { slug: "large-cap",          weight: 25 },
          { slug: "large-mid-cap",      weight: 25 },
          { slug: "mid-cap",            weight: 20 },
          { slug: "small-cap",          weight: 20 },
          { slug: "sectoral-thematic",  weight: 10 },
        ],
      },
    },
  },

  {
    id: "core-satellite",
    name: "Core + Satellite",
    horizon: "5–7 years",
    accent: "amber",
    riskLabel: "Moderately High",
    description: "Stable core of diversified funds combined with satellite allocations for alpha generation.",
    benchmark: { code: "OB56", name: "NIFTY 500" },
    allocation: { equity: 65, defensive: 20, hybrid: 10, gold: 5 },
    hybrid: { A: "multi-asset", B: "balanced-advantage" },
    coreWeight: 80,
    equityOptions: {
      A: {
        shortName: "Foundation + Alpha",
        label: "Core: quality tilt · Satellite: two leading sectors",
        categories: [
          { slug: "large-cap",          weight: 35, role: "core" },
          { slug: "flexi-cap",          weight: 25, role: "core" },
          { slug: "mid-cap",            weight: 15, role: "core" },
          { slug: "large-mid-cap",      weight:  5, role: "core" },
          { slug: "sectoral-thematic",  weight: 12, role: "satellite" },
          { slug: "sectoral-thematic-2", weight:  8, role: "satellite" },
        ],
      },
      B: {
        shortName: "Broad Core + Thematic",
        label: "Core: diversified blend · Satellite: two leading sectors",
        categories: [
          { slug: "large-cap",          weight: 30, role: "core" },
          { slug: "flexi-cap",          weight: 20, role: "core" },
          { slug: "mid-cap",            weight: 20, role: "core" },
          { slug: "small-cap",          weight: 10, role: "core" },
          { slug: "sectoral-thematic",  weight: 12, role: "satellite" },
          { slug: "sectoral-thematic-2", weight:  8, role: "satellite" },
        ],
      },
    },
  },

  {
    id: "aggressive-growth",
    name: "Aggressive Growth",
    horizon: "7+ years",
    accent: "red",
    riskLabel: "High",
    description: "Near-full equity, led by mid and small caps, for long-term wealth creation. Expect deeper falls in bad markets.",
    benchmark: { code: "OB56", name: "NIFTY 500" },
    // Tested 2026-12-08 (406 mixes × 6 allocations, forward-tested): debt and hybrid only dilute returns over 7+ years;
    // 5% gold is kept as the crash cushion. Rules: equity 95 / commodity 5; mid + small ≥ 65% of equity; no Large Cap or
    // Value; sectoral ≤ 15%. The hybrid slugs stay for the page's shape, at 0%.
    allocation: { equity: 95, defensive: 0, hybrid: 0, gold: 5 },
    hybrid: { A: "multi-asset", B: "multi-asset" },
    equityOptions: {
      A: {
        shortName: "Full-Market Surge",
        label: "Mid & small-cap engine with a flexi-cap anchor and one leading sector",
        categories: [
          { slug: "mid-cap",            weight: 35 },
          { slug: "small-cap",          weight: 35 },
          { slug: "flexi-cap",          weight: 15 },
          { slug: "sectoral-thematic",  weight: 15 },
        ],
      },
      B: {
        shortName: "High-Conviction Blend",
        label: "Large & mid base, mid/small core, focused conviction and one sector",
        categories: [
          { slug: "large-mid-cap",      weight: 15 },
          { slug: "mid-cap",            weight: 30 },
          { slug: "small-cap",          weight: 30 },
          { slug: "focused",            weight: 15 },
          { slug: "sectoral-thematic",  weight: 10 },
        ],
      },
    },
  },
];
