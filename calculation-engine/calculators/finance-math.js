/**
 * Shared money maths for the Calculators page (owner, 2026-12-15). Pure functions, no DOM; rates are decimals
 * (0.12 = 12 %), amounts are rupees. Each formula is the one in the owner's calculator workbook.
 *
 *   emi(principal, annualRate, months)            level monthly instalment
 *   loanFromEmi(emi, annualRate, months)           the loan an EMI repays (present value of the EMIs)
 *   nper(monthlyRate, payment, balance)            months to clear a balance at a payment (Excel NPER), Infinity if never
 *   sipFactor(i, months)                           ((1+i)^n − 1)/i × (1+i)  — SIP paid at the start of each month
 *   stepUpSum(step, R, years)                      Σ ((1+step)/R)^k for k = 0…years−1  (the workbook's "S")
 *   xnpv(rate, flows) / xirr(flows)                dated cash flows [{ date: "YYYY-MM-DD", amount }]
 */

export function emi(principal, annualRate, months) {
  if (!(months > 0) || !(principal > 0)) return 0;
  const r = annualRate / 12;
  if (r === 0) return principal / months;
  const g = (1 + r) ** months;
  return (principal * r * g) / (g - 1);
}

export function loanFromEmi(payment, annualRate, months) {
  if (!(months > 0) || !(payment > 0)) return 0;
  const r = annualRate / 12;
  if (r === 0) return payment * months;
  const g = (1 + r) ** months;
  return (payment * (g - 1)) / (r * g);
}

export function nper(monthlyRate, payment, balance) {
  if (!(balance > 0)) return 0;
  if (!(payment > 0)) return Infinity;
  if (monthlyRate === 0) return balance / payment;
  const x = 1 - (balance * monthlyRate) / payment;
  if (x <= 0) return Infinity;   // the payment does not even cover the interest
  return -Math.log(x) / Math.log(1 + monthlyRate);
}

export function sipFactor(i, months) {
  if (months <= 0) return 0;
  if (i === 0) return months;
  return (((1 + i) ** months - 1) / i) * (1 + i);
}

export function stepUpSum(step, R, years) {
  const q = (1 + step) / R;
  if (Math.abs(q - 1) < 1e-12) return years;
  return (1 - q ** years) / (1 - q);
}

const DAY_MS = 86_400_000;
const toDays = (iso) => Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)) / DAY_MS;

/** Excel XNPV: every flow discounted to the first flow's date, (days ÷ 365). */
export function xnpv(rate, flows) {
  if (!flows.length) return 0;
  const d0 = toDays(flows[0].date);
  return flows.reduce((sum, f) => sum + f.amount / (1 + rate) ** ((toDays(f.date) - d0) / 365), 0);
}

/** Excel XIRR: the rate where XNPV = 0. Newton's method, then bisection if it does not settle. null when none exists. */
export function xirr(flows) {
  const valid = flows.filter((f) => f && /^\d{4}-\d\d-\d\d$/.test(f.date) && Number.isFinite(f.amount) && f.amount !== 0);
  if (!valid.some((f) => f.amount < 0) || !valid.some((f) => f.amount > 0)) return null;
  const sorted = [...valid].sort((a, b) => toDays(a.date) - toDays(b.date));
  const d0 = toDays(sorted[0].date);
  const t = sorted.map((f) => (toDays(f.date) - d0) / 365);
  const f = (r) => sorted.reduce((s, x, k) => s + x.amount / (1 + r) ** t[k], 0);
  const df = (r) => sorted.reduce((s, x, k) => s - (t[k] * x.amount) / (1 + r) ** (t[k] + 1), 0);
  let r = 0.1;
  for (let k = 0; k < 100; k += 1) {
    const v = f(r), d = df(r);
    if (!Number.isFinite(v) || !Number.isFinite(d) || d === 0) break;
    const next = r - v / d;
    if (next <= -0.9999) break;
    if (Math.abs(next - r) < 1e-10) return next;
    r = next;
  }
  // Bisection between −99.99 % and +10,000 %.
  let lo = -0.9999, hi = 100, flo = f(lo);
  if (flo * f(hi) > 0) return null;
  for (let k = 0; k < 300; k += 1) {
    const mid = (lo + hi) / 2, fm = f(mid);
    if (Math.abs(fm) < 1e-7 || hi - lo < 1e-12) return mid;
    if (flo * fm < 0) hi = mid; else { lo = mid; flo = fm; }
  }
  return (lo + hi) / 2;
}
