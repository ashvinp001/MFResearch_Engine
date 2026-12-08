/**
 * Automatic Invest / Hold / Sell pre-selection — Recommendation_Logic.md (owner-approved logic, v1).
 *
 * autoRecommend({ portfolio, schemes, peerStats, fundHoldings, config }) → {
 *   version, asOf,
 *   suggestions: { [holdingKey]: Suggestion }   one per active holding
 *   fit: { funds, range, smallPct, passive, passiveMax, exits, fundsAfter, staged, stagedPct, open }   portfolio summary
 *   flags: [{ id, text }]                        the Suggestion Box (portfolio-level points, client wording)
 * } | null when peer statistics are not available (nothing is pre-selected then).
 *
 *   portfolio     validated (revalued) NormalizedPortfolio
 *   schemes       { [isin]: AMFI scheme { schemeCode, schemeName, amc, plan, assetClass, category } } (fund lists)
 *   peerStats     { asOf, funds: { [code]: FundStats }, groups: { [plan|assetClass|category]: GroupStats } }
 *                 from data-pipeline/peer_stats.py (percent units; sharpe3y a plain ratio)
 *   fundHoldings  { [isin]: { holdings: [{ assetType, sector, rating, weight }] } } (PulseDB) — debt credit quality
 *   profile       buildReportProfile result (risk and horizon choose the Large / Mid / Small basket); null → Balanced
 *
 * Suggestion = { status: "invest"|"hold"|"sell"|"review", verdict: status or null for review,
 *                grade: STRONG|MIXED|WEAK|HOLD|REVIEW, engine, ruleId, reason, details: [string], notes: [string],
 *                pillars: { R, K, C, S, Q } each { state: "+"|"-"|"0"|"?", text }, peers,
 *                excess: { e1, e3, e5 } (pp vs category median) | null,
 *                benchmark: { name, b1, b3, b5 } (pp vs the fund's own benchmark; index funds: b3 = tracking) | null,
 *                schemeCode, weightPct, trim: { fromPct, toPct, cutPct, amount (₹) } | null   a partial sale,
 *                move: where the money goes | null, compare: { otherName, rows } | null   the fund it gave way to }
 * Stage 1 (fund-grading.js) grades each fund alone; Stage 2 (portfolio-fit.js) decides for the whole portfolio.
 * A REVIEW fund is never pre-selected (verdict null): the advisor decides, with the reason shown.
 *
 * Ground rules (§1): a missing figure is UNKNOWN — never a pass, never a fail; no SELL on a single
 * metric; peers = same AMFI category and plan; CAS gain on cost is never used; every call explained.
 */

import { RECOMMENDATION } from "../config.js";
import { holdingKey } from "../model/portfolio.schema.js";
import { toPaise } from "../cas/parse-values.js";
import { creditQuality, elssLock, engineOf, fundCallOf, gradeFund, gradeYoungSmall, isElss } from "./fund-grading.js";
import { fundOverlap } from "./fund-overlap.js";
import { shortFundName } from "./fund-names.js";
import { capSplit, comparison, decidePortfolio, fitNotes, fundCall, kindOf, suggestionBox } from "./portfolio-fit.js";

const VERDICTS = ["invest", "hold", "sell", "partial"];
// v2.6: an advisor's "partial" is a Sell of part of the fund — in the report it counts as a Sell with an amount.
const verdictOf = (choice) => (choice === "partial" ? "sell" : choice);
const PARTIAL_DEFAULT_PCT = 50;   // share of the fund sold when the advisor picks Partial sell without an amount

/**
 * Stage 2 + mapping to the three buttons (§5, §6).
 *   twins      { [isin of a Regular plan]: its Direct-plan scheme } (fund-names.js directTwins): v2.5, the fund is judged on
 *              its Direct plan, so both plans of a fund get the same call in every report
 *   overrides  { [holdingKey]: "invest"|"hold"|"sell"|"partial" } — the calls the advisor changed. They are fixed, and the
 *              whole portfolio is decided again around them, so the Suggestion Box, the limits and where the money goes
 *              always describe the calls in the report.
 *   partialSell { [holdingKey]: % of the fund to sell } — for an advisor's "partial" (v2.6); default 50%.
 */
