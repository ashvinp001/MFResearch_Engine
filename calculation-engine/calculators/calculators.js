/**
 * The 21 calculators of the Calculators page (owner, 2026-12-15), one pure function each: inputs in, results out.
 * Every headline figure uses the formula of the owner's calculator workbook; the year-by-year series behind the charts
 * are built month by month and agree with those headline figures (calculators.test.js checks both).
 * Rates are decimals (0.12 = 12 %), amounts rupees, periods years unless named otherwise.
 */

import { emi, loanFromEmi, nper, sipFactor, stepUpSum, xirr, xnpv } from "./finance-math.js";

const range = (n) => Array.from({ length: Math.max(0, Math.floor(n)) }, (_, k) => k + 1);
const growthOf = (rate, years) => (1 + rate) ** years;

// ─── Investing ──────────────────────────────────────────────────────────────────────────────

/** SIP with a yearly step-up: level SIP and step-up SIP side by side, plus the inflation-adjusted value. */
export function sip({ monthly, rate, years, stepUp = 0, inflation = 0 }) {
  const i = rate / 12, R = (1 + i) ** 12, A12 = sipFactor(i, 12), S = stepUpSum(stepUp, R, years);
  const levelInvested = monthly * years * 12;
  const levelValue = monthly * sipFactor(i, years * 12);
  const invested = stepUp > 0 ? (12 * monthly * ((1 + stepUp) ** years - 1)) / stepUp : levelInvested;
  const value = A12 * monthly * R ** (years - 1) * S;
  const yearly = [];
  let bal = 0, level = 0, put = 0;
  for (const y of range(years)) {
    const m = monthly * (1 + stepUp) ** (y - 1);
    for (let k = 0; k < 12; k += 1) { bal = (bal + m) * (1 + i); level = (level + monthly) * (1 + i); put += m; }
    yearly.push({ year: y, monthly: m, invested: put, value: bal, levelValue: level, real: bal / growthOf(inflation, y) });
  }
  return { levelInvested, levelValue, invested, value, gain: value - invested, real: value / growthOf(inflation, years), yearly };
}

/** One-time investment at any compounding frequency (times a year). */
export function lumpSum({ amount, rate, years, perYear = 1, inflation = 0 }) {
  const at = (t) => amount * (1 + rate / perYear) ** (perYear * t);
  const value = at(years);
  return {
    value, gain: value - amount, effective: (1 + rate / perYear) ** perYear - 1, real: value / growthOf(inflation, years),
    yearly: range(years).map((y) => ({ year: y, value: at(y), real: at(y) / growthOf(inflation, y) })),
  };
}

/** CAGR, total return, a forward projection, and a ranked comparison of several investments. */
export function cagr({ initial, final, years, projectYears = 0, compare = [] }) {
  const rateOf = (a, b, t) => (a > 0 && b > 0 && t > 0 ? (b / a) ** (1 / t) - 1 : null);
  const c = rateOf(initial, final, years);
  const ranked = compare
    .map((row, k) => ({ ...row, key: k, cagr: rateOf(row.begin, row.end, row.years), absolute: row.begin > 0 ? row.end / row.begin - 1 : null }))
    .filter((row) => row.cagr !== null)
    .sort((a, b) => b.cagr - a.cagr);
  return {
    cagr: c, absolute: initial > 0 ? final / initial - 1 : null,
    projected: c === null ? null : final * (1 + c) ** projectYears,
    path: c === null ? [] : [...Array.from({ length: Math.floor(years) + 1 }, (_, y) => ({ year: y, value: initial * (1 + c) ** y, phase: "past" })),
      ...range(projectYears).map((y) => ({ year: years + y, value: final * (1 + c) ** y, phase: "future" }))],
    ranked,
  };
}

