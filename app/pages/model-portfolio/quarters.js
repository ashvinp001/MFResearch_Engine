/**
 * Portfolio Builder review quarters (owner, 2026-12-10): the funds are set once a quarter — Jan–Mar, Apr–Jun, Jul–Sep,
 * Oct–Dec — and stay as they are until the admin changes them.
 *
 * quarterOf(iso)       "2026-12-10" → "2026-Q4"
 * quarterLabel(q)      "2026-Q4" → "Oct – Dec 2026"
 * quarterEnd(q)        "2026-Q4" → "2026-12-31"
 * nextQuarter(q)       "2026-Q4" → "2027-Q1"
 */

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function quarterOf(iso) {
  const [y, m] = iso.split("-").map(Number);
  return `${y}-Q${Math.floor((m - 1) / 3) + 1}`;
}

const parts = (q) => { const [y, n] = q.split("-Q").map(Number); return { y, n }; };

export function quarterLabel(q) {
  const { y, n } = parts(q);
  return `${MONTHS[(n - 1) * 3]} – ${MONTHS[(n - 1) * 3 + 2]} ${y}`;
}

export function quarterEnd(q) {
  const { y, n } = parts(q);
  return new Date(Date.UTC(y, n * 3, 0)).toISOString().slice(0, 10);
}

export function nextQuarter(q) {
  const { y, n } = parts(q);
  return n === 4 ? `${y + 1}-Q1` : `${y}-Q${n + 1}`;
}
