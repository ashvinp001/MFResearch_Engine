/**
 * Stage 2 of the automatic recommendation: one decision for the whole portfolio (Recommendation_Logic.md §5–§6).
 * Used by auto-recommendation.js.
 *
 * rankFunds         one strength order for every comparison: Stage 1 grade, then the fund's place inside this portfolio
 *                   on return, Sharpe, drawdown, consistency and overlap with the other funds.
 * decidePortfolio   walks the funds best first, then applies the limits in a fixed order:
 *                     1. fund against fund   a fund gives way only to a stronger fund that takes new money
 *                     2. index funds / ETFs  at most 2–3 funds and 20% of the portfolio together
 *                     3. themes              sectoral / thematic and gold / silver 15% each, overseas 30%
 *                        debt + arbitrage    at most 2 funds (1 in a small portfolio), equal shares; the money stays in debt
 *                     4. fund house          50%; from 3% above it the extra is sold (v2.6: no one-fund limit)
 *                     5. fund count          the ideal range, staged: at most reviewSellMaxPct of the portfolio a review
 *                     6. fund house, theme   a group within 3% of its limit, or above it, takes no new money
 *                   Step 6 can take an INVEST away, so the walk runs again until nothing changes: money only ever
 *                   moves to a fund that is INVEST in the final result, and never to a fund being sold.
 * The Stage 1 grade is never changed here: a sale for overlap or fit does not make a fund WEAK.
 */

import { isNum, mean } from "../analytics/stats.js";
import { percentiles } from "../research/fund-scorecard.js";
import { assetGroup } from "./portfolio-performance.js";
import { diversificationStatus } from "./report-profile.js";
import { elssLock, fundReturn, isElss, isOverseasIndex, isSectorPassive, pp } from "./fund-grading.js";
import { shortFundName } from "./fund-names.js";
import { advisorReason } from "./advisor-reasons.js";

const GRADE_RANK = { STRONG: 3, MIXED: 2, HOLD: 2, WEAK: 1 };
const ACTIVE_ENGINES = ["equity", "hybrid", "debt", "arbitrage"];
const EPSILON = 1e-6;

/** The fund's short name and plan, as advisors say it: "HDFC Small Cap (Regular)" (v2.5; the CAS name can carry long former-name / folio text). */
export function fundLabel(row) {
  return row.scheme ? shortFundName(row.scheme.schemeName, row.scheme.plan) : shortFundName(row.holding.schemeName ?? row.holding.isin);
}

// The advisor's own calls (autoRecommend overrides): a fund set to Hold, Invest or Partial sell is never sold or cut
// further by a limit; one set to Sell is exited; one set to Invest takes new money; Partial sell sells the advisor's part.
const keepPinned = (r) => r.pin === "hold" || r.pin === "invest" || r.pin === "partial";

/** Positive when a is stronger than b. The only ordering used in Stage 2. */
export const stronger = (a, b) => (GRADE_RANK[a.graded.grade] ?? 0) - (GRADE_RANK[b.graded.grade] ?? 0)
  || a.portfolioScore - b.portfolioScore || a.weightPct - b.weightPct;

/**
 * Average tracking difference (fund − index) over 1Y, 3Y and 5Y, pp a year: how well an index fund does its one job.
 * Signed, not absolute: after costs a fund cannot truly beat its index, so a positive gap comes from the index data, and
 * funds on the same index share that error; the higher figure is the fund losing least to costs.
 */
function trackingGap(r) {
  const bm = r.stats?.benchmark;
  const gaps = ["r1y", "r3y", "r5y"].filter((k) => isNum(fundReturn(r.stats, bm, k)) && isNum(bm?.[k])).map((k) => fundReturn(r.stats, bm, k) - bm[k]);
  return r.graded.engine === "passive" && gaps.length ? mean(gaps) : null;
}

/** Which Large / Mid / Small basket fits: the lower of what risk and horizon allow (either one alone can rule out small caps). */
export function capBasket(profile, config) {
  // v2.6 (owner, 05-Dec-2026): every client is measured against the Moderate Growth model. The risk profile worked out
  // from the client's own funds is no longer used here (it judged the portfolio by itself). The other mixes stay in the
  // config for a profile the advisor sets later (Financial Plan).
  return config.fit.capBaskets[config.fit.defaultBasket];
}

/** Sets row.portfolioScore (0–100): the fund's percentile among the funds held, on the measures it has. */
export function rankFunds(rows, overlapOf, config) {
  const others = (r) => rows.filter((o) => o !== r);
  const measures = [
    (r) => {
      const { e1, e3, e5 } = r.graded.excess ?? {}, { b1, b3, b5 } = r.graded.benchmarkExcess ?? {};
      if (isNum(e3)) return (e3 + (e5 ?? e1 ?? 0)) / (r.graded.engine === "debt" ? config.debtGapPp : config.equityGapPp);
      if (isNum(b3)) return b3 + (b5 ?? b1 ?? 0);
      return isNum(r.stats?.r3y) && isNum(r.median?.r3y) ? r.stats.r3y - r.median.r3y : null;   // funds held by type: against their own group
    },
    (r) => (isNum(r.stats?.sharpe3y) && isNum(r.median?.sharpe3y) ? r.stats.sharpe3y - r.median.sharpe3y : null),
    (r) => (isNum(r.stats?.maxDrawdown3y) && isNum(r.median?.maxDrawdown3y) ? r.stats.maxDrawdown3y - r.median.maxDrawdown3y : null),
    (r) => r.stats?.consistency ?? null,
    (r) => {   // less overlap with the other funds is better, weighted by what they hold
      const known = others(r).map((o) => ({ o: overlapOf(r, o), w: o.weightPct })).filter((x) => isNum(x.o));
      const total = known.reduce((s, x) => s + x.w, 0);
      return total > 0 ? -known.reduce((s, x) => s + x.o * x.w, 0) / total : null;
    },
  ];
  const ranks = measures.map((m) => percentiles(rows.filter((r) => isNum(m(r))).map((r) => ({ code: r.key, value: m(r) })), "higher"));
  for (const r of rows) {
    r.portfolioScore = mean(ranks.filter((p) => p.has(r.key)).map((p) => p.get(r.key))) ?? 50;
  }
  // An index fund has one job: among index funds, its tracking is its score.
  const tracked = rows.filter((r) => isNum(trackingGap(r)));
  const tracking = percentiles(tracked.map((r) => ({ code: r.key, value: trackingGap(r) })), "higher");
  if (tracked.length > 1) for (const r of tracked) r.portfolioScore = tracking.get(r.key);
  // On one index the largest holding leads, unless another fund tracks it better by more than trackingSamePp a year: a
  // large fund is never sold to consolidate into a tiny one for a difference of a few basis points.
  const byIndex = new Map();
  for (const r of tracked) if (r.graded.benchmarkCode) byIndex.set(r.graded.benchmarkCode, [...(byIndex.get(r.graded.benchmarkCode) ?? []), r]);
  for (const group of byIndex.values()) {
    if (group.length < 2) continue;
    const largest = group.reduce((a, b) => (b.weightPct > a.weightPct ? b : a));
    const better = group.filter((r) => trackingGap(r) > trackingGap(largest) + config.fit.trackingSamePp).sort((a, b) => trackingGap(b) - trackingGap(a))[0];
    const lead = better ?? largest;
    lead.portfolioScore = Math.max(...group.map((r) => r.portfolioScore)) + 0.001;   // first of its index in every ordering
  }
}

/**
 * Head-to-head on the measures both funds have, for the reason shown. The vs-benchmark gaps count only when the two
 * benchmarks differ: on the same benchmark they repeat the vs-category gaps.
 */
export function compareFunds(a, b) {
  const measures = [(r) => r.graded.excess?.e3, (r) => r.graded.excess?.e5, (r) => r.stats?.consistency, (r) => r.stats?.sharpe3y,
    (r) => r.stats?.maxDrawdown3y];   // less negative = better
  if (a.graded.benchmarkName !== b.graded.benchmarkName) measures.push((r) => r.graded.benchmarkExcess?.b3, (r) => r.graded.benchmarkExcess?.b5);
  let aWins = 0, bWins = 0, n = 0;
  for (const m of measures) {
    const x = m(a), y = m(b);
    if (!isNum(x) || !isNum(y)) continue;
    n++;
    if (x > y) aWins++;
    else if (y > x) bWins++;
  }
  return { aWins, bWins, n };
}

/** The Large / Mid / Small split a fund's holdings show, in % of its domestic equity; null without that data. */
export function capSplit(entry) {
  const parts = { large: 0, mid: 0, small: 0 };
  for (const r of entry?.holdings ?? []) if (r.assetType === "equity" && isNum(r.weight) && parts[r.marketCap] !== undefined) parts[r.marketCap] += r.weight;
  const total = parts.large + parts.mid + parts.small;
  return total > 0 ? { large: (parts.large / total) * 100, mid: (parts.mid / total) * 100, small: (parts.small / total) * 100 } : null;
}

/** Theme exposure groups with their limits (config.flags) — one definition for every use. */
function themeGroups(config) {
  const name = (r) => `${r.scheme?.schemeName ?? ""} ${r.holding.schemeName ?? ""}`;
  // Overseas exposure wherever AMFI files it: overseas FoFs, overseas index funds / ETFs, Indian thematic funds on an
  // overseas index (US Equity, S&P 500) and domestic FoFs that hold overseas funds (Nasdaq 100 FoF).
  const overseas = (r) => r.graded.engine === "overseas"
    || (["passive", "thematic", "fof"].includes(r.graded.engine) && isOverseasIndex(`${name(r)} ${r.graded.benchmarkName ?? ""}`));
  return [
    { id: "thematic", label: "sectoral / thematic funds", limit: config.flags.thematicPct,
      test: (r) => !overseas(r) && (r.graded.engine === "thematic" || (r.graded.engine === "passive" && isSectorPassive(r.scheme))) },
    { id: "goldSilver", label: "gold / silver funds", limit: config.flags.goldSilverPct, test: (r) => r.graded.engine === "commodity" },
    { id: "overseas", label: "overseas funds", limit: config.flags.overseasPct, test: overseas },
    // v2.6 Moderate model (owner): hybrid funds together at most hybridPct (arbitrage is with debt, not here).
    { id: "hybrid", label: "hybrid funds", limit: config.flags.hybridPct, test: (r) => r.graded.engine === "hybrid" },
  ];
}

const assetOf = (r) => (r.scheme ? assetGroup(r.scheme, r.holding.schemeName) : null);
const isEquityPassive = (r) => r.graded.engine === "passive" && assetOf(r) === "equity";
const isDefensive = (r) => assetOf(r) === "debt" || r.graded.engine === "arbitrage";
// v2.5: a fund is counted once — all its folios and both its plans (each row is already one fund, auto-recommendation.js).
const countFunds = (list) => list.length;