/** XIRR of dated cash flows (− invested, + received) and the test against a hurdle rate (XNPV at the first date). */
export function xirrCalc({ flows, hurdle = 0 }) {
  const valid = flows.filter((f) => f && /^\d{4}-\d\d-\d\d$/.test(f.date) && Number.isFinite(f.amount) && f.amount !== 0)
    .sort((a, b) => a.date.localeCompare(b.date));
  const invested = -valid.filter((f) => f.amount < 0).reduce((s, f) => s + f.amount, 0);
  const received = valid.filter((f) => f.amount > 0).reduce((s, f) => s + f.amount, 0);
  const rate = xirr(valid);
  return {
    xirr: rate, invested, received, net: received - invested, absolute: invested > 0 ? received / invested - 1 : null,
    hurdleNpv: valid.length ? xnpv(hurdle, valid) : null, flows: valid,
  };
}

/** Systematic withdrawal with a yearly step-up: balance left, how long a level withdrawal lasts, real value. */
export function swp({ corpus, monthly, rate, years, stepUp = 0, inflation = 0 }) {
  const i = rate / 12, R = (1 + i) ** 12, B12 = i === 0 ? 12 : ((1 + i) ** 12 - 1) / i, S = stepUpSum(stepUp, R, years);
  const withdrawn = stepUp > 0 ? (12 * monthly * ((1 + stepUp) ** years - 1)) / stepUp : 12 * monthly * years;
  const balance = corpus * R ** years - B12 * monthly * R ** (years - 1) * S;
  const lastsYears = monthly <= corpus * i ? Infinity : Math.log(monthly / (monthly - corpus * i)) / Math.log(1 + i) / 12;
  const yearly = [];
  let bal = corpus, runsOutYear = null, earned = 0;
  for (const y of range(years)) {
    const w = monthly * (1 + stepUp) ** (y - 1);
    let took = 0;
    for (let k = 0; k < 12; k += 1) {
      const gain = bal * i; earned += gain; bal += gain;
      const draw = Math.min(w, Math.max(bal, 0)); bal -= draw; took += draw;
      if (bal <= 1e-6 && runsOutYear === null && draw < w) runsOutYear = y;
    }
    if (bal <= 1e-6 && runsOutYear === null) runsOutYear = y;
    yearly.push({ year: y, monthly: w, withdrawn: took, balance: Math.max(bal, 0), real: Math.max(bal, 0) / growthOf(inflation, y) });
  }
  return { withdrawn, balance, real: balance / growthOf(inflation, years), lastsYears, runsOutYear, earned, yearly };
}

// ─── Savings schemes ────────────────────────────────────────────────────────────────────────

/** Bank FD: cumulative (with tax and inflation) and non-cumulative payout. */
export function fd({ amount, rate, years, perYear = 4, taxSlab = 0, inflation = 0 }) {
  const at = (t) => amount * (1 + rate / perYear) ** (perYear * t);
  const maturity = at(years), interest = maturity - amount;
  const postTax = amount + interest * (1 - taxSlab);
  return {
    maturity, interest, effective: (1 + rate / perYear) ** perYear - 1,
    tax: interest * taxSlab, postTax, postTaxYield: (postTax / amount) ** (1 / years) - 1, realPostTax: postTax / growthOf(inflation, years),
    quarterlyPayout: (amount * rate) / 4, annualIncome: amount * rate,
    yearly: range(years).map((y) => ({ year: y, opening: at(y - 1), interest: at(y) - at(y - 1), closing: at(y) })),
  };
}

/** Bank RD: a monthly deposit, compounded quarterly (the banks' formula). */
export function rd({ monthly, rate, years }) {
  const valueAt = (months) => (rate === 0 ? monthly * months
    : monthly * (((1 + rate / 4) ** (months / 3) - 1) / (1 - (1 + rate / 4) ** (-1 / 3))));
  const maturity = valueAt(years * 12), deposited = monthly * years * 12;
  return {
    maturity, deposited, interest: maturity - deposited,
    yearly: range(years).map((y) => ({ year: y, deposited: monthly * 12 * y, value: valueAt(12 * y) })),
  };
}

