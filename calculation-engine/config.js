/**
 * Calculation Engine configuration — every tunable lives here, never inline.
 *
 * Input: none. Output: frozen constant objects consumed by engine modules.
 * Change policy here; no other engine file should hold a magic number.
 */

export const EXTRACTION = Object.freeze({
  // Items whose baselines differ by less than (fontHeight × this) share a row.
  rowToleranceRatio: 0.5,
  // Adjacent items closer than (fontHeight × this) are merged into one cell.
  cellMergeGapRatio: 0.35,
  // Below this many text items in the whole file we treat it as a scanned PDF.
  minTextItemsForTextLayer: 20,
});

export const DETECTION = Object.freeze({
  // How many pages are scanned to decide the CAS format.
  pagesToScan: 3,
});

// MF_Calculation_Engine.md E1 — NAV lookup: step at most this many calendar days from the target date.
export const NAV_LOOKUP = Object.freeze({ maxStepDays: 10 });

// MF_Calculation_Engine.md E12 — risk analytics.
export const RISK = Object.freeze({
  riskFreeRate: 0.065,      // Rf p.a. (India 91-day T-Bill proxy); monthly = (1 + Rf)^(1/12) − 1
  windowMonths: 36,         // trailing 3 years of monthly returns
  minObservations: 30,      // fewer monthly returns → "—"
});

// MF_Calculation_Engine.md E15.5.9 — portfolio returns and risk from the funds' NAV history.
export const PORTFOLIO_ANALYTICS = Object.freeze({
  // A portfolio figure is shown only when the funds that have NAV data for that period hold at
  // least this share of the portfolio's current value; otherwise "—" (never a figure for a few funds).
  minValueCoverage: 0.8,
  trailingPeriods: Object.freeze([
    Object.freeze({ key: "1Y", period: Object.freeze({ months: 12 }) }),
    Object.freeze({ key: "3Y", period: Object.freeze({ years: 3 }) }),
    Object.freeze({ key: "5Y", period: Object.freeze({ years: 5 }) }),
  ]),
});