export function autoRecommend({ portfolio, schemes = {}, peerStats = null, fundHoldings = null, profile = null, twins = {}, overrides = {}, partialSell = {}, config = RECOMMENDATION }) {
  if (!peerStats?.funds || !peerStats?.asOf) return null;
  const active = portfolio.holdings.filter((h) => h.status === "active");
  const totalPaise = active.reduce((s, h) => s + (toPaise(h.raw.marketValue) ?? 0), 0);
  const asOf = peerStats.asOf;

  const holdingRows = active.map((holding) => {
    const own = holding.isin ? schemes[holding.isin] ?? null : null;
    // v2.5: a Regular plan is judged on its Direct plan (same portfolio) when that plan has statistics.
    const twin = own && twins?.[holding.isin] && peerStats.funds[String(twins[holding.isin].schemeCode)] ? twins[holding.isin] : null;
    const judged = twin ?? own;
    const stats = judged ? peerStats.funds[String(judged.schemeCode)] ?? null : null;
    const group = stats ? peerStats.groups?.[stats.group] ?? null : null;
    const paise = toPaise(holding.raw.marketValue) ?? 0;
    const graded = gradeFund({
      scheme: judged, name: holding.schemeName, stats, group, statsAsOf: asOf,
      credit: engineOf(judged, holding.schemeName) === "debt" ? creditQuality(fundHoldings?.[holding.isin], config) : null,
    }, config);
    return { holding, key: holdingKey(holding), scheme: own, judgedOn: twin ? "Direct" : own?.plan ?? null, stats, median: group?.median ?? null, graded, weightPct: totalPaise ? (paise / totalPaise) * 100 : 0, notes: [] };
  });

  // One fund = one call: the same scheme held in several folios, or in both its Regular and Direct plans (the same
  // portfolio), is judged once — on the holding with the larger value — with the combined share of the portfolio.
  const byFund = new Map();
  for (const row of holdingRows) {
    const k = row.scheme ? `${row.scheme.amc}|${row.scheme.schemeName.toLowerCase().replace(/\s+/g, " ").trim()}` : `holding|${row.key}`;
    byFund.set(k, [...(byFund.get(k) ?? []), row]);
  }
  const rows = [...byFund.values()].map((members) => {
    const rep = members.reduce((a, b) => (b.weightPct > a.weightPct ? b : a));
    const fund = { ...rep, members, weightPct: members.reduce((s, m) => s + m.weightPct, 0), notes: [] };
    if (members.length > 1) {
      const plans = new Set(members.map((m) => m.scheme?.plan));
      fund.notes.push(plans.size > 1
        ? `Held in both the ${[...plans].join(" and ")} plans of this fund (the same portfolio), ${fund.weightPct.toFixed(1)}% of the portfolio together — consider consolidating into one plan.`
        : `Held in ${members.length} folios (${fund.weightPct.toFixed(1)}% of the portfolio together) — consider merging them into one folio through the registrar (CAMS / KFintech); no sale is needed.`);
    }
    return fund;
  });

  for (const row of rows) {
    // v2.5: the FUND call — the fund on its own record, the same for every client. A young fund is decided on its last
    // year whatever its share (gradeYoungSmall at share 0); the share only decides the portfolio action below.
    const fundGraded = gradeYoungSmall(row.graded, { ...row, weightPct: 0 }, config);
    row.fundView = { ...fundCallOf(fundGraded, { scheme: row.scheme, name: row.holding.schemeName }, config), grade: fundGraded.grade };
    // v2.3: decided automatically only while it is a small share of the portfolio (all its folios and plans together);
    // a larger holding stays the advisor's call.
    if (fundGraded !== row.graded && row.weightPct >= config.youngSmallMaxWeightPct) {
      row.graded = { ...row.graded, reason: `${row.graded.reason} Its last year points to ${row.fundView.call === "sell" ? "Sell" : "Hold"}, but at ${row.weightPct.toFixed(1)}% of the portfolio (${config.youngSmallMaxWeightPct}% or more) this is your call.` };
    } else row.graded = fundGraded;
    if (row.judgedOn === "Direct") row.notes.push("Judged on its Direct plan (the same portfolio, before distribution costs), so both plans of this fund get the same call in every report.");
    const pinned = row.members.find((m) => VERDICTS.includes(overrides?.[m.key]));
    row.pin = pinned ? overrides[pinned.key] : null;
    if (row.pin === "partial") {
      const pct = Number(partialSell?.[pinned.key]);
      row.pinSellPct = Number.isFinite(pct) && pct > 0 && pct < 100 ? pct : PARTIAL_DEFAULT_PCT;
    }
  }

  // A STRONG fund that takes no new money (§6), from the fund itself (the same for every client): an ELSS fund (v2.4,
  // 25-Nov-2026: new money there is locked for 3 years), or 1Y sharply behind. v2.6 (owner): there is no one-fund limit,
  // so a fund's own size never stops new money; the group limits do (portfolio-fit.js).
  for (const row of rows) {
    if (row.graded.grade !== "STRONG") continue;
    if (row.fundView.call === "hold") row.blocker = { ruleId: row.fundView.ruleId, reason: row.fundView.reason };
  }

  const overlaps = new Map();
  const overlapOf = (a, b) => {
    const k = [a.key, b.key].sort().join("|");
    if (!overlaps.has(k)) overlaps.set(k, fundOverlap(fundHoldings?.[a.holding.isin], fundHoldings?.[b.holding.isin]));
    return overlaps.get(k);
  };
  for (const row of rows) row.cap = capSplit(fundHoldings?.[row.holding.isin]);

  const totalRupees = totalPaise / 100;
  // v2.6: the best fund of the category of each kind held (debt, arbitrage, gold, silver) — suggested when every fund of
  // that kind is weak. From the largest holding of the kind; peerStats.categoryPicks comes from peer_stats_api.py.
  const picks = {};
  for (const row of rows) {
    const kind = kindOf(row), pick = row.stats?.group ? peerStats.categoryPicks?.[row.stats.group] : null;
    if (kind && pick && pick.code !== row.scheme?.schemeCode && (!picks[kind] || row.weightPct > picks[kind].weightPct)) picks[kind] = { ...pick, weightPct: row.weightPct };
  }
  const plan = decidePortfolio(rows, { totalRupees, asOf, profile, picks }, overlapOf, config);
  const exitedPlan = rows.find((r) => r.fitExit?.limit === "passive-poor")?.scheme?.plan;
  const pick = plan.passiveAllPoor ? peerStats.indexPicks?.[exitedPlan] ?? peerStats.indexPicks?.Direct ?? null : null;

  const suggestions = {};
  for (const fund of rows) {
    const call = fundCall(fund, rows, plan, config);
    const compare = comparison(fund);
    const notes = [...fund.notes, ...fitNotes(fund, rows)];   // no Regular-vs-Direct note: the advisor recommends both plans (owner's decision)
    for (const row of fund.members) {
      // The fund's call for every folio / plan of it; the ELSS lock-in is checked per folio (its own units).
      const { holding } = row;
      const { graded } = fund;
      let { status, ruleId, reason } = call;
      const own = overrides?.[row.key];
      if (VERDICTS.includes(own) && verdictOf(own) !== status) {
        // The advisor set this folio differently from the rest of the fund: their call stands, with the logic's view.
        status = verdictOf(own); ruleId = `advisor-${own}`; reason = `Set by the advisor. ${call.reason}`;
      } else if (status === "sell" && !VERDICTS.includes(own) && isElss(row.scheme, holding.schemeName)) {
        const lock = elssLock(holding, asOf, config);
        if (lock === null) { status = "review"; ruleId = "elss-lock-unknown"; reason = `Exit suggested, but this ELSS fund's lock-in cannot be told (no transaction history in the CAS). ${reason}`; }
        else if (lock.units > 0) { status = "hold"; ruleId = "elss-locked"; reason = `Exit suggested, but ${lock.units.toFixed(3)} units are in the ELSS lock-in (all free by ${lock.until}) — review then. ${reason}`; }
      }
      const sold = status === "sell";
      // (call.trim is the fund's: a folio the advisor set to a full Sell sells all of it.)
      // A partial sale, per folio in proportion to its value: the amount the summary and the report count as sold.
      const trim = sold && call.trim && own !== "sell" ? { ...call.trim, amount: (((toPaise(holding.raw.marketValue) ?? 0) / 100) * call.trim.cutPct) / call.trim.fromPct } : null;
      suggestions[row.key] = {
        status, verdict: status === "review" ? null : status, grade: graded.grade, engine: graded.engine, ruleId, reason,
        stage: ruleId.startsWith("fit-") ? "portfolio" : "fund",
        details: graded.details, notes, pillars: graded.pillars, peers: graded.peers ?? null, excess: graded.excess ?? null,
        benchmark: graded.benchmarkName ? { name: graded.benchmarkName, ...graded.benchmarkExcess } : null,
        schemeCode: row.scheme?.schemeCode ?? null, weightPct: row.weightPct, fundWeightPct: fund.weightPct, folios: fund.members.length,
        trim, move: sold ? call.move ?? null : null, moveSplit: sold ? call.moveSplit ?? null : null, compare,
        // v2.6: client wording for a call the advisor chose — only when this folio carries the fund's own call.
        advisorText: ruleId === call.ruleId ? call.advisorText ?? null : null,
        clientText: ruleId === call.ruleId && status === call.status ? call.clientText ?? null : null,
        // v2.5: the fund's own call (the same in every report) and the action for this portfolio (status, above).
        fund: { call: fund.fundView.call, ruleId: fund.fundView.ruleId, reason: fund.fundView.reason, judgedOn: fund.judgedOn },
        action: status === "sell" ? (trim ? "partial-exit" : "full-exit") : status,
        advisor: VERDICTS.includes(own) || Boolean(fund.pin),
        shortName: row.scheme ? shortFundName(row.scheme.schemeName, row.scheme.plan) : shortFundName(holding.schemeName),
      };
    }
  }
  return {
    version: config.version, asOf, suggestions,
    fit: { funds: plan.count0, range: plan.ctx.range, smallPct: plan.ctx.smallPct, passive: plan.passive0, passiveMax: plan.ctx.passiveMax,
      exits: plan.exits.length, fundsAfter: plan.fundsAfter, staged: plan.fundsAfter > plan.ctx.range.max, stagedPct: plan.spent, basket: plan.ctx.basket.label, open: plan.fundsAfter > plan.ctx.range.max ? ["count"] : [] },
    flags: suggestionBox(rows, plan, { totalRupees, pick, overlapOf }, config),
  };
}