/** PPF: one deposit a year (by 5 April), interest compounded yearly, all tax-free. */
export function ppf({ yearly: deposit, rate, years }) {
  const maturity = rate === 0 ? deposit * years : deposit * (((1 + rate) ** years - 1) / rate) * (1 + rate);
  const rows = [];
  let bal = 0;
  for (const y of range(years)) { const interest = (bal + deposit) * rate; bal = (bal + deposit) * (1 + rate); rows.push({ year: y, deposit, interest, balance: bal, deposited: deposit * y }); }
  return { maturity, deposited: deposit * years, interest: maturity - deposit * years, yearly: rows };
}

/** EPF: you and your employer each put a % of Basic + DA in every month; salary rises yearly; monthly compounding. */
export function epf({ basic, yourPct, employerPct, salaryGrowth, rate, balance = 0, years }) {
  const C = basic * (yourPct + employerPct);
  const i = rate / 12, R = (1 + i) ** 12, A12 = sipFactor(i, 12), S = stepUpSum(salaryGrowth, R, years);
  const balanceGrows = balance * R ** years;
  const contributionsGrow = A12 * C * R ** (years - 1) * S;
  const yearly = [];
  let bal = balance, you = 0, employer = 0;
  for (const y of range(years)) {
    const g = (1 + salaryGrowth) ** (y - 1);
    bal = bal * R + C * g * A12;
    you += basic * yourPct * g * 12; employer += basic * employerPct * g * 12;
    yearly.push({ year: y, contribution: C * g * 12, balance: bal, you, employer });
  }
  return { monthlyContribution: C, balanceGrows, contributionsGrow, corpus: balanceGrows + contributionsGrow, yourTotal: you, employerTotal: employer, interest: balanceGrows + contributionsGrow - balance - you - employer, yearly };
}

/** NPS: monthly contribution with a step-up till retirement; part buys an annuity (pension), the rest is a lump sum. */
export function nps({ age, retireAge, monthly, rate, stepUp = 0, annuityShare = 0.4, annuityRate = 0.06 }) {
  const years = Math.max(0, retireAge - age);
  const i = rate / 12, R = (1 + i) ** 12, A12 = sipFactor(i, 12);
  const corpus = years > 0 ? A12 * monthly * R ** (years - 1) * stepUpSum(stepUp, R, years) : 0;
  const invested = stepUp > 0 ? (12 * monthly * ((1 + stepUp) ** years - 1)) / stepUp : 12 * monthly * years;
  return {
    years, corpus, invested, lumpSum: corpus * (1 - annuityShare), annuity: corpus * annuityShare, pension: (corpus * annuityShare * annuityRate) / 12,
    yearly: range(years).map((y) => ({
      year: y, age: age + y,
      invested: stepUp > 0 ? (12 * monthly * ((1 + stepUp) ** y - 1)) / stepUp : 12 * monthly * y,
      value: A12 * monthly * R ** (y - 1) * stepUpSum(stepUp, R, y),
    })),
  };
}

/** Sukanya Samriddhi: deposits for 15 years, the account keeps earning until it matures at 21. */
export function ssy({ yearly: deposit, rate, depositYears = 15, maturityYears = 21 }) {
  const atEnd = rate === 0 ? deposit * depositYears : deposit * (((1 + rate) ** depositYears - 1) / rate) * (1 + rate);
  const maturity = atEnd * (1 + rate) ** (maturityYears - depositYears);
  const rows = [];
  let bal = 0;
  for (const y of range(maturityYears)) {
    const d = y <= depositYears ? deposit : 0;
    const interest = (bal + d) * rate; bal = (bal + d) * (1 + rate);
    rows.push({ year: y, deposit: d, interest, balance: bal, phase: y <= depositYears ? "deposit" : "grow" });
  }
  return { atDepositEnd: atEnd, maturity, deposited: deposit * depositYears, interest: maturity - deposit * depositYears, yearly: rows };
}

// ─── Planning ───────────────────────────────────────────────────────────────────────────────

export const RULE_TABLE_RATES = [0.04, 0.06, 0.08, 0.1, 0.12, 0.15, 0.18, 0.2];