/** Each fund's share of a limit, strongest first: equal when alike, more for a clearly better first fund. A fund smaller than its share leaves room for the others. */
function shareOut(funds, limit, clearlyBetter, config) {
  const best = funds.length === 2 && clearlyBetter ? config.fit.bestShare : 1 / funds.length;
  const rest = funds.length > 1 ? (1 - best) / (funds.length - 1) : 0;
  const room = funds.map((r, i) => Math.min(r.weightPct, limit * (i === 0 ? best : rest)));
  let spare = limit - room.reduce((s, x) => s + x, 0);
  funds.forEach((r, i) => { const add = Math.min(spare, r.weightPct - room[i]); room[i] += add; spare -= add; });
  return room;
}

/** Same exposure as an INVEST fund: how the two are related, or null. */
function sameExposure(a, b, overlapOf, config) {
  const ga = a.graded, gb = b.graded;
  if (ACTIVE_ENGINES.includes(ga.engine) && ACTIVE_ENGINES.includes(gb.engine)
    && a.scheme.assetClass === b.scheme.assetClass && a.scheme.category === b.scheme.category) return { kind: "category" };
  if (ga.engine === gb.engine && ["passive", "thematic"].includes(ga.engine) && ga.benchmarkCode && ga.benchmarkCode === gb.benchmarkCode) return { kind: "index" };
  // v2.6: two gold (or two silver) funds do the same job — only the better one takes new money.
  if (ga.engine === "commodity" && gb.engine === "commodity" && kindOf(a) === kindOf(b)) return { kind: "category" };
  if (ga.engine === "equity" && gb.engine === "equity") {
    const o = overlapOf(a, b);
    if (isNum(o) && o >= config.highOverlapPct && compareFunds(a, b).n >= config.overlapMinMeasures) return { kind: "stocks", overlap: o };
  }
  return null;
}

/** Behind its category and its own benchmark on both horizons by duplicateGapPp, with nothing positive to set against that. */
function clearlyBehind(row, config) {
  const { e1, e3, e5 } = row.graded.excess ?? {}, { b1, b3, b5 } = row.graded.benchmarkExcess ?? {};
  const gap = ["debt", "arbitrage"].includes(row.graded.engine) ? config.duplicateGapDebtPp : config.duplicateGapPp;
  const behind = (x3, x5, x1) => isNum(x3) && x3 < -gap && (isNum(x5) ? x5 < -gap : isNum(x1) && x1 < 0);
  return behind(e3, e5, e1) && behind(b3, b5, b1) && !Object.values(row.graded.pillars ?? {}).some((p) => p.state === "+");
}

/** A fund ranked top 2 in its AMFI category by 3Y return — protected from full exit even when MIXED. */
const topInCategory = (r) => { const rank = r.stats?.rank3y, n = r.stats?.n3y; return isNum(rank) && isNum(n) && n >= 5 && rank <= 2; };

/** Step 1: best first; the first STRONG fund free to take money leads its exposure, and the others give way to it. */
function fundAgainstFund(rows, overlapOf, config) {
  // A fund the advisor set to Invest takes new money and leads its exposure, whatever its grade.
  const investors = rows.filter((r) => r.pin === "invest").sort((a, b) => stronger(b, a));
  for (const r of investors) r.invest = true;
  const ordered = rows.filter((r) => r.scheme && !r.pin && GRADE_RANK[r.graded.grade] >= 2).sort((a, b) => stronger(b, a));
  for (const row of ordered) {
    let link = null, lead = null;
    for (const inv of investors) {
      link = sameExposure(row, inv, overlapOf, config);
      if (link) { lead = inv; break; }
    }
    if (!lead) {
      if (row.graded.grade === "STRONG" && !row.blocker) { row.invest = true; investors.push(row); }
      // v2.4: a STRONG ELSS takes no new money but still leads its exposure, so the Hold / Sell of the funds behind it
      // (a weaker duplicate ELSS, for example) is decided exactly as before.
      else if (row.graded.grade === "STRONG" && row.blocker?.ruleId === "elss-no-new-money") investors.push(row);
      continue;
    }
    row.behind = { lead, ...link };
    if (row.graded.grade !== "MIXED") continue;
    if (topInCategory(row)) continue;
    if (link.kind === "stocks") row.fundSell = "overlap-weaker";
    else if (link.kind === "category" && clearlyBehind(row, config)) row.fundSell = "weakest-in-category";
  }
}

