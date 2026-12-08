/**
 * Several CAS statements of one client → one NormalizedPortfolio (owner, 2026-12-01: "a client with 2 different CAS gets
 * different recommendations"). Every rule of the Recommendation Logic works on a fund's share of the WHOLE portfolio
 * (5% clean-up, 20% one fund, category and theme limits, fund count), so the statements are combined first and the logic
 * runs once.
 *
 * mergePortfolios([portfolio, …]) → { portfolio, notes: [string], investors: [{ name, pans }], differentInvestors }
 *   - the same holding (same ISIN and folio) printed in two statements — e.g. a CAMS + KFintech CAS and an NSDL / CDSL CAS
 *     that both list the folio — is counted once, from the statement with the later date (a note says so)
 *   - each statement's own checks are kept; checks of the same name are joined (passed only when every statement passed),
 *     and a statement's problem is labelled "Statement N"
 *   - printed totals are added up only when every statement printed them (else null: no false "matches the statement")
 *   - differentInvestors: true when the statements share no PAN (the advisor confirms, e.g. a family review)
 * One statement is returned unchanged. Pure: nothing is fetched or guessed.
 */

import { toPaise } from "./parse-values.js";

const rupees = (paise) => (paise === null ? null : (paise / 100).toFixed(2));
const sumRaw = (values) => (values.some((v) => toPaise(v) === null) ? null : values.reduce((t, v) => t + toPaise(v), 0));
const later = (a, b) => (a && b ? (a > b ? a : b) : a ?? b);
const earlier = (a, b) => (a && b ? (a < b ? a : b) : a ?? b);
/** Statements further apart than this (days) get a warning: an older one may still list a fund sold since. */
export const STALE_GAP_DAYS = 31;
const daysApart = (a, b) => Math.round(Math.abs(Date.parse(b) - Date.parse(a)) / 86400000);

/**
 * The folio as a matchable number: spaces removed and the "/ check digits" part dropped, because the formats print one
 * folio differently (CAMS "8812345 / 12", NSDL "8812345/12", sometimes "8812345").
 */
export function folioBase(folio) {
  const text = String(folio ?? "").replace(/\s+/g, "").toUpperCase();
  return text.split("/")[0] || null;
}

/** Fund (ISIN, else the printed scheme name) + folio. null when the fund cannot be told: such a row is never matched. */
function mergeKey(holding) {
  const fund = holding.isin ?? (holding.schemeName ? holding.schemeName.replace(/\s+/g, " ").trim().toUpperCase() : null);
  return fund ? `${fund}|${folioBase(holding.folio) ?? ""}` : null;
}

const sameUnits = (a, b) => (a.units === null || a.units === undefined || b.units === null || b.units === undefined
  ? a.raw?.units === b.raw?.units
  : Math.abs(Number(a.units) - Number(b.units)) < 0.0005);

const pansOf = (p) => [...new Set([p.investor?.pan, ...(p.investor?.pans ?? []), ...p.holdings.map((h) => h.pan)].filter(Boolean).map((x) => String(x).toUpperCase()))];