/** Rule of 72 / 114 / 144 and the exact figures. */
export function ruleOf72({ rate }) {
  const exact = (m) => (rate > 0 ? Math.log(m) / Math.log(1 + rate) : Infinity);
  const rule = (k) => (rate > 0 ? k / (rate * 100) : Infinity);
  return {
    double: rule(72), doubleExact: exact(2), triple: rule(114), tripleExact: exact(3), quadruple: rule(144), quadrupleExact: exact(4),
    table: RULE_TABLE_RATES.map((r) => ({ rate: r, double: 72 / (r * 100), doubleExact: Math.log(2) / Math.log(1 + r), triple: 114 / (r * 100), quadruple: 144 / (r * 100) })),
  };
}

/** Goal planner: the goal in future money, what today's savings cover, and the SIP (level or step-up) or lump sum for the rest. */
export function goal({ cost, inflation, years, rate, savings = 0, stepUp = 0 }) {
  const i = rate / 12, R = (1 + i) ** 12, A12 = sipFactor(i, 12), S = stepUpSum(stepUp, R, years);
  const futureCost = cost * growthOf(inflation, years);
  const savingsGrow = savings * growthOf(rate, years);
  const gap = Math.max(futureCost - savingsGrow, 0);
  const levelSip = gap / sipFactor(i, years * 12);
  const stepSip = gap / (A12 * R ** (years - 1) * S);
  const yearly = range(years).map((y) => ({ year: y, cost: cost * growthOf(inflation, y), savings: savings * growthOf(rate, y), sip: levelSip * sipFactor(i, y * 12) }));
  return { futureCost, savingsGrow, gap, levelSip, stepSip, lumpSum: gap / growthOf(rate, years), covered: futureCost > 0 ? Math.min(savingsGrow / futureCost, 1) : 1, yearly };
}

/** Retirement: the corpus that pays inflation-rising expenses (less other income) for life, and the SIP to build it. */
export function retirement({ age, retireAge, lifeAge, expense, inflation, preReturn, postReturn, savings = 0, otherIncome = 0, stepUp = 0 }) {
  const toRetire = Math.max(0, retireAge - age), inRetirement = Math.max(0, lifeAge - retireAge);
  const i = preReturn / 12, R = (1 + i) ** 12, A12 = sipFactor(i, 12);
  const expenseAt = expense * growthOf(inflation, toRetire);
  const incomeAt = otherIncome * growthOf(inflation, toRetire);
  const net = Math.max(expenseAt - incomeAt, 0);
  const g = (1 + postReturn) / (1 + inflation);
  const corpus = Math.abs(g - 1) < 1e-12 ? net * 12 * inRetirement : ((net * 12 * (1 - (1 / g) ** inRetirement)) / (g - 1)) * g;
  const savingsGrow = savings * growthOf(preReturn, toRetire);
  const gap = Math.max(corpus - savingsGrow, 0);
  const levelSip = toRetire > 0 ? gap / sipFactor(i, toRetire * 12) : 0;
  const stepSip = toRetire > 0 ? gap / (A12 * R ** (toRetire - 1) * stepUpSum(stepUp, R, toRetire)) : 0;
  // Life path: savings + level SIP build up to the corpus; then each year's expense is drawn at the start of the year.
  const path = [{ age, value: savings, phase: "build" }];
  for (const y of range(toRetire)) path.push({ age: age + y, value: savings * growthOf(preReturn, y) + levelSip * sipFactor(i, y * 12), phase: "build" });
  let bal = Math.max(path[path.length - 1].value, corpus);
  for (const y of range(inRetirement)) {
    bal = (bal - net * 12 * growthOf(inflation, y - 1)) * (1 + postReturn);
    path.push({ age: retireAge + y, value: Math.max(bal, 0), phase: "spend" });
  }
  return { toRetire, inRetirement, expenseAt, incomeAt, net, corpus, savingsGrow, gap, levelSip, stepSip, path };
}

/**
 * The safe withdrawal rate your own plan supports (owner, 2026-12-15): the share of the corpus you can draw in the first
 * year, raising it with inflation every year, so the money lasts exactly from the FIRE age to the age you plan until,
 * earning the post-FIRE return (withdrawals at the start of each year). 1 / Σ ((1+inflation)/(1+return))^k, k = 0…N−1.
 */