// Recommendation_Logic.md — automatic Invest / Hold / Sell pre-selection. Percent / percentage points.
export const RECOMMENDATION = Object.freeze({
  version: "2.6",
  highOverlapPct: 50,        // two active equity funds holding this share of the same stocks = largely the same exposure
  overlapMinMeasures: 4,     // the overlap comparison needs at least this many measures both funds have
  sectorLagPp: 2.0,          // a sector index this far a year behind NIFTY 500 on 3Y and 5Y (and behind on 1Y) = not performing
  sectorImplausiblePp: 40,   // a sector fund's own NAV this far from the market (pp a year) = a break in its history, not a result
  equityGapPp: 1.0,          // T: 3Y and 5Y both this far below the category median = persistent under-performance
  debtGapPp: 0.3,            // T for debt funds (spreads between debt funds are small)
  duplicateGapPp: 0.5,       // a fund behind its category and its benchmark by this much gives way to a stronger fund of its category
  duplicateGapDebtPp: 0.15,  // v2.5: the same for debt / arbitrage (half their 0.3 gap, as 0.5 is half of the equity 1.0)
  benchmarkGapPp: 1.0,       // B: 3Y and 5Y both this far behind the fund's own benchmark = clearly behind it
  passiveTrackingPp: 1.0,    // an index fund / ETF trailing its index by more than this a year (3Y) tracks poorly
  consistencyGood: 65,       // % of rolling 3Y windows at or above the category median
  consistencyWeak: 40,
  debtDrawdownSlackPp: 0.5,  // a debt fund's 3Y drawdown counts as deeper only beyond the median minus this
  creditGood: 80,            // % of debt + cash in AAA / A1+ / Sovereign / cash
  creditWeak: 60,
  creditUnknownMax: 10,      // more unrated (non-government) debt than this % → credit quality unknown
  creditEventDayPct: -1.0,   // a one-day fall worse than this in a short / medium debt fund → REVIEW
  oneYearShortTermMonths: [6, 3], // 1-year rule (young funds only): "decent in the short term" = at or above the category median over 6M or 3M
  investMin1yExcessPp: -5.0, // a STRONG fund trailing its category's 1Y median by more than this (a sharp fall) → HOLD
  // v2.3 (owner): a fund whose rating is pending (under 3 years of NAVs) and below this share of the portfolio is decided
  // on its last year — Hold or Sell — instead of waiting for the advisor; a larger one stays the advisor's call.
  youngSmallMaxWeightPct: 8,
  youngLaunchHoldPct: 15,    // …under a year old (equity / sectoral): absolute return since launch above this → Hold, else Sell
  staleDays: 7,              // peer statistics older than this vs the fund's NAV date → REVIEW
  elssLockYears: 3,
  // amcPct: one fund house at most this share (owner, v2.6: 50%; in a portfolio of 1 fund, all of it). Above it plus the
  // sell buffer, the extra is partly sold and moved to other fund houses. v2.6 (owner): there is no limit on one fund.
  // v2.6 Moderate model (owner, 05-Dec-2026): sector / theme, gold / silver, overseas and hybrid at most 10% each.
  flags: Object.freeze({ amcPct: 50, thematicPct: 10, goldSilverPct: 10, overseasPct: 10, hybridPct: 10 }),
  // Portfolio fit (v1.4): the ideal fund count is the Diversification range for the portfolio's value.
  fit: Object.freeze({
    smallShareOfAverage: 0.25, // small holding = below this × the average fund share at the ideal maximum (100 / max)
    overseasSuggestPct: 5,     // v2.3: the only overseas fund, kept however small (v2.6: the Moderate model's 5%)
    // v2.6 (owner, 05-Dec-2026): the clean-up is spread over the quarterly reviews — exits made only to tidy the portfolio
    // (small holdings, fund count) are at most this share of the funds held per review (rounded up, at least 1).
    cleanupShareOfFunds: 1 / 3,
    // v2.6 (owner: more partial sales, a gentler clean-up): a large fund exited only for the fund count is half sold now
    // and the rest at the next review (phaseLargeExits, from phaseMinPct).
    phaseLargeExits: true,
    phaseMinPct: 10,           // v2.6: only a holding of 10%+ is sold in two halves (a big sale spread over two quarters);
                               // a smaller one exits in one go (measured: 5% and 10% give the same balance overall)
    // v2.6 (owner) small holdings, by how many funds are held. More than cleanupManyFunds: a fund at or below
    // cleanupMaxPct is sold unless its own record is Strong (a Strong one stays Invest / Hold). Otherwise: a fund at or
    // below cleanupFewPct is sold to consolidate, whatever its record; between that and cleanupMaxPct it keeps its call.
    cleanupMaxPct: 5,
    cleanupFewPct: 3,
    cleanupKeepStrong: false,  // true: a Strong fund is never cleaned up for being small, at any number of funds
    cleanupManyFunds: 20,
    overseasMaxFunds: 3,       // v2.6 (owner): overseas funds at most 3 (and 30% together); the extra, weakest first, exit
    passiveMaxFunds: 3,        // equity index funds / ETFs (not gold / silver / debt) a portfolio needs at most…
    passiveMaxFundsSmall: 2,   // …or this many when its ideal maximum is ≤ smallPortfolioIdealMax funds
    smallPortfolioIdealMax: 6,
    debtMaxFunds: 2,           // debt + arbitrage funds a portfolio needs at most (owner: very few)…
    debtMaxFundsSmall: 1,      // …or this many when its ideal maximum is ≤ 4 funds
    // v2.6 (owner): when EVERY fund of a kind the client holds (debt, arbitrage, gold, silver) is weak, all are sold
    // and the best fund of that category is suggested by name (categoryPicks). Otherwise the usual limits apply.
    trackingSamePp: 0.5,       // index funds whose tracking differs by less than this (pp a year) are equal; the larger holding is kept
    passiveMaxPct: 20,         // equity index funds / ETFs together at most this share of the portfolio
    bestShare: 0.6,            // two funds sharing a limit: the clearly better one's share (alike: equal)
    clearLeadScore: 20,        // portfolio-score points that make one fund clearly better than another
    passiveSuggestPct: 10,     // every index fund exited: this share suggested into one that tracks well
    reviewSellMaxPct: 25,      // consolidation is staged: fund-count exits sell at most this share of the portfolio per review
    minTrimPct: 1.0,           // a partial sale smaller than this share of the portfolio is not worth the transaction and tax
    // v2.6 (owner) the same 3% buffer on both sides of every limit (theme, gold / silver, overseas, index funds; the fund
    // house has the Invest side only — its partial sale starts right above 50%): Invest only with more than investRoomPct of room below the limit (12.5% against 15% is not Invest); a
    // partial sale only when the holding is at least sellBufferPct above the limit, and then down to the limit. In
    // between, Invest becomes Hold and every other call stays. In a large portfolio the sell buffer is at most
    // sellBufferMaxRupees (₹), so a big sum is never left above a limit.
    investRoomPct: 3.0,
    sellBufferPct: 3.0,
    sellBufferMaxRupees: 500000,
    // v2.6 (owner): a STRONG fund is not partly sold for a limit — it is held (no new money) while new money goes elsewhere
    // and closes the gap. Only when its group is more than this far above the limit is it cut (back to the limit).
    strongTolerancePp: 10,
    // v2.6 (owner, 05-Dec-2026): softer Hold for new money on the mix — a fund is held back only when the segment it adds
    // to is more than this many points above its share (SIPs and new money elsewhere bring it down over time).
    mixHoldAbovePp: 15,
    // Large / Mid / Small mix of the equity, measured on the stocks inside the funds (capBasket: the lower of what risk
    // and horizon allow). v2.6 (owner): the mix itself is the limit — there is no separate Mid / Small Cap fund cap.
    // A segment at or above its share takes no new money; Mid or Small 3% or more above it → the weaker funds of that
    // segment are partly sold back to it (Large is the core: never sold for the mix).
    capBaskets: Object.freeze([
      Object.freeze({ label: "Conservative", large: 65, mid: 25, small: 10 }),
      Object.freeze({ label: "Balanced", large: 50, mid: 30, small: 20 }),
      // v2.6 (owner): "Growth" is now Moderate Growth at 40 / 35 / 25, the default; Aggressive added at 25 / 35 / 40.
      Object.freeze({ label: "Moderate Growth", large: 40, mid: 35, small: 25 }),
      Object.freeze({ label: "Aggressive", large: 25, mid: 35, small: 40 }),
    ]),
    defaultBasket: 2,          // v2.6 (owner, 05-Dec-2026): every client is measured against Moderate Growth
    // v2.6 Moderate model for the whole portfolio (owner): % of the portfolio — target and range. Equity and debt guide
    // new money only (Portfolio gaps), never a sale: selling equity would need new money in debt (not allowed), and
    // moving a client's debt into equity changes their risk — the advisor's decision. Far outside (more than
    // modelFarPp beyond the range) the gaps point says what to do over the coming reviews. The satellite caps (sector,
    // gold, overseas, hybrid: flags) are limits like any other.
    modelFarPp: 10,
    model: Object.freeze({
      equity: Object.freeze({ target: 70, min: 65, max: 75 }),
      hybrid: Object.freeze({ target: 5, min: 0, max: 10 }),
      debt: Object.freeze({ target: 15, min: 10, max: 20 }),
      goldSilver: Object.freeze({ target: 5, min: 0, max: 10 }),
      overseas: Object.freeze({ target: 5, min: 0, max: 10 }),
    }),
  }),
});