/** One pass over the limits. rows carry the outcome; returns what was done, for the summary and the Suggestion Box. */
function applyLimits(rows, ctx, config) {
  const { range, smallPct, passiveMax, asOf, basket, sellBuf } = ctx;
  const f = config.fit;
  const themes = themeGroups(config);
  const lockedElss = (r) => r.members.some((m) => isElss(m.scheme, m.holding.schemeName) && (elssLock(m.holding, asOf, config)?.units ?? 1) > 0);
  const soldOut = (r) => !keepPinned(r) && (Boolean(r.fitExit) || Boolean(r.fundSell) || r.graded.grade === "WEAK");
  // A fund the ELSS lock-in keeps stays in every count: it is still held after this review.
  const kept = () => rows.filter((r) => !soldOut(r) || lockedElss(r));
  const now = (r) => r.trimTo ?? r.weightPct;
  const share = (list, test) => list.filter(test).reduce((s, r) => s + now(r), 0);
  const canSell = (r) => !keepPinned(r) && !lockedElss(r) && r.graded.grade !== "REVIEW";
  const exit = (r, facts) => { r.exitedInvest = r.invest; r.fitExit = facts; r.trimTo = null; r.invest = false; };
  const trim = (r, to, facts) => {
    if (r.weightPct - to < f.minTrimPct) return false;
    if (to < smallPct) { exit(r, facts); return true; }   // a stub this small is not worth keeping: exit in full
    r.trimTo = to; r.trimFacts = [...(r.trimFacts ?? []), facts];
    return true;
  };
  const capNow = () => {
    const list = kept().filter((r) => r.cap), sum = { large: 0, mid: 0, small: 0 };
    for (const r of list) for (const k of Object.keys(sum)) sum[k] += (now(r) * r.cap[k]) / 100;
    const total = sum.large + sum.mid + sum.small;
    return total > 0 ? Object.fromEntries(Object.keys(sum).map((k) => [k, (sum[k] / total) * 100])) : null;
  };
  // The Large / Mid / Small segment furthest above this portfolio's basket.
  const heaviestNow = () => { const split = capNow(); return split ? Object.keys(split).sort((a, b) => (split[b] - basket[b]) - (split[a] - basket[a]))[0] : null; };
  const inHeavy = (r, heavy) => Boolean(heavy && r.cap && dominant(r.cap) === heavy);

  // 0. The advisor's Sell (overrides): the fund exits first, so every limit below already counts without it. Units in the
  // ELSS lock-in stay until they are free.
  for (const r of rows) if (r.pin === "sell" && !lockedElss(r)) exit(r, { limit: "advisor" });
  // v2.6: the advisor's Partial sell — that share of the fund is sold, the rest stays (and takes no new money). As with
  // the advisor's Sell, their call stands even with units in the ELSS lock-in (the report notes the lock-in).
  for (const r of rows) {
    if (r.pin !== "partial") continue;
    r.trimTo = r.weightPct * (1 - r.pinSellPct / 100);
    r.trimFacts = [{ limit: "advisor-partial", sellPct: r.pinSellPct }];
  }

  // The only gold / silver, debt or hybrid fund, and (v2.3, owner) the only overseas fund: never exited by a limit that
  // only tidies the portfolio — selling it would change its asset mix.
  const abroad = themes.find((t) => t.id === "overseas").test;
  const onlyOfClass = (r) => (["hybrid", "debt", "goldSilver"].includes(assetOf(r)) && kept().filter((o) => assetOf(o) === assetOf(r)).length === 1)
    || (abroad(r) && kept().filter(abroad).length === 1);

  // 1b. Small holdings (v2.6, owner), by how many funds are held:
  //   more than cleanupManyFunds (20): a fund at or below cleanupMaxPct (5%) exits unless its own record is STRONG —
  //     a strong one stays and gets its normal Invest / Hold;
  //   otherwise: a fund at or below cleanupFewPct (3%) exits to tidy the portfolio, whatever its record; one between
  //     3% and 5% keeps its call.
  // The money goes first to the Invest fund of the same category (routeMoney). Units in the ELSS lock-in and a fund
  // awaiting the advisor's review stay, and so does the only gold / silver, debt or hybrid fund (as in the fund-count
  // step): selling it would change the portfolio's asset mix, not only tidy it. Not when every fund is that small: there
  // would be nothing to consolidate into.
  // v2.6 (owner, 05-Dec-2026): the clean-up is spread over the quarterly reviews — at most a third of the funds held are
  // exited per review only to tidy the portfolio (small holdings first, then the fund count). Weak funds and limits are
  // not counted: they are acted on at once.
  let cleanupLeft = Math.max(1, Math.ceil(countFunds(rows) * f.cleanupShareOfFunds));
  let smallStaged = false;
  const many = countFunds(rows) > f.cleanupManyFunds;
  const cleanup = many ? f.cleanupMaxPct : f.cleanupFewPct, tiny = (r) => r.weightPct <= cleanup + EPSILON;
  if (rows.some((r) => !tiny(r))) {
    // Smallest first, so where one fund of a kind must stay it is the largest (the least selling and tax); then weaker first.
    for (const r of [...rows].sort((a, b) => a.weightPct - b.weightPct || stronger(a, b))) {
      if ((many || f.cleanupKeepStrong) && r.graded.grade === "STRONG") continue;
      if (topInCategory(r)) continue;
      if (!soldOut(r) && canSell(r) && tiny(r) && !onlyOfClass(r)) {
        if (cleanupLeft <= 0) { smallStaged = true; continue; }
        exit(r, { limit: "small", small: true, limitPct: cleanup, many });
        cleanupLeft--;
      }
    }
  }

  // v2.6 (owner): a STRONG fund is not partly sold for a limit. It is held — no new money — while new money goes to the
  // other funds and closes the gap; only a group more than strongTolerancePp above its limit cuts it (back to the limit).
  const shielded = (r, groupNow, limit) => r.graded.grade === "STRONG" && groupNow < limit + f.strongTolerancePp - EPSILON;
  /**
   * Bring a group down to its limit, sharing the limit by performance (best first: equal, or bestShare for the clearly
   * better of two). A fund that cannot be cut — locked, shielded (strong), or a cut too small to make — keeps its share
   * and the weaker funds give up the rest, so the group ends at the limit wherever that is possible.
   */
  const cutGroup = (best, limit, groupNow, clear, facts) => {
    const room = shareOut(best, limit, clear, config);
    const fixed = best.map((r, i) => !canSell(r) || shielded(r, groupNow, limit) || now(r) - room[i] < f.minTrimPct);
    best.forEach((r, i) => { if (fixed[i]) room[i] = now(r); });
    let over = room.reduce((t, x) => t + x, 0) - limit;
    for (let i = best.length - 1; i >= 0 && over > EPSILON; i--) {   // the weakest give up the rest first
      if (fixed[i]) continue;
      const take = Math.min(over, room[i]);
      room[i] -= take; over -= take;
    }
    best.forEach((r, i) => { if (!fixed[i] && now(r) - room[i] > EPSILON) trim(r, room[i], facts); });
  };

  // 2. Index funds / ETFs: the best stay; all poor → all exit, and a good tracker is suggested instead. A second fund on
  // an index already held goes first, then a small holding (a large core holding is not sold to keep a stub), then one
  // from the segment furthest above the basket, then the weaker tracker.
  let passiveAllPoor = false;
  const heavy0 = heaviestNow();
  const passiveAll = kept().filter(isEquityPassive);
  // A duplicate is any index fund with a stronger fund on the same index — whether or not that one takes new money now.
  const indexLead = new Map();
  for (const r of [...passiveAll].sort((a, b) => stronger(b, a))) if (r.graded.benchmarkCode && !indexLead.has(r.graded.benchmarkCode)) indexLead.set(r.graded.benchmarkCode, r);
  const leadOf = (r) => indexLead.get(r.graded.benchmarkCode);
  const sameIndex = (r) => Boolean(leadOf(r)) && leadOf(r) !== r;
  const small = (r) => r.weightPct < smallPct;
  const passive = passiveAll.sort((a, b) => (sameIndex(a) - sameIndex(b)) || (small(a) - small(b)) || (inHeavy(a, heavy0) - inHeavy(b, heavy0)) || stronger(b, a));
  const poor = (r) => r.graded.ruleId === "passive-tracking-poor";
  const groupBefore = {};
  if (passive.length && passive.every(poor)) {
    passiveAllPoor = true;
    for (const r of passive) if (canSell(r)) exit(r, { limit: "passive-poor" });
  } else {
    passive.slice(passiveMax).filter(canSell).forEach((r) => exit(r, { limit: "passive-count", dup: sameIndex(r), sameIndexAs: sameIndex(r) ? leadOf(r) : null, small: small(r), heavy: !small(r) && inHeavy(r, heavy0) ? heavy0 : null }));
    const left = kept().filter(isEquityPassive).sort(stronger).reverse();
    const total = share(left, () => true);
    if (total > f.passiveMaxPct + sellBuf - EPSILON) {   // v2.5: cut only at the sell buffer above the limit, then to the limit
      groupBefore.passive = total;
      cutGroup(left, f.passiveMaxPct, total, left.length === 2 && left[0].graded.grade === "STRONG" && left[1].graded.grade !== "STRONG",
        { limit: "passive", limitPct: f.passiveMaxPct, groupPct: total, fundsIn: left.length });
    }
  }

  // 2b. Overseas funds (v2.6, owner): at most overseasMaxFunds (3), as for index funds; the weakest go first, their money
  // stays overseas (routeMoney: into the overseas funds kept, up to the 30% limit).
  const overseasAll = kept().filter(abroad).sort((a, b) => stronger(b, a));
  overseasAll.slice(f.overseasMaxFunds).filter(canSell).forEach((r) => exit(r, { limit: "overseas-count", funds: overseasAll.length, max: f.overseasMaxFunds }));

  // 3. Themes: down to the limit, weakest first. A non-STRONG fund that fits inside the excess exits; otherwise it is cut.
  // A STRONG one is held (shielded) unless the group is far above the limit.
  const themeBefore = {};
  for (const t of themes) {
    const groupNow = share(kept(), t.test);
    if (groupNow < t.limit + sellBuf - EPSILON) continue;   // v2.5: within the sell buffer nothing is sold (no new money either)
    themeBefore[t.id] = groupNow;
    const facts = { limit: t.id, label: t.label, limitPct: t.limit, groupPct: groupNow };
    const members = kept().filter(t.test).sort(stronger);
    if (t.id === "overseas") {
      // Overseas funds share the limit: equally, or more for a clearly better fund. None is singled out to exit.
      const best = [...members].reverse();
      cutGroup(best, t.limit, groupNow, best.length === 2 && best[0].portfolioScore - best[1].portfolioScore >= f.clearLeadScore, facts);
      continue;
    }
    for (const r of members) {
      const excess = share(kept(), t.test) - t.limit;
      if (excess <= EPSILON) break;
      if (!canSell(r) || shielded(r, groupNow, t.limit)) continue;
      const isLast = kept().filter(t.test).length === 1;
      if (!isLast && r.graded.grade !== "STRONG" && !topInCategory(r) && now(r) <= excess + EPSILON) exit(r, facts);
      else trim(r, Math.max(0, now(r) - excess), facts);
    }
  }

  // 3b. Large / Mid / Small mix (v2.6, owner: the mix is the limit — no separate Mid / Small Cap fund cap). Measured on
  // the stocks inside the equity funds. Mid or Small 3% or more above the client's mix → the funds mostly in that segment
  // are partly sold, the weakest first, until the segment is back at its share; the money goes to the segments below
  // their share (routeMoney). A STRONG fund is held instead (shielded). Large is the core: never sold for the mix.
  const mixBefore = {};
  for (const seg of ["mid", "small"]) {
    const split0 = capNow();
    if (!split0 || split0[seg] < basket[seg] + sellBuf - EPSILON) continue;
    mixBefore[seg] = split0[seg];
    const equity = kept().filter((r) => r.cap).reduce((t, r) => t + now(r), 0);   // the money moved stays in equity
    const segNow = () => kept().filter((r) => r.cap).reduce((t, r) => t + (now(r) * r.cap[seg]) / 100, 0) / equity * 100;
    const members = kept().filter((r) => r.cap && dominant(r.cap) === seg && !isEquityPassive(r)).sort(stronger);
    for (const r of members) {
      const level = segNow();
      if (level <= basket[seg] + EPSILON) break;
      if (!canSell(r) || shielded(r, split0[seg], basket[seg])) continue;
      const cut = ((level - basket[seg]) / 100) * equity / (r.cap[seg] / 100);
      trim(r, Math.max(0, now(r) - cut), { limit: "mix", seg, limitPct: basket[seg], groupPct: split0[seg], mix: basket.label });
    }
  }

  // Debt + arbitrage: no limit on the total (that is the risk profile's business), very few funds (2, or 1 in a small
  // portfolio), equal shares. The total stays in debt: larger funds are cut only when a debt fund takes the money.
  // (v2.6: when every debt fund is weak, Stage 1 has sold them all and the best fund of the category is suggested.)
  let debtTarget = null;
  // v2.1: the STRONG funds stay first and, among them, the larger holdings (the least turnover and tax); a STRONG debt
  // fund is not sold to keep a smaller one. The others in ranking order.
  const strongFirst = (a, b) => ((b.graded.grade === "STRONG") - (a.graded.grade === "STRONG"))
    || (a.graded.grade === "STRONG" && b.graded.grade === "STRONG" ? b.weightPct - a.weightPct : stronger(b, a));
  const defensive = kept().filter(isDefensive).sort(strongFirst);
  const debtMax = range.max <= f.smallPortfolioIdealMax ? f.debtMaxFundsSmall : f.debtMaxFunds;
  defensive.slice(debtMax).filter(canSell).forEach((r) => exit(r, { limit: "debt-count", funds: defensive.length, max: debtMax }));
  const stayed = kept().filter(isDefensive);
  if (stayed.length > 1) {
    debtTarget = defensive.reduce((t, r) => t + r.weightPct, 0) / stayed.length;
    if (stayed.some((r) => r.invest && now(r) < debtTarget - f.minTrimPct)) {
      for (const r of stayed) if (canSell(r) && now(r) > debtTarget + EPSILON) trim(r, debtTarget, { limit: "debt-equal", limitPct: debtTarget, funds: stayed.length });
    }
  }

  // 4. Fund house (v2.6, owner; there is no one-fund limit any more): one fund house at most amcPct (50%). Owner: the
  // partial sale starts right above 50% — no sell buffer for the fund house. Only the extra is sold, the weakest fund first (equity before debt, so the risk mix is kept), and
  // the money goes to other fund houses where the portfolio needs it (routeMoney: no fund house is filled above its limit).
  // Every fund of that house then takes no new money (noNewMoney). A STRONG fund is held, not cut (shielded).
  const amcBefore = {};
  const held = rows.length;   // the funds held before this review (each row is one fund)
  const amcMax = amcLimit(kept(), config, held);
  const houses = [...new Set(kept().map((r) => r.scheme?.amc).filter(Boolean))];
  for (const amc of houses) {
    const ofHouse = (r) => r.scheme?.amc === amc;
    const groupNow = share(kept(), ofHouse);
    if (groupNow <= amcMax + EPSILON) continue;
    amcBefore[amc] = groupNow;
    // The only fund of its kind (gold, debt, hybrid, overseas) is cut last and never exited: it keeps at least the
    // small-holding size, so the asset mix survives the cut.
    const members = kept().filter(ofHouse).sort((a, b) => (onlyOfClass(a) - onlyOfClass(b)) || (isDefensive(a) - isDefensive(b)) || stronger(a, b));
    for (const r of members) {
      const excess = share(kept(), ofHouse) - amcMax;
      if (excess <= EPSILON) break;
      if (!canSell(r) || shielded(r, groupNow, amcMax)) continue;
      const floor = onlyOfClass(r) ? Math.min(now(r), Math.max(smallPct, f.cleanupMaxPct)) : 0;
      trim(r, Math.max(floor, now(r) - excess), { limit: "amc", amc, label: `funds with ${amc}`, limitPct: amcMax, groupPct: groupNow });
    }
  }

  // 5. Fund count: the same rule at every size, staged by value so a large portfolio is not turned over at once.
  const exits = [];
  const budget = config.fit.reviewSellMaxPct;
  let spent = 0, staged = false;
  const phased = new Set();   // funds half sold now for the fund count; the rest goes at the next review
  while (countFunds(kept()) - phased.size > range.max) {
    const list = kept().filter((r) => !phased.has(r));
    const amcs = overAmcs(list, now, config, 0, held);
    const heaviest = heaviestNow();
    const dup = (r) => Boolean(r.behind) && list.includes(r.behind.lead);
    const overlapped = (r) => dup(r) || Boolean(r.overlapWith && list.includes(r.overlapWith));
    const abroad = themes.find((t) => t.id === "overseas").test;
    const lastOfClass = (r) => (["hybrid", "debt", "goldSilver"].includes(assetOf(r)) && list.filter((o) => assetOf(o) === assetOf(r)).length === 1)
      || (abroad(r) && list.filter(abroad).length === 1);
    const eligible = (r) => !r.invest && canSell(r) && !soldOut(r) && !lastOfClass(r)
      && (r.graded.grade !== "STRONG" || (r.weightPct < smallPct && dup(r)))
      && !topInCategory(r);
    const order = (r) => [r.weightPct < smallPct ? 0 : 1, overlapped(r) ? 0 : 1, heaviest && r.cap && dominant(r.cap) === heaviest ? 0 : 1, amcs.has(r.scheme?.amc) ? 0 : 1];
    const ranked = list.filter(eligible).sort((a, b) => order(a).reduce((d, x, i) => d || x - order(b)[i], 0) || stronger(a, b));
    if (!ranked.length) break;
    // A larger holding goes in two steps: half now, the rest at the next review (a partial sale this review) — when the
    // half left is still worth keeping for a quarter.
    const phase = (r) => f.phaseLargeExits && now(r) >= (f.phaseMinPct ?? f.cleanupMaxPct) && now(r) / 2 >= smallPct;
    const cost = (r) => (phase(r) ? now(r) / 2 : now(r));
    const pick = cleanupLeft > 0 ? ranked.find((r) => spent + cost(r) <= budget + EPSILON) : null;
    if (!pick) { staged = true; break; }
    cleanupLeft--;
    if (phase(pick)) {
      const half = now(pick) / 2;
      trim(pick, half, { limit: "count-phase", funds: count0Of(rows), min: range.min, max: range.max });
      phased.add(pick);
      spent += half;
      staged = true;
      continue;
    }
    spent += now(pick);
    exit(pick, { limit: "count", small: pick.weightPct < smallPct, dup: dup(pick), overlapped: overlapped(pick), amc: amcs.has(pick.scheme?.amc), heavy: heaviest && pick.cap && dominant(pick.cap) === heaviest ? heaviest : null });
    exits.push(pick);
  }

  // Every fund of a kind weak (all sold on their own record): the kind is named, so the box can suggest the best fund.
  const allWeak = KINDS.filter((kind) => rows.some((r) => kindOf(r) === kind) && rows.filter((r) => kindOf(r) === kind).every((r) => r.graded.grade === "WEAK" && !keepPinned(r)));

  return { kept: kept(), now, share, held, smallStaged, amcBefore, passiveRoom: Math.max(0, f.passiveMaxPct - share(kept(), isEquityPassive)), themes, basket, passiveAllPoor, exits, spent, staged, split: capNow(), themeBefore, groupBefore, mixBefore, debtTarget, allWeak };
}