export function autoSwr({ fireAge, lifeAge, postReturn, inflation }) {
  const years = Math.max(1, Math.round(lifeAge - fireAge));
  const q = (1 + inflation) / (1 + postReturn);
  const sum = Math.abs(q - 1) < 1e-12 ? years : (1 - q ** years) / (1 - q);
  return 1 / sum;
}

/** FIRE: Lean / Regular / Fat targets, Coast FIRE, the SIP needed, and where your own SIP gets you. */
export function fire({ age, fireAge, annualExpense, inflation, rate, swr, savings = 0, sip: monthly = 0 }) {
  const years = Math.max(0, fireAge - age);
  const i = rate / 12;
  const expenseAt = annualExpense * growthOf(inflation, years);
  const number = expenseAt / swr;
  const gap = Math.max(number - savings * growthOf(rate, years), 0);
  const sipNeeded = years > 0 ? gap / sipFactor(i, years * 12) : gap;
  const track = [];
  let reachedAge = null;
  for (let y = 0; y <= Math.max(years, 1) + 25 && y <= 60; y += 1) {
    const value = savings * growthOf(rate, y) + monthly * sipFactor(i, y * 12);
    const target = (annualExpense * growthOf(inflation, y)) / swr;
    if (reachedAge === null && value >= target) reachedAge = age + y;
    if (y <= years || reachedAge === null || age + y <= reachedAge + 2) track.push({ age: age + y, value, target });
  }
  const projected = savings * growthOf(rate, years) + monthly * sipFactor(i, years * 12);
  return {
    years, expenseAt, number, lean: expenseAt * 20, fat: expenseAt * 33, coast: number / growthOf(rate, years),
    gap, sipNeeded, projected, progress: number > 0 ? Math.min(projected / number, 1) : 1, reachedAge, track,
  };
}

// ─── Loans ──────────────────────────────────────────────────────────────────────────────────

/**
 * Month-by-month repayment: EMI (+ any top-up, never more than the balance with its interest), prepayments at
 * month year × 12. Returns the schedule until the loan is cleared.
 */
export function amortise({ principal, rate, months, topUp = 0, prepayments = [] }) {
  const r = rate / 12, base = emi(principal, rate, months);
  const rows = [];
  let opening = principal;
  for (let m = 1; m <= months && opening > 0.005; m += 1) {
    const pay = Math.min(base + topUp, opening * (1 + r));
    const interest = opening * r;
    const principalPart = pay - interest;
    const due = prepayments.filter((p) => p && p.year > 0 && p.amount > 0 && Math.round(p.year * 12) === m).reduce((s, p) => s + p.amount, 0);
    const prepay = Math.min(due, Math.max(opening - principalPart, 0));
    const closing = Math.max(opening - principalPart - prepay, 0);
    rows.push({ month: m, opening, emi: pay, interest, principal: principalPart, prepay, closing });
    opening = closing;
  }
  return { emi: base, rows };
}

/** Rolls a monthly schedule up into years (for the charts). */
export function byYear(rows) {
  const years = [];
  for (const row of rows) {
    const y = Math.ceil(row.month / 12);
    const entry = (years[y - 1] ??= { year: y, interest: 0, principal: 0, prepay: 0, paid: 0, closing: 0 });
    entry.interest += row.interest; entry.principal += row.principal; entry.prepay += row.prepay; entry.paid += row.emi + row.prepay; entry.closing = row.closing;
  }
  return years;
}

/** Home loan: EMI, the effect of a monthly top-up and prepayments, and the first-year tax benefit (24(b) and 80C). */
export function homeLoan({ amount, rate, years, topUp = 0, prepayments = [], taxSlab = 0 }) {
  const n = Math.round(years * 12);
  const plain = amortise({ principal: amount, rate, months: n });
  const plan = amortise({ principal: amount, rate, months: n, topUp, prepayments });
  const baseInterest = plain.emi * n - amount;
  const planInterest = plan.rows.reduce((s, x) => s + x.interest, 0);
  const planPaid = plan.rows.reduce((s, x) => s + x.emi + x.prepay, 0);
  const first = plan.rows.slice(0, 12);
  const y1Interest = first.reduce((s, x) => s + x.interest, 0);
  const y1Principal = first.reduce((s, x) => s + x.principal + x.prepay, 0);
  return {
    emi: plain.emi, months: n, planMonths: plan.rows.length,
    baseInterest, basePaid: plain.emi * n, planInterest, planPaid,
    interestSaved: baseInterest - planInterest, monthsSaved: n - plan.rows.length,
    y1Interest, y1Principal, taxSaved: (Math.min(y1Interest, 200_000) + Math.min(y1Principal, 150_000)) * taxSlab,
    schedule: plan.rows, planYears: byYear(plan.rows), baseYears: byYear(plain.rows),
  };
}

