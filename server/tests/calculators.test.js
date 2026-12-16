// Calculators page engine (calculation-engine/calculators): the workbook's headline formulas, the month-by-month series
// behind the charts, and a few published reference values.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as C from "../../calculation-engine/calculators/calculators.js";
import { emi, nper, xirr, xnpv } from "../../calculation-engine/calculators/finance-math.js";

const near = (a, b, tol = 0.5) => assert.ok(Math.abs(a - b) <= tol, `${a} ≠ ${b} (±${tol})`);

test("EMI and NPER match the standard values", () => {
  near(emi(5_000_000, 0.085, 240), 43_391.16, 0.05);       // ₹50 L, 8.5 %, 20 years
  near(emi(100_000, 0, 10), 10_000, 1e-9);
  near(nper(0.09 / 12, emi(3_000_000, 0.09, 180), 3_000_000), 180, 1e-6);
  assert.equal(nper(0.01, 100, 20_000), Infinity);           // EMI below the interest: never repaid
});

test("SIP: level value is the workbook's annuity-due formula; step-up series ends at the closed form", () => {
  const r = C.sip({ monthly: 25_000, rate: 0.12, years: 15, stepUp: 0.1, inflation: 0.06 });
  const i = 0.01;
  near(r.levelValue, 25_000 * (((1 + i) ** 180 - 1) / i) * (1 + i), 1e-3);
  near(r.yearly.at(-1).value, r.value, 1e-3);
  near(r.yearly.at(-1).invested, r.invested, 1e-6);
  near(r.yearly.at(-1).levelValue, r.levelValue, 1e-3);
  const flat = C.sip({ monthly: 10_000, rate: 0.12, years: 10, stepUp: 0 });
  near(flat.value, flat.levelValue, 1e-3);
});

test("Lump sum, FD and RD", () => {
  const l = C.lumpSum({ amount: 100_000, rate: 0.12, years: 10, perYear: 1, inflation: 0.06 });
  near(l.value, 310_584.82, 0.01);
  const f = C.fd({ amount: 1_000_000, rate: 0.07, years: 5, perYear: 4, taxSlab: 0.3 });
  near(f.maturity, 1_000_000 * (1 + 0.07 / 4) ** 20, 1e-6);
  near(f.postTax, 1_000_000 + f.interest * 0.7, 1e-6);
  near(f.yearly.at(-1).closing, f.maturity, 1e-6);
  const d = C.rd({ monthly: 5_000, rate: 0.068, years: 5 });
  near(d.yearly.at(-1).value, d.maturity, 1e-6);
  assert.ok(d.maturity > d.deposited && d.maturity < d.deposited * 1.2);
});

test("PPF, SSY, EPF and NPS series agree with their closed forms", () => {
  const p = C.ppf({ yearly: 150_000, rate: 0.071, years: 15 });
  near(p.yearly.at(-1).balance, p.maturity, 1e-3);
  const s = C.ssy({ yearly: 150_000, rate: 0.082 });
  near(s.yearly[14].balance, s.atDepositEnd, 1e-3);
  near(s.yearly.at(-1).balance, s.maturity, 1e-3);
  const e = C.epf({ basic: 50_000, yourPct: 0.12, employerPct: 0.0367, salaryGrowth: 0.05, rate: 0.0825, balance: 200_000, years: 25 });
  near(e.yearly.at(-1).balance, e.corpus, 1e-2);
  const n = C.nps({ age: 30, retireAge: 60, monthly: 10_000, rate: 0.1, stepUp: 0.1 });
  near(n.yearly.at(-1).value, n.corpus, 1e-2);
  near(n.lumpSum + n.annuity, n.corpus, 1e-6);
});

test("SWP: closed-form balance, the level-withdrawal life, and the monthly series", () => {
  const w = C.swp({ corpus: 5_000_000, monthly: 30_000, rate: 0.1, years: 10, stepUp: 0.05 });
  near(w.yearly.at(-1).balance, w.balance, 1e-2);
  assert.equal(C.swp({ corpus: 5_000_000, monthly: 30_000, rate: 0.1, years: 10 }).lastsYears, Infinity);
  const short = C.swp({ corpus: 1_000_000, monthly: 20_000, rate: 0.08, years: 10 });
  assert.ok(short.lastsYears > 4 && short.lastsYears < 6);
  assert.ok(short.runsOutYear !== null && short.runsOutYear <= 6);
});