// Fund Scorecard — category-wise rating of funds (research/fund-scorecard.js). weights / conditions are the defaults;
// the owner's saved choice (config/scorecard-settings.json, data-pipeline/scorecard_settings.py) replaces them.
export const SCORECARD = Object.freeze({
  version: "1.0",
  weights: Object.freeze({ returns: 20, riskAdjusted: 20, benchmark: 10, volatility: 15, downside: 15, consistency: 10, quality: 10 }),
  conditions: Object.freeze({
    minHistoryYears: 3,      // a fund needs this much NAV history to be rated (new funds / NFOs: Not rated); 2 to 10
    maxNavAgeDays: 7,        // latest NAV at most this many days before the category's data date
    minPeers: 4,             // a category is ranked only with at least this many eligible funds; a measure only
                             // when at least this many eligible funds have it (4 covers small SEBI categories like Contra)
    minAumCr: 500,           // AUM (₹ crore, scheme level) at least this; AUM not published → Not rated
  }),
  // Risk window: 36 monthly returns (E12); 24 when minHistoryYears is 2, for every fund alike (fund-scorecard.js windowOf).
  rollingWindows: 24,        // rolling 3Y windows (completed month-ends) for consistency vs the category median
  minWindows: 12,
  rolling1yWindows: 36,      // rolling 1Y returns at the last 36 completed month-ends (share positive)
  calendarYears: 5,          // completed calendar years ranked for the top-half count (E9 quartiles)
  minCalendarYears: 3,
  navJumpMax: 0.25,          // a day-on-day NAV move larger than this inside the measured window = data break → Not rated
  dataBreakYears: 6,         // window checked for data breaks (covers every measure)
  backtestYears: 3,          // model check: rate the funds as of this many years ago, then measure what followed
  backtestEdge: Object.freeze({ overCategory: 0.005, overBottom: 0.01 }),   // a "clear edge": Q1 ≥ 0.5 pp p.a. above the category and ≥ 1 pp above Q4
  // Index funds (research/index-scorecard.js): rated only against funds tracking the same index, on how well they track it.
  index: Object.freeze({
    weights: Object.freeze({ trackingDiff: 40, trackingError: 30, trackingConsistency: 15, quality: 15 }),
    conditions: Object.freeze({
      minHistoryYears: 1,    // tracking is measured over the last year at least
      maxNavAgeDays: 7,
      minPeers: 5,           // funds tracking the same index
      minAumCr: 100,         // index funds are smaller than active funds; below this the fund is not rated
    }),
    tradingDaysPerYear: 252, // tracking error annualised from daily differences (√252)
    minCommonDays: 200,      // daily fund / index pairs needed in the last year for a tracking error
    consistencyMonths: 12,   // rolling 1Y tracking difference at the last 12 completed month-ends; steadiness = their spread
  }),
});

export const VALIDATION = Object.freeze({
  // Extra allowance (₹) added on top of the precision-derived rounding bound
  // when checking units × NAV ≈ market value for a single row.
  rowValueSlackRupees: 0.05,
  // Allowed absolute difference (₹) between Σ holdings and a printed total.
  totalReconcileToleranceRupees: 1,
  // Allowed absolute difference (units) between opening + Σ transactions and
  // the printed closing unit balance.
  unitBalanceTolerance: 0.002,
  // A statement with more holdings than this is suspicious (likely mis-split).
  maxPlausibleHoldings: 500,
});