export function mergePortfolios(list) {
  const statements = (list ?? []).filter(Boolean);
  if (statements.length === 0) throw new Error("mergePortfolios: no statement");
  const investors = statements.map((p) => ({ name: p.investor?.name ?? null, pans: pansOf(p) }));
  if (statements.length === 1) return { portfolio: statements[0], notes: [], investors, differentInvestors: false };

  const label = (i) => `Statement ${i + 1}`;
  const notes = [];

  // Holdings: one per fund + folio, from the latest statement that prints it. Only holdings of DIFFERENT statements are
  // matched: two rows of one statement are always kept, exactly as that statement printed them.
  const warnings = [];
  const byKey = new Map();
  let unique = 0;
  statements.forEach((p, i) => {
    const asOf = p.source?.statementAsOf ?? null;
    for (const holding of p.holdings) {
      const key = mergeKey(holding);
      const seen = key ? byKey.get(key) : null;
      if (!key || !seen || seen.i === i) { byKey.set(key && !seen ? key : `#${unique++}`, { holding, i, asOf }); continue; }
      const name = holding.schemeName ?? holding.isin;
      // No folio printed (units held in a demat account): the same fund in two statements is the same holding only when
      // the units match — otherwise it may be a second demat account, so both are kept and the advisor is asked to check.
      if (!folioBase(holding.folio) && !sameUnits(seen.holding, holding)) {
        warnings.push(`${name} (held in demat) is in both ${label(seen.i)} and ${label(i)} with different units; both are counted. If it is the same holding, remove the older statement.`);
        byKey.set(`#${unique++}`, { holding, i, asOf });
        continue;
      }
      const takeNew = asOf && (!seen.asOf || asOf > seen.asOf);
      notes.push(`${name}${holding.folio ? ` (folio ${holding.folio})` : ""} is in both ${label(seen.i)} and ${label(i)}; it is counted once, from ${takeNew ? label(i) : label(seen.i)}${takeNew || seen.asOf !== asOf ? " (the later statement)" : ""}.`);
      if (takeNew) byKey.set(key, { holding, i, asOf });
    }
  });
  const holdings = [...byKey.values()].map((x) => x.holding);

  // Statements far apart in date: a fund sold after the older one may still be counted from it.
  const dates = statements.map((p) => p.source?.statementAsOf ?? null).filter(Boolean).sort();
  if (dates.length > 1 && daysApart(dates[0], dates[dates.length - 1]) > STALE_GAP_DAYS) {
    warnings.push(`The statements are ${daysApart(dates[0], dates[dates.length - 1])} days apart (${dates[0]} and ${dates[dates.length - 1]}). A fund sold after the older statement may still be counted from it — use statements of about the same date.`);
  }

  // Investor: the first statement's details; every PAN and every distinct name.
  const names = [...new Set(investors.map((x) => x.name).filter(Boolean))];
  const allPans = [...new Set(investors.flatMap((x) => x.pans))];
  const withPans = investors.filter((x) => x.pans.length);
  const differentInvestors = withPans.length > 1 && withPans.some((x) => !x.pans.some((pan) => withPans[0].pans.includes(pan)));
  const first = statements[0];
  const investor = { ...first.investor, name: names.length > 1 ? names.join(" & ") : first.investor?.name ?? null, pans: allPans, pan: first.investor?.pan ?? allPans[0] ?? null };

  // Printed totals: added up only when every statement printed them.
  const totals = statements.map((p) => p.printedTotals ?? {});
  const cost = sumRaw(totals.map((t) => t.raw?.totalCostValue ?? null));
  const market = sumRaw(totals.map((t) => t.raw?.totalMarketValue ?? null));
  const byAmc = new Map();
  for (const t of totals) for (const row of t.byAmc ?? []) {
    const entry = byAmc.get(row.amc) ?? { amc: row.amc, costValue: 0, marketValue: 0, raw: { costValue: "0", marketValue: "0" } };
    const c = toPaise(row.raw?.costValue), m = toPaise(row.raw?.marketValue);
    entry.costPaise = entry.costPaise === null || c === null ? null : (entry.costPaise ?? 0) + c;
    entry.marketPaise = entry.marketPaise === null || m === null ? null : (entry.marketPaise ?? 0) + m;
    byAmc.set(row.amc, entry);
  }
  const amcRows = [...byAmc.values()].map((e) => ({ amc: e.amc, costValue: e.costPaise === null ? null : e.costPaise / 100, marketValue: e.marketPaise === null ? null : e.marketPaise / 100,
    raw: { costValue: rupees(e.costPaise), marketValue: rupees(e.marketPaise) } }));
  // A holding counted once though two statements printed it makes the added-up totals larger than the funds: compare
  // against the funds only when no holding was dropped.
  const dropped = statements.reduce((t, p) => t + p.holdings.length, 0) - holdings.length;
  const printedTotals = dropped
    ? { totalCostValue: null, totalMarketValue: null, raw: { totalCostValue: null, totalMarketValue: null }, byAmc: [] }
    : { totalCostValue: cost === null ? null : cost / 100, totalMarketValue: market === null ? null : market / 100,
        raw: { totalCostValue: rupees(cost), totalMarketValue: rupees(market) }, byAmc: amcRows };

  // Checks: one per name, passed only when every statement passed; a failure says which statement.
  const checks = new Map();
  statements.forEach((p, i) => {
    for (const check of p.integrity?.checks ?? []) {
      const c = checks.get(check.name) ?? { ...check, passed: true, detail: "", problems: [] };
      c.passed = c.passed && check.passed;
      if (!check.passed) c.detail = [c.detail, `${label(i)}: ${check.detail}`].filter(Boolean).join(" ");
      c.problems = [...(c.problems ?? []), ...(check.problems ?? []).map((x) => `${label(i)}: ${x}`)];
      checks.set(check.name, c);
    }
  });
  for (const c of checks.values()) if (c.passed) c.detail = statements.find((p) => p.integrity?.checks?.some((x) => x.name === c.name))?.integrity.checks.find((x) => x.name === c.name)?.detail ?? "";
  // Same labels as the joined checks, so statementProblems (copy.js) still tells an AMC problem from a warning.
  // The combining warnings (demat units differ, statements far apart) come first, and send the advisor to the check list.
  const combining = warnings.length;
  warnings.push(...statements.flatMap((p, i) => (p.integrity?.warnings ?? []).map((w) => `${label(i)}: ${w}`)));
  const status = combining || statements.some((p) => p.integrity?.status !== "ok") ? "needs_review" : "ok";

  const sources = statements.map((p) => p.source ?? {});
  const portfolio = {
    ...first,
    source: {
      ...first.source,
      statementAsOf: sources.reduce((d, s) => later(d, s.statementAsOf ?? null), null),
      statementPeriod: {
        from: sources.reduce((d, s) => earlier(d, s.statementPeriod?.from ?? null), null),
        to: sources.reduce((d, s) => later(d, s.statementPeriod?.to ?? null), null),
      },
      generatedOn: sources.reduce((d, s) => later(d, s.generatedOn ?? null), null),
      rawFileName: sources.map((s) => s.rawFileName).filter(Boolean).join(" + ") || null,
      // Each statement read, for the record (format, date, holdings).
      statements: statements.map((p, i) => ({ label: label(i), format: p.source?.format ?? null, statementAsOf: p.source?.statementAsOf ?? null, holdings: p.holdings.length })),
    },
    investor,
    holdings,
    printedTotals,
    integrity: { status, checks: [...checks.values()], warnings },
  };
  return { portfolio, notes, investors, differentInvestors };
}