test("CAGR, Rule of 72, XIRR", () => {
  const c = C.cagr({ initial: 100_000, final: 200_000, years: 5, projectYears: 5, compare: [{ name: "A", begin: 50_000, end: 125_000, years: 5 }, { name: "B", begin: 100_000, end: 180_000, years: 5 }] });
  near(c.cagr, 2 ** 0.2 - 1, 1e-12);
  near(c.projected, 400_000, 1e-6);
  assert.equal(c.ranked[0].name, "A");
  near(C.ruleOf72({ rate: 0.08 }).double, 9, 1e-12);
  const flows = [
    { date: "2021-04-01", amount: -100_000 }, { date: "2021-10-01", amount: -50_000 }, { date: "2022-06-01", amount: -50_000 },
    { date: "2023-04-01", amount: -25_000 }, { date: "2024-04-01", amount: -25_000 }, { date: "2025-04-01", amount: 350_000 },
  ];
  const r = xirr(flows);
  near(xnpv(r, flows), 0, 1e-4);
  near(xirr([{ date: "2020-01-01", amount: -100 }, { date: "2021-01-01", amount: 110 }]), 0.1 * 365 / 366 + 0.1 * (1 - 365 / 366), 1e-3);
  assert.equal(xirr([{ date: "2020-01-01", amount: -100 }]), null);
  const x = C.xirrCalc({ flows, hurdle: 0.1 });
  near(x.invested, 250_000, 1e-9);
  near(x.net, 100_000, 1e-9);
});

test("Goal, retirement and FIRE", () => {
  const g = C.goal({ cost: 1_000_000, inflation: 0.06, years: 10, rate: 0.12, savings: 200_000, stepUp: 0.1 });
  near(g.gap, 1_000_000 * 1.06 ** 10 - 200_000 * 1.12 ** 10, 1e-6);
  near(g.yearly.at(-1).savings + g.yearly.at(-1).sip, g.futureCost, 1e-3);
  assert.ok(g.stepSip < g.levelSip);
  const r = C.retirement({ age: 30, retireAge: 60, lifeAge: 85, expense: 50_000, inflation: 0.06, preReturn: 0.12, postReturn: 0.07, savings: 500_000, otherIncome: 0, stepUp: 0.1 });
  near(r.path.at(-1).value, 0, r.corpus * 1e-9);                        // the corpus lasts exactly to the life expectancy
  near(r.path[r.toRetire].value, Math.max(r.corpus, r.savingsGrow), 1); // savings + SIP reach the corpus at retirement
  const f = C.fire({ age: 35, fireAge: 50, annualExpense: 1_200_000, inflation: 0.06, rate: 0.12, swr: 0.04, savings: 2_000_000, sip: 100_000 });
  near(f.number, 1_200_000 * 1.06 ** 15 / 0.04, 1e-3);
  near(f.coast * 1.12 ** 15, f.number, 1e-3);
});

test("Home loan: plain schedule clears on time; prepayments save interest and months; tax benefit is capped", () => {
  const h = C.homeLoan({ amount: 5_000_000, rate: 0.085, years: 20, taxSlab: 0.3, prepayments: [{ year: 2, amount: 500_000 }, { year: 5, amount: 300_000 }] });
  assert.equal(h.baseYears.length, 20);
  near(h.baseYears.reduce((s, y) => s + y.interest, 0), h.baseInterest, 1);
  assert.ok(h.planMonths < 240 && h.interestSaved > 0);
  near(h.planPaid - h.planInterest, 5_000_000, 1);
  assert.ok(h.taxSaved <= (200_000 + 150_000) * 0.3 + 1e-9);
});

test("Car, personal, prepayment, eligibility, balance transfer", () => {
  const car = C.carLoan({ price: 1_000_000, down: 200_000, rate: 0.095, years: 7 });
  near(car.total - car.interest, 800_000, 1e-6);
  const pl = C.personalLoan({ amount: 500_000, rate: 0.14, years: 5, feePct: 0.02 });
  near(pl.fee, 10_000, 1e-9);
  const pre = C.loanPrepayment({ outstanding: 3_000_000, rate: 0.09, years: 15, topUp: 10_000, oneTime: 200_000 });
  assert.ok(pre.topUpYears < 15 && pre.oneTimeYears < 15 && pre.topUpSaved > 0 && pre.oneTimeSaved > 0);
  const el = C.loanEligibility({ income: 100_000, foir: 0.5, existing: 5_000, rate: 0.09, years: 20 });
  near(emi(el.eligible, 0.09, 240), 45_000, 1e-6);
  const bt = C.balanceTransfer({ balance: 3_000_000, oldRate: 0.095, years: 15, newRate: 0.085, fee: 10_000 });
  near(bt.net, bt.interestSaved - 10_000, 1e-9);
  assert.ok(bt.breakEvenMonths > 0 && bt.breakEvenMonths < 12);
});

test("FIRE: the automatic safe withdrawal rate lasts exactly to the planned age", () => {
  const swr = C.autoSwr({ fireAge: 50, lifeAge: 85, postReturn: 0.08, inflation: 0.06 });
  assert.ok(swr > 0.035 && swr < 0.042);           // ≈ 3.9 %, close to the classic 4 % rule
  // Draw swr of the corpus, raise it with inflation, earn 8 %: nothing is left after 35 years.
  let bal = 1;
  for (let y = 0; y < 35; y += 1) bal = (bal - swr * 1.06 ** y) * 1.08;
  near(bal, 0, 1e-9);
  near(C.autoSwr({ fireAge: 50, lifeAge: 60, postReturn: 0.06, inflation: 0.06 }), 0.1, 1e-12);   // no real return: 1/10 a year
});