/** Car loan after the down payment. */
export function carLoan({ price, down, rate, years }) {
  const loan = Math.max(price - down, 0), n = Math.round(years * 12), e = emi(loan, rate, n);
  return { loan, emi: e, total: e * n, interest: e * n - loan, months: n, years: byYear(amortise({ principal: loan, rate, months: n }).rows) };
}

/** Personal loan with its processing fee: the true, all-in cost. */
export function personalLoan({ amount, rate, years, feePct = 0 }) {
  const n = Math.round(years * 12), e = emi(amount, rate, n), interest = e * n - amount, fee = amount * feePct;
  return { emi: e, total: e * n, interest, fee, totalCost: interest + fee, months: n, years: byYear(amortise({ principal: amount, rate, months: n }).rows) };
}

/** Prepaying a loan, keeping the EMI: a monthly top-up and a one-time payment, each against the current plan. */
export function loanPrepayment({ outstanding, rate, years, topUp = 0, oneTime = 0 }) {
  const r = rate / 12, n = Math.round(years * 12), e = emi(outstanding, rate, n);
  const currentInterest = e * n - outstanding;
  const topMonths = nper(r, e + topUp, outstanding);
  const oneMonths = nper(r, e, Math.max(outstanding - oneTime, 0));
  const safe = (m, fallback) => (Number.isFinite(m) ? m : fallback);
  const tm = safe(topMonths, n), om = safe(oneMonths, n);
  return {
    emi: e, months: n, currentInterest,
    topUpYears: tm / 12, topUpSaved: currentInterest - ((e + topUp) * tm - outstanding),
    oneTimeYears: om / 12, oneTimeSaved: currentInterest - (e * om - Math.max(outstanding - oneTime, 0)),
    curves: {
      current: byYear(amortise({ principal: outstanding, rate, months: n }).rows),
      topUp: byYear(amortise({ principal: outstanding, rate, months: n, topUp }).rows),
      oneTime: byYear(amortise({ principal: Math.max(outstanding - oneTime, 0), rate, months: n }).rows),
    },
  };
}

export const ELIGIBILITY_TENURES = [10, 15, 20, 25, 30];

/** How much loan an income supports: EMIs capped at FOIR × income, less existing EMIs. */
export function loanEligibility({ income, foir, existing = 0, rate, years }) {
  const maxEmi = Math.max(income * foir - existing, 0), n = Math.round(years * 12);
  return {
    maxEmi, eligible: loanFromEmi(maxEmi, rate, n), totalRepay: maxEmi * n,
    byTenure: ELIGIBILITY_TENURES.map((t) => ({ years: t, eligible: loanFromEmi(maxEmi, rate, t * 12) })),
  };
}

/** Moving a loan to a lower rate for the same remaining tenure, net of the new lender's fee. */
export function balanceTransfer({ balance, oldRate, years, newRate, fee = 0 }) {
  const n = Math.round(years * 12), oldEmi = emi(balance, oldRate, n), newEmi = emi(balance, newRate, n);
  const oldInterest = oldEmi * n - balance, newInterest = newEmi * n - balance;
  const monthly = oldEmi - newEmi;
  return {
    oldEmi, newEmi, monthlySaving: monthly, oldInterest, newInterest, interestSaved: oldInterest - newInterest,
    net: oldInterest - newInterest - fee, breakEvenMonths: monthly > 0 ? fee / monthly : Infinity, months: n,
  };
}