/** The kinds checked for "every fund weak" (v2.6, owner): then all are sold and the category's best fund is suggested. */
const KINDS = ["debt", "arbitrage", "gold", "silver"];
const KIND_WORD = { debt: "debt", arbitrage: "arbitrage", gold: "gold", silver: "silver" };
export function kindOf(r) {
  if (r.graded.engine === "arbitrage") return "arbitrage";
  if (assetOf(r) === "debt") return "debt";
  if (r.graded.engine === "commodity") return /silver/i.test(`${r.scheme?.schemeName ?? ""} ${r.holding.schemeName ?? ""}`) ? "silver" : "gold";
  return null;
}

const count0Of = (rows) => countFunds(rows);
const dominant = (cap) => Object.keys(cap).sort((a, b) => cap[b] - cap[a])[0];

/**
 * One fund house's limit: amcPct, or an equal share when so few funds are kept that amcPct cannot hold. v2.6: when the
 * client holds fewer than 3 funds there is no fund-house limit — selling one of two funds to spread fund houses is a new-portfolio decision.
 */
export function amcLimit(list, config, held = list.length) {
  if (held < 3) return 100;   // held: the funds the client holds before this review (a sale does not switch the limit off)
  return Math.max(config.flags.amcPct, 100 / list.length);
}

function overAmcs(list, now, config, room = 0, held = list.length) {
  const by = new Map(), limit = amcLimit(list, config, held);
  if (limit >= 100) return by;   // v2.6: no fund-house limit when fewer than 3 funds are held
  for (const r of list) if (r.scheme?.amc) by.set(r.scheme.amc, (by.get(r.scheme.amc) ?? 0) + now(r));
  return new Map([...by].filter(([, pct]) => pct > limit - room + EPSILON));
}

/**
 * Why a STRONG fund takes no new money because of a limit, from the result given — or null. v2.6: Invest needs more than
 * investRoomPct of room under every limit (fund house, theme, index funds, the Large / Mid / Small mix). Above a limit a
 * STRONG fund is held, not sold: new money goes elsewhere until the group is back within it.
 */
function limitHold(r, result, config) {
  const { kept, now, share, themes, basket, split } = result;
  const room = config.fit.investRoomPct;
  const full = (pct, limit) => pct > limit - room + EPSILON;
  const level = (what, pct, limit, tail) => (pct > limit + EPSILON
    ? `${what} ${pct.toFixed(1)}%, above the ${limit.toFixed(0)}% limit — the fund is held, not sold: new money goes to other funds until this is back within the limit`
    : `${what} ${pct.toFixed(1)}%, within ${room}% of the ${limit.toFixed(0)}% limit — ${tail}`);
  if (isEquityPassive(r)) {
    const pct = share(kept, isEquityPassive);
    if (full(pct, config.fit.passiveMaxPct)) return { ruleId: "fit-index-limit", reason: `Strong, but index funds / ETFs are ${level("", pct, config.fit.passiveMaxPct, "no new money for now").trim()}. ${r.graded.reason}` };
  }
  const amcs = overAmcs(kept, now, config, room, result.held), amcMax = amcLimit(kept, config, result.held);
  if (amcs.has(r.scheme?.amc)) return { ruleId: "fit-amc-limit", reason: `Strong, but ${r.scheme.amc} funds are ${level("", amcs.get(r.scheme.amc), amcMax, "no new money to this fund house for now").trim()} for one fund house. ${r.graded.reason}` };
  const theme = themes.find((t) => t.test(r) && full(share(kept, t.test), t.limit));
  if (theme) return { ruleId: "fit-theme-limit", reason: `Strong, but ${theme.label} are ${level("", share(kept, theme.test), theme.limit, "no new money for now").trim()}. ${r.graded.reason}` };
  // The mix: no new money into an equity fund that would push the segment it mostly invests in further up, when that
  // segment is already at (or within 3% of) its share — that is, the fund holds more of it than the portfolio does. A
  // Flexi Cap fund that lowers a large-heavy portfolio's large share, or a Mid Cap fund with some small caps, still
  // takes money. Hybrid funds are not held back by the mix: most of their money is not in these stocks.
  if (r.cap && split && basket && assetOf(r) === "equity") {
    const main = dominant(r.cap);
    // v2.6 (owner): softer — new money is held back only when the segment is ABOVE its share (SIPs and new money then
    // bring the weight down over time); within 3% below it the fund still takes new money.
    // Never sold and bought in one review: a segment being brought down now (mixBefore) takes no new money either.
    const seg = (split[main] > basket[main] + config.fit.mixHoldAbovePp + EPSILON || result.mixBefore?.[main]) && r.cap[main] > split[main] + EPSILON ? main : null;
    if (seg) {
      const target = basket[seg];
      const where = "above";
      return { ruleId: "fit-mix-limit", reason: `Strong, but ${seg} caps are already ${split[seg].toFixed(0)}% of your equity, ${where} the ${target}% your ${basket.label} mix suggests, and ${r.cap[seg].toFixed(0)}% of this fund is in ${seg} caps — it is held; new money goes first to the segments below their share. ${r.graded.reason}` };
    }
  }
  return null;
}

/** Step 6: an INVEST that a limit stops, or a fund being cut. Returns whether anything changed. */
function noNewMoney(rows, result, config) {
  let changed = false;
  for (const r of rows) {
    // A limit sold a fund that led its exposure: the walk runs without it, so nothing points at it.
    if (r.exitedInvest) {
      r.blocker = { ruleId: "fit-limit-held", reason: `Strong, but a portfolio limit applies to this fund — no new money. ${r.graded.reason}` };
      changed = true;
      continue;
    }
    if (!r.invest || r.fundSell || r.pin) continue;
    if (r.trimTo !== null) {
      r.blocker = { ruleId: "fit-trimmed", reason: `Strong, but being reduced to its limit — no new money. ${r.graded.reason}` };
      changed = true;
      continue;
    }
    const hold = limitHold(r, result, config);
    if (hold) { r.blocker = hold; changed = true; }
  }
  return changed;
}

/**
 * v2.5: a "no new money" reason written in an earlier pass is rewritten from the FINAL result, so the figure it gives is
 * the one after this review's sales. If that limit no longer applies, the fund still takes no new money this review (the
 * result must stay stable), and the reason says so plainly.
 */
function refreshBlockers(rows, result, config) {
  const held = (r) => ({ ruleId: "fit-limit-held", reason: `Strong, but held in this review while the portfolio is brought within its limits — no new money for now. ${r.graded.reason}` });
  for (const r of rows) {
    if (!["fit-amc-limit", "fit-theme-limit", "fit-index-limit", "fit-mix-limit"].includes(r.blocker?.ruleId)) continue;
    r.blocker = limitHold(r, result, config) ?? held(r);
  }
}

/** Stage 2 for the whole portfolio. Runs until no limit takes away an INVEST: the result is then stable. */
export function decidePortfolio(rows, { totalRupees, asOf, profile, picks = {} }, overlapOf, config) {
  const f = config.fit;
  const count0 = countFunds(rows);
  const { range } = diversificationStatus({ numFunds: count0, portfolioValue: totalRupees });
  // v2.5 sell buffer: sellBufferPct of the portfolio, but never more than sellBufferMaxRupees left above a limit.
  const sellBuf = totalRupees > 0 ? Math.min(f.sellBufferPct, (f.sellBufferMaxRupees / totalRupees) * 100) : f.sellBufferPct;
  const ctx = { count0, totalRupees, range, smallPct: (100 / range.max) * f.smallShareOfAverage, passiveMax: range.max <= f.smallPortfolioIdealMax ? f.passiveMaxFundsSmall : f.passiveMaxFunds, asOf, basket: capBasket(profile, config), sellBuf };
  rankFunds(rows, overlapOf, config);
  let result;
  for (let pass = 0; pass <= rows.length; pass++) {
    for (const r of rows) Object.assign(r, { invest: false, exitedInvest: false, behind: null, fundSell: null, fitExit: null, trimTo: null, trimFacts: null });
    fundAgainstFund(rows, overlapOf, config);
    markHeldOverlaps(rows, overlapOf, config);
    result = applyLimits(rows, ctx, config);
    if (!noNewMoney(rows, result, config)) break;
  }
  refreshBlockers(rows, result, config);
  const passive0 = rows.filter(isEquityPassive).length;
  const routes = routeMoney(rows, result, ctx.basket, config, picks);
  return { ...result, routes, ctx, count0, passive0, picks, fundsAfter: countFunds(result.kept) };
}

const RECOMMENDED = "the Prosperr Recommended Portfolio";

/**
 * v2.2: where the money from every sale goes — one plan for the whole portfolio, made after the limits are applied.
 * A fund takes money only up to its own limits (its fund house, its theme or index group, and v2.6 the Large / Mid /
 * Small mix: no segment is filled above its share), so no sale pushes another fund over a limit. In order:
 *   1. a fund that gave way to a stronger fund that takes new money → that fund
 *   2. gold / silver or overseas → the fund of the same kind kept, up to its group's limit (gold stays gold)
 *   3. a small holding → the Invest fund of its own category
 *   4. the rest → the Invest funds on the same side (equity money to equity, debt to debt): equity a step at a time to
 *      the fund that best fills the gap to the Large / Mid / Small basket, debt to the debt fund furthest below the
 *      others; sectoral / gold / overseas Invest funds take only their own group's money
 *   5. what no fund can take → the Prosperr Recommended Portfolio, or (v2.6) when every fund of its kind was weak, the
 *      best fund of that category (categoryPicks)
 * Returns Map(row → [{ row | null (not held), name? (a suggested fund), pct (of the portfolio) }]).
 */
