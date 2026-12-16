/**
 * Fund names for client wording, and the one plan a fund is judged on.
 *
 * shortFundName("Parag Parikh Flexi Cap Fund - Direct Plan - Growth", "Direct") → "Parag Parikh Flexi Cap (Direct)"
 * fundKey(scheme)       one key for every plan of a scheme (Regular and Direct hold the same portfolio)
 * directTwins(held, all) → { [isin]: Direct-plan scheme } for each held Regular plan whose Direct plan is listed
 */

/** A scheme's name without plan, option, demat, "formerly" or the word "Fund": the name advisors say aloud. */
export function shortFundName(name, plan = null) {
  let text = String(name ?? "")
    .replace(/\s*\((?:formerly|erstwhile)[^)]*\)/gi, "")
    .replace(/\s*\((?:non[\s-]*)?demat\)/gi, "")
    .replace(/\s*\(Advisor[:\s]*[^)]*\)/gi, "");
  const parts = text.split(/\s+-\s+/);
  const end = parts.findIndex((p) => /\b(fund|etf|fof|scheme)\b/i.test(p));
  text = parts.slice(0, end >= 0 ? end + 1 : 1).join(" - ")
    .replace(/\b(direct|regular|dir|reg)\b(\s+plan)?(\s+growth)?(\s+option)?\s*$/i, "")
    .replace(/\s+(growth|idcw|dividend)(\s+option)?\s*$/i, "")
    .replace(/([A-Za-z])-\s+/g, "$1 ")   // "Axis ELSS- Tax Saver" → "Axis ELSS Tax Saver"
    .replace(/\bfund of funds?\b/gi, "FoF")
    .replace(/\s+(mutual\s+)?fund\s*$/i, "")
    .replace(/\s+scheme\s*$/i, "")
    .replace(/\s{2,}/g, " ").trim();
  if (!text) text = String(name ?? "").trim();
  return plan && plan !== "ETF" ? `${text} (${plan})` : text;
}

/**
 * One key for every plan, option and folio of a scheme, from the name printed on the CAS ("DSP Equity Savings Fund - Dir -
 * Growth (Demat)" ≡ "… - Reg - Growth (Non-Demat)"). v2.5: every fund count in the reports uses it, like the recommendation.
 */
export function planNeutralKey(name) {
  return String(name ?? "").toLowerCase()
    .replace(/\(advisor[:\s]*[^)]*\)/gi, " ")
    .replace(/\((?:formerly|erstwhile)[^)]*\)/g, " ").replace(/\((?:non[\s-]*)?demat\)/g, " ")
    .replace(/\b(direct|regular|dir|reg|plan|growth|option|gr|non[\s-]*demat|demat)\b/g, " ")
    .replace(/[^a-z0-9&]+/g, " ").trim();
}

/** One key for all plans of a scheme: the AMC and the AMFI scheme name. */
export const fundKey = (scheme) => `${scheme.amc}|${String(scheme.schemeName ?? "").toLowerCase().replace(/\s+/g, " ").trim()}`;

/**
 * v2.5 (owner: one fund, one call in every report). A fund is judged once, on its Direct plan — the fund's own result
 * before distribution costs — and its Regular plan takes that call. → { [isin of a held Regular plan]: Direct scheme }.
 */
export function directTwins(heldByIsin, allSchemes) {
  const direct = new Map();
  for (const s of allSchemes ?? []) if (s.plan === "Direct" && s.active !== false) direct.set(fundKey(s), s);
  const out = {};
  for (const [isin, scheme] of Object.entries(heldByIsin ?? {})) {
    if (scheme?.plan !== "Regular") continue;
    const twin = direct.get(fundKey(scheme));
    if (twin) out[isin] = twin;
  }
  return out;
}