function routeMoney(rows, plan, basket, config, picks = {}) {
  const { kept, now, themes } = plan;
  const amcMax = amcLimit(kept, config, plan.held);
  const added = new Map();
  const level = (r) => now(r) + (added.get(r) ?? 0);
  const groupLevel = (test) => kept.filter(test).reduce((t, r) => t + level(r), 0);
  const room = (h) => {
    let x = Infinity;   // v2.6: no one-fund limit — only the group limits and the fund house
    if (isEquityPassive(h)) x = Math.min(x, config.fit.passiveMaxPct - groupLevel(isEquityPassive));
    for (const g of themes) if (g.test(h)) x = Math.min(x, g.limit - groupLevel(g.test));
    if (h.scheme?.amc) x = Math.min(x, amcMax - groupLevel((r) => r.scheme?.amc === h.scheme.amc));
    // v2.6: the money never lifts a Large / Mid / Small segment above the client's mix. Adding y to a fund with a share
    // c of a segment moves that segment from A / E to (A + y·c) / (E + y): at most (t·E − A) / (c − t) when c > t.
    if (h.cap && basket) {
      const capped = kept.filter((r) => r.cap), E = capped.reduce((t, r) => t + level(r), 0);
      for (const seg of ["large", "mid", "small"]) {
        const c = h.cap[seg] / 100, t = basket[seg] / 100;
        if (c <= t || E <= 0) continue;
        const A = capped.reduce((sum, r) => sum + (level(r) * r.cap[seg]) / 100, 0);
        x = Math.min(x, (t * E - A) / (c - t));
      }
    }
    return Math.max(0, x);
  };
  // The equity split with the money routed so far, and how much a fund's holdings fill the segments below the basket.
  const split = () => {
    const sum = { large: 0, mid: 0, small: 0 };
    for (const r of kept) if (r.cap) for (const k of Object.keys(sum)) sum[k] += (level(r) * r.cap[k]) / 100;
    const total = sum.large + sum.mid + sum.small;
    return total > 0 ? Object.fromEntries(Object.keys(sum).map((k) => [k, (sum[k] / total) * 100])) : null;
  };
  const fills = (h, s) => (h.cap && s ? Object.keys(s).reduce((t, k) => t + Math.max(0, basket[k] - s[k]) * h.cap[k], 0) : 0);
  const byGap = (open) => { const s = split(); return open.sort((a, b) => fills(b, s) - fills(a, s) || stronger(b, a))[0]; };
  const lowest = (open) => open.sort((a, b) => level(a) - level(b) || stronger(b, a))[0];

  const routes = new Map();
  const send = (row, to, pct, name = null) => {
    const list = routes.get(row) ?? [];
    const entry = list.find((x) => x.row === to && (x.name ?? null) === name);
    if (entry) entry.pct += pct; else list.push({ row: to, pct, ...(name ? { name } : {}) });
    routes.set(row, list);
    if (to) added.set(to, (added.get(to) ?? 0) + pct);
  };
  const STEP = 0.25;   // % of the portfolio placed at a time, so the gap is re-read as the money arrives
  const pour = (row, amount, homes, pick) => {
    let left = amount;
    while (left > EPSILON) {
      const open = homes.filter((h) => room(h) > EPSILON);
      if (!open.length) break;
      const h = pick(open);
      const take = Math.min(left, room(h), STEP);
      send(row, h, take);
      left -= take;
    }
    return left;
  };

  const trimmed = (r) => r.trimTo !== null && r.trimTo !== undefined;
  const leaving = (r) => (kept.includes(r) ? (trimmed(r) ? r.weightPct - r.trimTo : 0) : r.weightPct);
  const left = new Map(rows.map((r) => [r, leaving(r)]).filter(([, x]) => x > EPSILON));
  const invest = kept.filter((r) => r.invest);
  const step = (homesOf, pick) => {
    for (const [row, amount] of left) {
      const homes = homesOf(row);
      if (homes.length && amount > EPSILON) left.set(row, pour(row, amount, homes, pick));
    }
  };
  step((row) => (row.behind?.lead.invest && invest.includes(row.behind.lead) ? [row.behind.lead] : []), lowest);
  // Gold stays gold; overseas stays overseas — wherever AMFI files it (overseas FoF, an S&P 500 / Nasdaq index fund…).
  const abroad = themes.find((t) => t.id === "overseas").test;
  // v2.6 (owner): debt money stays in debt — into the debt / arbitrage funds kept, the one furthest below the others first
  // (a transfer within debt, not new money; debt funds take no new money).
  step((row) => (isDefensive(row) ? kept.filter((o) => o !== row && isDefensive(o) && !trimmed(o)) : []), lowest);
  step((row) => (row.graded.engine === "commodity"
    ? kept.filter((o) => o !== row && o.graded.engine === "commodity" && !trimmed(o))
    // …only into an overseas fund held for its role (an overseas FoF, as gold for gold) or one marked Invest: an overseas
    // fund on Hold for its own record takes no new money.
    : abroad(row) ? kept.filter((o) => o !== row && abroad(o) && !trimmed(o) && (o.invest || o.graded.engine === "overseas")) : []), lowest);
  step((row) => (row.fitExit?.limit === "small"
    ? invest.filter((o) => o.scheme && row.scheme && o.scheme.category === row.scheme.category && ACTIVE_ENGINES.includes(o.graded.engine) && ACTIVE_ENGINES.includes(row.graded.engine)) : []), byGap);
  for (const [row, amount] of left) {
    if (amount <= EPSILON) continue;
    const side = isDefensive(row);
    const satellite = (h) => themes.some((t) => t.test(h) && !t.test(row));
    const homes = invest.filter((h) => isDefensive(h) === side && !satellite(h));
    const rest = pour(row, amount, homes, side ? lowest : byGap);
    const suggested = plan.allWeak?.includes(kindOf(row)) ? picks[kindOf(row)] : null;   // only when every fund of the kind was weak
    if (rest > EPSILON) send(row, null, rest, suggested ? shortFundName(suggested.name, suggested.plan) : null);
  }
  return routes;
}

/** One part of where the money goes: a fund held, a suggested fund (v2.6), or the Recommended Portfolio. */
const partLabel = (p) => (p.row ? fundLabel(p.row) : p.name ?? RECOMMENDED);

/** Where a fund's money goes, in words: one fund, or each part as a share of the money. */
function moveText(parts) {
  const total = parts.reduce((t, p) => t + p.pct, 0);
  const named = [...parts].sort((a, b) => (!a.row - !b.row) || b.pct - a.pct);
  if (named.length === 1) return partLabel(named[0]);
  const words = named.map((p) => `${partLabel(p)} (about ${Math.max(1, Math.round((p.pct / total) * 100))}%)`);
  return `${words.slice(0, -1).join(", ")} and ${words.at(-1)}`;
}

/** Two funds that share their stocks with neither one leading: the weaker is first in line in a consolidation. */
function markHeldOverlaps(rows, overlapOf, config) {
  for (const r of rows) { r.overlapWith = null; r.overlapPct = null; }
  const held = rows.filter((r) => r.scheme && r.graded.engine === "equity" && !r.behind && !r.invest).sort((a, b) => stronger(b, a));
  held.forEach((r, i) => {
    r.overlapWith = rows.filter((o) => o.invest).concat(held.slice(0, i)).find((o) => sameExposure(r, o, overlapOf, config)?.kind === "stocks") ?? null;
    if (r.overlapWith) r.overlapPct = overlapOf(r, r.overlapWith);
  });
}

/**
 * Where the money from a sale goes (routeMoney): the text and the parts. A fund whose units cannot be sold now (the
 * ELSS lock-in) has no money to route: it is pointed at the Invest funds of its side, for when it can be sold.
 */
function destination(row, rows, plan) {
  const parts = plan.routes?.get(row);
  if (parts?.length) {
    const total = parts.reduce((t, p) => t + p.pct, 0);
    return { text: moveText(parts), split: parts.map((p) => ({ to: partLabel(p), pct: p.pct, share: p.pct / total })) };
  }
  if (row.behind?.lead.invest) return { text: fundLabel(row.behind.lead), split: null };
  const homes = rows.filter((r) => r.invest && isDefensive(r) === isDefensive(row));
  return { text: homes.length === 1 ? fundLabel(homes[0]) : homes.length ? "the funds marked Invest" : RECOMMENDED, split: null };
}

function limitText(facts, count0, range, passive0, passiveMax) {
  switch (facts.limit) {
    case "count": return `the portfolio holds ${count0} funds where ${range.min}–${range.max} suit its size`;
    case "passive-poor": return "every index fund / ETF held trails its index by more than the tracking limit";
    case "debt-count": return `it holds ${facts.funds} debt and arbitrage funds where ${facts.max} ${facts.max === 1 ? "is" : "are"} enough`;
    case "debt-equal": return `the ${facts.funds} debt and arbitrage funds kept should be equal, at ${facts.limitPct.toFixed(1)}% each`;
    case "mix": return `${facts.seg} caps are ${facts.groupPct.toFixed(0)}% of the equity, more than 3 points above the ${facts.limitPct}% of the ${facts.mix} mix`;
    case "passive-count": return `it holds ${passive0} index funds / ETFs where ${passiveMax} are enough`;
    case "count-phase": return `the portfolio holds ${facts.funds} funds where ${facts.min}–${facts.max} suit its size; half of this fund is sold now and the rest at the next review`;
    case "overseas-count": return `it holds ${facts.funds} overseas funds where ${facts.max} are enough`;
    case "passive": return `index funds / ETFs are ${facts.groupPct.toFixed(1)}% of the portfolio (limit ${facts.limitPct}%)`;
    case "amc": return `one fund house, ${facts.amc}, is ${facts.groupPct.toFixed(1)}% of the portfolio (limit ${facts.limitPct.toFixed(0)}%)`;
    case "advisor": return "set to Sell by the advisor";
    case "advisor-partial": return `set to Partial sell by the advisor (${facts.sellPct}% of the fund)`;
    default: return `${facts.label} are ${facts.groupPct.toFixed(1)}% of the portfolio (limit ${facts.limitPct}%)`;
  }
}

/** A fund's final call (§6), before the per-folio ELSS check. The one place status, rule and reason are written. */
export function fundCall(fund, rows, plan, config) {
  const { graded, behind } = fund;
  const { ctx, count0, passive0 } = plan;
  const { range, passiveMax } = ctx;
  const { text: to, split: moveSplit } = destination(fund, rows, plan);
  // The advisor's call (overrides) stands; the logic's own view is kept in the reason.
  // v2.6 (owner): the advisor's call comes with a reason written for that call, from the fund's own numbers and its place
  // in the portfolio (advisor-reasons.js) — shown on the screen and printed in the report (advisorText).
  const said = (choice, trim = null) => advisorReason({ choice, fund, plan: { ...plan, rows, basket: ctx.basket }, to, trim, totalRupees: ctx.totalRupees });
  if (fund.pin === "sell") {
    const advisorText = said("sell");
    return { status: "sell", ruleId: "advisor-sell", move: to, moveSplit, advisorText, reason: `Set to Sell by the advisor. ${advisorText} On its own: ${graded.reason}` };
  }
  if (fund.pin === "partial") {
    const cut = fund.weightPct - fund.trimTo;
    const trim = { fromPct: fund.weightPct, toPct: fund.trimTo, cutPct: cut, limit: "advisor-partial" };
    const advisorText = said("partial", trim);
    return { status: "sell", ruleId: "advisor-partial", move: to, moveSplit, trim, advisorText,
      reason: `Set to Partial sell by the advisor (${fund.pinSellPct}% of this fund). ${advisorText} On its own: ${graded.reason}` };
  }
  if (fund.pin === "hold") { const advisorText = said("hold"); return { status: "hold", ruleId: "advisor-hold", advisorText, reason: `Set to Hold by the advisor. ${advisorText} On its own: ${graded.reason}` }; }
  if (fund.pin === "invest") { const advisorText = said("invest"); return { status: "invest", ruleId: "advisor-invest", advisorText, reason: `Set to Invest by the advisor. ${advisorText} On its own: ${graded.reason}` }; }
  if (fund.fitExit?.limit === "small") {
    // v2.2: a clean-up, not a view on the fund — said plainly when the fund's own record is good.
    const good = graded.grade === "STRONG" ? " The fund's own record is good: this exit only consolidates the portfolio and is not a view on the fund." : "";
    const held = fund.fitExit.many ? `, and with more than ${config.fit.cleanupManyFunds} funds held only a strong fund this small is kept` : "";
    return { status: "sell", ruleId: "fit-small", move: to, moveSplit,
      reason: `Portfolio clean-up — at ${fund.weightPct.toFixed(1)}% of the portfolio this holding is at or below ${fund.fitExit.limitPct}%, too small to make a difference to the portfolio${held}; exit and consolidate the money into ${to}.${good} On its own: ${graded.reason}` };
  }
  if (fund.fitExit) {
    const facts = fund.fitExit, why = [];
    if (facts.small) why.push(`a small holding (${fund.weightPct.toFixed(1)}% of the portfolio)`);
    if (facts.dup) why.push(`${fundLabel(facts.sameIndexAs ?? behind.lead)} already covers the same ${facts.sameIndexAs ? "index" : behind.kind}`);
    else if (facts.overlapped) why.push(`it shares its stocks with ${fundLabel(fund.overlapWith)}, the stronger of the two`);
    if (facts.heavy) why.push(`${facts.heavy} caps are above this portfolio's ${ctx.basket.label} reference mix`);
    if (facts.amc) why.push(`${fund.scheme.amc} is above ${amcLimit(plan.kept, config, plan.held).toFixed(0)}% of the portfolio`);
    // Another fund still held gives the same gold / silver / overseas exposure.
    const same = ["commodity", "overseas"].includes(graded.engine) ? plan.kept.find((o) => o !== fund && o.graded.engine === graded.engine) : null;
    if (same) why.push(`${fundLabel(same)} already gives the ${graded.engine === "commodity" ? "gold / silver" : "overseas"} exposure`);
    if (!why.length && facts.limit === "passive-count") why.push("the index funds kept track their indices more closely");
    if (!why.length && facts.limit === "overseas-count") why.push("the overseas funds kept rank higher");
    if (!why.length && facts.limit === "debt-count") why.push("the debt and arbitrage funds kept rank higher");
    if (!why.length) {
      const measured = isNum(graded.excess?.e3) || isNum(graded.benchmarkExcess?.b3);
      why.push(measured ? "among the weakest of the funds held" : `not compared with peers (${fund.weightPct.toFixed(1)}% of the portfolio), so it is the easiest to do without`);
    }
    return { status: "sell", ruleId: "fit-exit", move: to, moveSplit,
      reason: `Portfolio fit — ${limitText(facts, count0, range, passive0, passiveMax)}. This fund: ${why.join("; ")} — exit and move the money to ${to}. On its own: ${graded.reason}` };
  }
  if (fund.fundSell === "weakest-in-category") {
    return { status: "sell", ruleId: "weakest-in-category", move: to, moveSplit, stage: "fund",
      reason: `Same category as ${fundLabel(behind.lead)}, and clearly behind both its category median and its benchmark, with no strength to set against that — consolidate into ${to}.` };
  }
  if (fund.fundSell === "overlap-weaker") {
    const { aWins, bWins, n } = compareFunds(behind.lead, fund);
    return { status: "sell", ruleId: "overlap-weaker", move: to, moveSplit,
      reason: `${Math.round(behind.overlap)}% of its equity holdings are the same stocks as ${fundLabel(behind.lead)}, which takes the new money and is better on ${Math.max(aWins, bWins)} of ${n} measures — consolidate into ${to}.` };
  }
  if (graded.grade === "WEAK") {
    // v2.6 (owner): every fund of this kind is weak — all are sold, and the best fund of the category is suggested.
    const kind = kindOf(fund);
    if (kind && plan.allWeak?.includes(kind)) {
      const n = rows.filter((r) => kindOf(r) === kind).length;
      const pick = plan.picks?.[kind];
      return { status: "sell", ruleId: graded.ruleId, move: to, moveSplit,
        reason: `${n === 1 ? `Your only ${KIND_WORD[kind]} fund is` : `All ${n} ${KIND_WORD[kind]} funds you hold are`} weak in ${n === 1 ? "its" : "their"} categor${n === 1 ? "y" : "ies"} — sell and invest in ${pick ? `${shortFundName(pick.name, pick.plan)}, the best fund of the ${pick.category} category we track` : RECOMMENDED}. ${graded.reason}` };
    }
    return { status: "sell", ruleId: graded.ruleId, reason: graded.reason, move: to, moveSplit };
  }
  if (fund.trimTo !== null && fund.trimTo !== undefined) {
    const cut = fund.weightPct - fund.trimTo;
    const why = fund.trimFacts.map((facts) => limitText(facts, count0, range, passive0, passiveMax)).join("; ");
    return { status: "sell", ruleId: "fit-trim", move: to, moveSplit, trim: { fromPct: fund.weightPct, toPct: fund.trimTo, cutPct: cut, limit: fund.trimFacts[0]?.limit ?? null },
      reason: `Portfolio fit — ${why}. Reduce this fund from ${fund.weightPct.toFixed(1)}% to ${fund.trimTo.toFixed(1)}% of the portfolio and move the money to ${to}; the rest stays invested. On its own: ${graded.reason}` };
  }
  // v2.6: the logic's own plain Invest / Hold also carry client wording (clientText) — its best points, or why it is held.
  if (fund.invest) return { status: "invest", ruleId: graded.ruleId, reason: graded.reason, clientText: said("invest") };
  if (graded.grade === "REVIEW") return { status: "review", ruleId: graded.ruleId, reason: graded.reason };
  if (graded.grade === "STRONG") {
    if (fund.blocker) return { status: "hold", ruleId: fund.blocker.ruleId, reason: fund.blocker.reason };
    if (!behind) return { status: "hold", ruleId: graded.ruleId, reason: graded.reason };
    const lead = fundLabel(behind.lead);
    if (behind.kind === "category") return { status: "hold", ruleId: "strong-not-best", reason: `Strong, but ${lead} ranks higher in the same category. ${graded.reason}` };
    if (behind.kind === "index") return { status: "hold", ruleId: "passive-same-index", reason: `Same index as ${lead}, which ranks higher — new money goes there. ${graded.reason}` };
    return { status: "hold", ruleId: "overlap-strong-weaker", reason: `Strong, but ${Math.round(behind.overlap)}% of its equity holdings are the same stocks as ${lead}, the stronger of the two — new money goes there. ${graded.reason}` };
  }
  const shared = fund.overlapWith ? `${Math.round(fund.overlapPct)}% of its equity holdings are the same stocks as ${fundLabel(fund.overlapWith)}, the stronger of the two, but neither takes new money, so it is held for now. ` : "";
  const clientText = /^young/.test(graded.ruleId ?? "") || fund.overlapWith ? null : said("mixed");
  return { status: "hold", ruleId: graded.ruleId, reason: `${shared}${graded.reason}`, clientText };
}

/** Notes shown with a fund, from the same decision: nothing here sets a call. */
export function fitNotes(fund, rows) {
  const notes = [];
  if (fund.behind && !fund.fundSell && !fund.fitExit && fund.graded.grade !== "WEAK") {
    const lead = fundLabel(fund.behind.lead);
    // Only a lead that takes new money is named as the place for it (a strong ELSS leads but takes none).
    const money = fund.behind.lead.invest ? `new money goes to ${lead}` : `${lead} ranks higher`;
    notes.push(fund.behind.kind === "stocks" ? `Shares ${Math.round(fund.behind.overlap)}% of its stocks with ${lead} — ${money}.`
      : `Same ${fund.behind.kind === "index" ? "index" : "category"} as ${lead} — consider consolidating; ${money}.`);
  }
  for (const other of rows) {
    if (other.behind?.lead === fund && other.behind.kind === "stocks") notes.push(`High overlap (${Math.round(other.behind.overlap)}%) with ${fundLabel(other)} — the two hold largely the same stocks.`);
  }
  return notes;
}

const inr = (rupees) => `₹${Math.round(rupees).toLocaleString("en-IN")}`;

/** What a fund's call means for the fund it gave way to, as figures, for the "why this fund" comparison. */
export function comparison(fund) {
  const other = fund.behind?.lead ?? fund.overlapWith ?? null;
  if (!other) return null;
  const line = (label, read, show) => {
    const a = read(fund), b = read(other);
    return isNum(a) && isNum(b) ? { label, fund: show(a), other: show(b), otherBetter: b > a } : null;
  };
  const pct = (x) => `${x < 0 ? "−" : ""}${Math.abs(x).toFixed(1)}%`;
  return { otherName: fundLabel(other), rows: [
    line("3Y vs category", (r) => r.graded.excess?.e3, pp), line("5Y vs category", (r) => r.graded.excess?.e5, pp),
    line("3Y vs benchmark", (r) => r.graded.benchmarkExcess?.b3, pp), line("5Y vs benchmark", (r) => r.graded.benchmarkExcess?.b5, pp),
    line("Consistency", (r) => r.stats?.consistency, (x) => `${Math.round(x)}%`), line("Sharpe (3Y)", (r) => r.stats?.sharpe3y, (x) => x.toFixed(2)),
    line("Deepest fall (3Y)", (r) => r.stats?.maxDrawdown3y, pct),
  ].filter(Boolean) };
}

/**
 * Suggestion Box (§5.3), client wording. It reads the same decision as the calls and says only what was done,
 * so a line can never promise an exit that no fund carries.
 * v2.5: every point is { id, group, title, text, items? } — group "action" (what to do now), "balance" (limits and
 * the portfolio's mix) or "info" (good to know); items: one line per fund where a list reads better than a sentence.
 */
export function suggestionBox(rows, plan, { totalRupees, pick, overlapOf }, config) {
  const out = [];
  const add = (group, id, title, text, items = null) => out.push({ id, group, title, text, ...(items?.length ? { items } : {}) });
  const { ctx, count0, passive0, kept, fundsAfter, split, now, share, themes } = plan;
  const { range, passiveMax, sellBuf } = ctx;
  const room = config.fit.investRoomPct;
  const buf = `${sellBuf.toFixed(sellBuf < 1 ? 1 : 0)}%`;
  const rupees = (pct) => inr((totalRupees * pct) / 100);
  const fundsWord = (n) => `${n} fund${n === 1 ? "" : "s"}`;
  const cap1 = (text) => `${text[0].toUpperCase()}${text.slice(1)}`;
  const sold = rows.filter((r) => !kept.includes(r));

  // ---- What we recommend doing ----
  if (count0 > range.max) {
    const soldPct = sold.reduce((s, r) => s + r.weightPct, 0);
    const done = sold.length
      ? `This review exits ${fundsWord(sold.length)} (${soldPct.toFixed(1)}% of the portfolio), bringing it to ${fundsAfter}.`
      : "No fund can be exited in this review without losing an exposure the portfolio needs.";
    const rest = fundsAfter <= range.max ? ""
      : plan.staged ? ` The rest is consolidated over the next reviews: each review exits at most a third of your funds (and ${config.fit.reviewSellMaxPct}% of the portfolio) only to tidy it.`
        : " The others stay for now — they take new money, are the only fund of their kind, or have units in the ELSS lock-in.";
    add("action", "count", "Fewer, stronger funds", `You hold ${count0} funds; ${range.min}–${range.max} are enough for a portfolio of this size. ${done}${rest}`);
  }
  // v2.2: the small holdings exited to tidy the portfolio, whatever their record.
  const smalls = rows.filter((r) => r.fitExit?.limit === "small");
  if (smalls.length) {
    // v2.6: the size rule depends on how many funds are held; each line says where that fund's money goes — the Invest
    // fund of the same category first.
    const pct = smalls.reduce((t, r) => t + r.weightPct, 0);
    const { limitPct, many } = smalls[0].fitExit;
    const rule = many
      ? `You hold more than ${config.fit.cleanupManyFunds} funds, so holdings of ${limitPct}% or less are cleaned up unless the fund itself is strong.`
      : `Holdings of ${limitPct}% or less barely move your results, so they are cleaned up — even where the fund itself has done well.`;
    add("action", "small", "Clean up small holdings",
      `${rule}${plan.smallStaged ? " This review covers the smallest; the others follow at the next review." : ""} Exit ${smalls.length === 1 ? "this fund" : `these ${smalls.length} funds`} (${pct.toFixed(1)}% of the portfolio, about ${rupees(pct)}${smalls.length === 1 ? "" : " together"}) and add the money to a fund of the same category marked Invest, or to your other Invest funds where there is none:`,
      smalls.map((r) => `${fundLabel(r)} — ${r.weightPct.toFixed(1)}% (about ${rupees(r.weightPct)}) → ${destination(r, rows, plan).text}`));
  }
  const trims = rows.filter((x) => x.trimTo !== null && x.trimTo !== undefined && !x.fitExit);
  if (trims.length) {
    const byLimit = trims.some((r) => r.pin !== "partial");
    add("action", "trim", "Partial exits", `${trims.length === 1 ? "This fund stays" : "These funds stay"} in the portfolio${byLimit ? ` — a fund above a limit by more than the ${buf} margin is brought back to the limit` : ""}. Sell only the part shown; the rest stays invested.`,
      trims.map((r) => `${fundLabel(r)}: from ${r.weightPct.toFixed(1)}% to ${r.trimTo.toFixed(1)}% — sell about ${rupees(r.weightPct - r.trimTo)}; ${limitText(r.trimFacts[0], count0, range, passive0, passiveMax)}`));
  }
  if (plan.passiveAllPoor) {
    const amount = (totalRupees * config.fit.passiveSuggestPct) / 100;
    add("action", "passive", "Index funds / ETFs", `Every index fund / ETF you hold trails its index by more than we accept, so we recommend exiting them${pick ? ` and placing about ${inr(amount)} (${config.fit.passiveSuggestPct}% of the portfolio) in ${pick.name}, which has tracked ${pick.index} most closely over 1, 3 and 5 years` : ""}.`);
  } else if (passive0 > passiveMax && rows.some((r) => r.fitExit?.limit === "passive-count")) {
    add("action", "passive", "Index funds / ETFs", `You hold ${passive0} index funds / ETFs; ${passiveMax} are enough. We keep the ${passiveMax} that track their index best and exit the others.`);
  } else if (passive0 > passiveMax) {
    add("info", "passive", "Index funds / ETFs", `You hold ${passive0} index funds / ETFs, more than the ${passiveMax} needed; the others cannot be exited in this review.`);
  }
  if (rows.some((r) => r.fitExit?.limit === "overseas-count")) {
    const { funds, max } = rows.find((r) => r.fitExit?.limit === "overseas-count").fitExit;
    add("action", "overseas-count", "Overseas funds", `You hold ${funds} overseas funds; ${max} are enough. We keep the ${max} that rank highest and move the others into them, so the money stays overseas.`);
  }
  if (rows.some((r) => r.fitExit?.limit === "debt-count")) {
    const max = rows.find((r) => r.fitExit?.limit === "debt-count").fitExit.max;
    add("action", "debt", "Debt funds", `Your debt and arbitrage money is brought together into ${max === 1 ? "one fund, the strongest you hold" : `${max} funds, the strongest you hold`}; it stays in debt wherever a debt fund can take it.`);
  }
  // The equal share among the debt funds still held at the end (the fund-count step may have exited one after the debt step).
  const debtKept = kept.filter(isDefensive);
  const debtEqual = debtKept.length > 1 ? debtKept.reduce((t, r) => t + now(r), 0) / debtKept.length : null;
  if (plan.debtTarget !== null && debtKept.length > 1 && rows.some((r) => r.invest && isDefensive(r)) && debtKept.some((r) => now(r) < plan.debtTarget - config.fit.minTrimPct)) {
    add("action", "debt", "Debt funds", `The debt and arbitrage funds you keep are brought towards an equal share of about ${plan.debtTarget.toFixed(1)}% each, using the money from the debt sales.`);
  }
  if (debtEqual !== null && !rows.some((r) => r.invest && isDefensive(r)) && debtKept.some((r) => now(r) > debtEqual + config.fit.minTrimPct)) {
    add("info", "debt", "Debt funds", `Your debt and arbitrage funds would ideally be equal, at about ${debtEqual.toFixed(1)}% each; nothing is changed now because none of them is taking new money.`);
  }
  // v2.6 (owner): every fund of a kind is weak — all are sold, and the best fund of that category is suggested.
  for (const kind of plan.allWeak ?? []) {
    const weak = rows.filter((r) => kindOf(r) === kind);
    const pct = weak.reduce((t, r) => t + r.weightPct, 0);
    const pick = plan.picks?.[kind];
    add("action", `weak-${kind}`, `${cap1(KIND_WORD[kind])} funds`,
      `${weak.length === 1 ? `Your only ${KIND_WORD[kind]} fund is` : `All ${weak.length} ${KIND_WORD[kind]} funds you hold are`} weak in ${weak.length === 1 ? "its category" : "their categories"}, so we recommend selling ${weak.length === 1 ? "it" : "them"} (about ${rupees(pct)}) and investing in ${pick ? `${shortFundName(pick.name, pick.plan)} — the best fund of the ${pick.category} category we track (3Y ${pick.r3y.toFixed(1)}% a year${isNum(pick.r5y) ? `, 5Y ${pick.r5y.toFixed(1)}%` : ""})` : `a strong ${KIND_WORD[kind]} fund through ${RECOMMENDED}`}.`);
  }
  const merged = rows.filter((x) => x.behind?.kind === "stocks" && kept.includes(x) === false);
  if (merged.length) {
    add("action", "overlap", "Overlapping funds merged", merged.length === 1
      ? `${fundLabel(merged[0])} and ${fundLabel(merged[0].behind.lead)} hold ${Math.round(merged[0].behind.overlap)}% of the same stocks, so the first is merged into the second.`
      : "These funds largely hold the same stocks as a stronger fund you keep, so each is merged into it:",
    merged.length > 1 ? merged.map((r) => `${fundLabel(r)} → ${fundLabel(r.behind.lead)} (${Math.round(r.behind.overlap)}% the same stocks)`) : null);
  }
  // v2.2: where all the money from this review's sales goes, after every limit — each fund only up to its room.
  const into = new Map();
  for (const parts of plan.routes?.values() ?? []) for (const p of parts) into.set(partLabel(p), (into.get(partLabel(p)) ?? 0) + p.pct);
  if (into.size) {
    const total = [...into.values()].reduce((t, x) => t + x, 0);
    const named = [...into].sort(([a, x], [b, y]) => ((a === RECOMMENDED) - (b === RECOMMENDED)) || y - x)
      .map(([label, pct]) => `${cap1(label)} — about ${rupees(pct)} (${pct.toFixed(1)}% of the portfolio)`);
    add("action", "proceeds", "Where the money goes", `The sales above release about ${rupees(total)}. It is reinvested as below, with no fund taken above its limit:`, named);
  }

  // ---- Limits and the portfolio's balance ----
  if (fundsAfter < range.min) {
    add("balance", "count", "Diversification", fundsAfter < count0
      ? `After these changes you hold ${fundsWord(fundsAfter)}; a portfolio of this size is best spread over ${range.min}–${range.max}. We recommend reinvesting the proceeds through the Prosperr Recommended Portfolio to restore diversification.`
      : `You hold ${fundsWord(count0)}; a portfolio of this size is best spread over ${range.min}–${range.max}. We recommend directing new investments to the Prosperr Recommended Portfolio to build diversification.`);
  }
  // One sentence for a group against its limit: brought down, just above (inside the sell buffer: nothing sold), or close
  // to it (inside the invest room: no new money). null when it is above even with the buffer (the caller says why).
  const limitLine = (label, before, after, limit, why) => {
    const what = cap1(label);
    if (before && after <= limit + EPSILON) return `${what} were ${before.toFixed(1)}% of the portfolio, above the ${limit}% ${why}; they are brought down to ${after.toFixed(1)}%, keeping more in the stronger fund.`;
    if (after > limit + EPSILON && after < limit + sellBuf - EPSILON) return `${what} are ${after.toFixed(1)}% of the portfolio, just above the ${limit}% ${why}. The excess is small (under ${buf}), so nothing is sold — but no new money goes into them.`;
    if (after > limit + EPSILON) return null;
    if (after > limit - room + EPSILON) return `${what} are ${after.toFixed(1)}% of the portfolio, close to the ${limit}% ${why} — no new money into them for now.`;
    return null;
  };
  // Why a group stays above its limit after this review (v2.6): a strong fund is held rather than sold; a fund awaiting
  // the advisor's review is not reduced automatically; units in the ELSS lock-in cannot be sold yet.
  const staysWhy = (test) => {
    const members = kept.filter(test);
    const strong = members.filter((r) => r.graded.grade === "STRONG" && !r.pin);
    const review = members.filter((r) => r.graded.grade === "REVIEW");
    if (strong.length) return `${strong.map(fundLabel).join(", ")} ${strong.length > 1 ? "are strong funds, so they are" : "is a strong fund, so it is"} held rather than sold — new money goes to other funds until this comes back within the limit`;
    if (review.length) return `${review.map(fundLabel).join(", ")} ${review.length > 1 ? "need" : "needs"} your review, so ${review.length > 1 ? "they are" : "it is"} not reduced automatically — no new money into them`;
    return "these units cannot be sold in this review — no new money into them";
  };
  // v2.6: one fund house at most 50%. Brought down (the extra sold, see Partial exits), just above (inside the sell
  // buffer: nothing sold), or close to it (no new money).
  {
    const limit = amcLimit(kept, config, plan.held);
    const houses = new Set([...Object.keys(plan.amcBefore ?? {}), ...overAmcs(kept, now, config, room, plan.held).keys()]);
    for (const amc of houses) {
      const after = share(kept, (r) => r.scheme?.amc === amc), before = plan.amcBefore?.[amc];
      const text = before && after <= limit + EPSILON
        ? `${before.toFixed(1)}% of the portfolio was with ${amc}, above the ${limit.toFixed(0)}% limit for one fund house. Only the extra is sold (about ${rupees(before - after)}), bringing it to ${after.toFixed(1)}%; the money goes to funds of other fund houses where the portfolio needs it, and no new money goes to ${amc} for now.`
        : after > limit + EPSILON && after < limit + config.fit.minTrimPct - EPSILON && !before
          ? `${after.toFixed(1)}% of the portfolio is with ${amc}, just above the ${limit.toFixed(0)}% limit for one fund house. The excess is under ${config.fit.minTrimPct}% of the portfolio, too small to sell — but no new money goes to ${amc}.`
          : after > limit + EPSILON
            ? `${after.toFixed(1)}% of the portfolio stays with ${amc}, above the ${limit.toFixed(0)}% limit for one fund house: ${staysWhy((r) => r.scheme?.amc === amc)}.`
            : `${after.toFixed(1)}% of the portfolio is with ${amc}, close to the ${limit.toFixed(0)}% limit for one fund house — direct new investments to other fund houses.`;
      add("balance", "amc", "One fund house", text);
    }
  }
  for (const t of themes) {
    const after = share(kept, t.test);
    const line = limitLine(t.label, plan.themeBefore[t.id], after, t.limit, "limit");
    if (line) add("balance", t.id, cap1(t.label), line);
    else if (after > t.limit + EPSILON) add("balance", t.id, cap1(t.label), `${after.toFixed(1)}% of the portfolio stays in ${t.label}, above the ${t.limit}% limit: ${staysWhy(t.test)}.`);
  }
  {
    const after = share(kept, isEquityPassive);
    const limit = config.fit.passiveMaxPct, before = plan.groupBefore?.passive;
    const line = before || after > limit + EPSILON ? limitLine("index funds / ETFs", before, after, limit, "limit") : null;
    if (line) add("balance", "passive-limit", "Index funds / ETFs", line);
    else if (after > limit + EPSILON) add("balance", "passive-limit", "Index funds / ETFs", `${after.toFixed(1)}% of the portfolio stays in index funds / ETFs, above the ${limit}% limit: ${staysWhy(isEquityPassive)}.`);
  }
  if (split) {
    const { basket } = plan.ctx;
    // v2.1: where new money should go first — the segment furthest below the basket (10 points or more), filled through
    // the diversified INVEST fund (not a sector / gold / overseas fund) with most of that segment and room under its limit.
    const [seg, gap] = ["large", "mid", "small"].map((k) => [k, basket[k] - split[k]]).sort((a, b) => b[1] - a[1])[0];
    let next = "";
    if (gap >= 10) {
      const satellite = (r) => themes.some((t) => t.test(r));
      const best = kept.filter((r) => r.invest && !isDefensive(r) && !satellite(r) && r.cap && r.cap[seg] >= 40)
        .sort((a, b) => b.cap[seg] - a.cap[seg])[0];
      next = best
        ? ` ${cap1(seg)} caps are ${gap.toFixed(0)} points short: direct new money and the proceeds first to ${fundLabel(best)}, about ${best.cap[seg].toFixed(0)}% of which is in ${seg} caps.`
        : ` ${cap1(seg)} caps are ${gap.toFixed(0)} points short and no fund you keep fills that gap; add a ${seg} cap fund through the Prosperr Recommended Portfolio.`;
    }
    // v2.6 (owner): the mix is the limit. A segment at or above its share takes no new money; Mid / Small 3 points or more
    // above it are brought back by partly selling the weaker funds of that segment (strong ones are held).
    const over = ["large", "mid", "small"].filter((k) => split[k] > basket[k] + EPSILON || plan.mixBefore?.[k]);
    const overText = over.map((k) => {
      const before = plan.mixBefore?.[k];
      const heldStrong = kept.filter((r) => r.cap && dominant(r.cap) === k && r.graded.grade === "STRONG" && !r.pin && split[k] > basket[k] + EPSILON);
      if (before) return ` ${cap1(k)} caps were ${before.toFixed(0)}% of your equity, more than 3 points above your ${basket[k]}%: the weaker ${k} cap funds are partly sold (see Partial exits)${heldStrong.length ? `; ${heldStrong.map(fundLabel).join(", ")} ${heldStrong.length > 1 ? "are" : "is"} strong, so held rather than sold` : ""}.`;
      return ` ${cap1(k)} caps are above your ${basket[k]}%: funds holding more ${k} caps than your portfolio does take no new money for now${k === "large" ? " (large caps are never sold for the mix)" : ""}.`;
    }).join("");
    add("balance", "cap", "Large / Mid / Small mix", `Your risk profile and horizon suit ${/^[AEIOU]/.test(basket.label) ? "an" : "a"} ${basket.label} mix of Large ${basket.large}% · Mid ${basket.mid}% · Small ${basket.small}%. After these changes your equity is Large ${split.large.toFixed(0)}% · Mid ${split.mid.toFixed(0)}% · Small ${split.small.toFixed(0)}% (before the proceeds are reinvested).${overText}${next}`);
  }
  // v2.6 (owner, 05-Dec-2026): Portfolio gaps against the Moderate model — each part of the portfolio against its target,
  // after this review's changes. New money is suggested only for equity, hybrid and gold / silver (a fund marked Invest);
  // debt and overseas gaps are shown for the advisor to build through the Recommended Portfolio.
  {
    const model = config.fit.model;
    const overseasTest = themes.find((t) => t.id === "overseas").test;
    const bucketOf = (r) => (r.graded.engine === "commodity" ? "goldSilver" : overseasTest(r) ? "overseas" : isDefensive(r) ? "debt"
      : r.graded.engine === "hybrid" ? "hybrid" : assetOf(r) === "equity" || ["equity", "passive", "thematic"].includes(r.graded.engine) ? "equity" : null);
    const LABEL = { equity: "Equity", hybrid: "Hybrid", debt: "Debt", goldSilver: "Gold / silver", overseas: "Overseas" };
    const shareOf = (b) => kept.filter((r) => bucketOf(r) === b).reduce((t, r) => t + now(r), 0);
    const investIn = (b) => kept.filter((r) => r.invest && bucketOf(r) === b && !(b === "equity" && themes.some((t) => t.id === "thematic" && t.test(r))))
      .sort((a, b2) => stronger(b2, a))[0] ?? null;
    const items = [];
    for (const b of Object.keys(model)) {
      const m = model[b], pct = shareOf(b), range = m.min === 0 ? `up to ${m.max}%` : `${m.min}–${m.max}%`;
      if (pct < m.target - config.fit.investRoomPct - EPSILON) {
        const lead = `${LABEL[b]}: ${pct.toFixed(1)}% against ${m.target}% (${range})`;
        const add = `add about ${rupees(m.target - pct)}`;
        // Owner: no new money into debt or overseas — the gap is shown for the advisor to discuss, never as "add ₹…".
        if (b === "debt" || b === "overseas") items.push(`${lead} — below the model; new investments go to equity and hybrid funds, and your advisor will discuss this part with you`);
        else {
          const fund = investIn(b);
          items.push(`${lead} — ${add}${fund ? `, into ${fundLabel(fund)}` : " through the Prosperr Recommended Portfolio"}`);
        }
      } else if (pct > m.max + config.fit.investRoomPct + EPSILON) {
        // Above the range: never a sale for this alone — new money and SIPs bring it back. Far above: say what to do.
        const far = pct > m.max + config.fit.modelFarPp + EPSILON;
        const hybrid = investIn("hybrid");
        const what = b === "equity" ? `direct new money and SIPs to hybrid funds first${hybrid ? ` (${fundLabel(hybrid)})` : ""}${far ? "; your advisor may also suggest moving part of the equity gradually" : ""}`
          : b === "debt" ? `new money goes to equity and hybrid funds${far ? `; your advisor may suggest moving about ${rupees(pct - m.max)} of debt to equity and hybrid funds over the coming reviews` : ""}`
            : "no new money goes here until it is back within the range";
        items.push(`${LABEL[b]}: ${pct.toFixed(1)}% against ${m.target}% (${range}) — above the range; ${what}`);
      }
    }
    if (items.length) add("balance", "gaps", "Portfolio gaps", "Here is how your portfolio compares to its target allocation. Addressing the areas below — through fresh investments and systematic plans — will strengthen overall balance and diversification:", items);
  }
  // v2.3 (owner): the only overseas fund is kept however small, and new money is suggested for it, up to overseasSuggestPct.
  const abroad = themes.find((t) => t.id === "overseas");
  const overseasKept = kept.filter(abroad.test);
  const target = config.fit.overseasSuggestPct;
  if (overseasKept.length === 1 && now(overseasKept[0]) < target - EPSILON) {
    const r = overseasKept[0];
    add("balance", "overseas", "Overseas exposure", `${fundLabel(r)} is your only overseas fund, at ${now(r).toFixed(1)}%. We keep it for international diversification and suggest adding about ${rupees(target - now(r))} of new money to it over time, to bring it to about ${target}% of the portfolio.`);
  }

  // ---- Good to know ----
  for (const r of rows.filter((x) => x.overlapWith && kept.includes(x))) {
    add("info", "overlap", "Overlapping funds", `${fundLabel(r)} and ${fundLabel(r.overlapWith)} hold ${Math.round(overlapOf(r, r.overlapWith))}% of the same stocks — largely the same exposure.`);
  }
  for (const r of rows.filter((x) => x.members.length > 1)) {
    const plans = new Set(r.members.map((m) => m.scheme?.plan));
    add("info", "folios", "Folios", plans.size > 1
      ? `${shortFundName(r.scheme.schemeName)} is held in both its ${[...plans].join(" and ")} plans — consider consolidating into one plan.`
      : `${fundLabel(r)} is held in ${r.members.length} folios — they can be merged into one through the registrar (CAMS / KFintech); no sale is needed.`);
  }
  // In order: what to do, then limits and balance, then good to know.
  const order = { action: 0, balance: 1, info: 2 };
  return out.map((x, i) => [x, i]).sort(([a, i], [b, j]) => order[a.group] - order[b.group] || i - j).map(([x]) => x);
}
