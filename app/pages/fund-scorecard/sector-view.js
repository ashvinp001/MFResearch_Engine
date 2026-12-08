/**
 * Sectoral / Thematic scorecard — sector tabs.
 *
 * Each fund is placed in one sector from its own benchmark index (peer statistics' verified mapping) and its name,
 * checked in SECTORS order (first match wins), e.g. "NIFTY IT" → Technology & IT.
 *
 * sectorOf(fund) → { key, label }
 * sectorTabs(funds, active, onPick) → tab strip ("All sectors" + one per sector, with fund counts)
 * sectorOverview(funds, onPick) → table: every sector, its index's 1Y / 3Y / 5Y vs the median fund, best 3Y fund
 * sectorComparison(funds, label) → table: the sector's index, then each fund's 1Y / 3Y / 5Y and 3Y excess over its index
 */

import { h } from "../../../design-system/components/dom.js";
import { Icon } from "../../../design-system/components/icons.js";
import { anchorNav, trailingReturn } from "../../../calculation-engine/analytics/returns.js";
import { DASH } from "../../shared/format.js";

export const SECTORS = [
  { key: "international", label: "International", icon: "pie", re: /dow jones|s&p 500|nasdaq|msci|hang seng|global|international|overseas|\b(us|usa|japan|taiwan|china|asia|asian|europe)\b/i },
  { key: "banking", label: "Banking & Financial", icon: "building", re: /bank|financial|fin\.? ?serv|bfsi/i },
  { key: "tech", label: "Technology & IT", icon: "bolt", re: /\bIT\b|technology|digital|\btech/i },
  { key: "pharma", label: "Pharma & Healthcare", icon: "shield", re: /pharma|health|hospital/i },
  { key: "infra", label: "Infrastructure", icon: "layers", re: /infra|housing|realty|construction/i },
  { key: "consumption", label: "Consumption & FMCG", icon: "wallet", re: /consum|fmcg|rural|lifestyle|retail/i },
  { key: "manufacturing", label: "Manufacturing", icon: "building", re: /manufactur|\bmfg\b|capital goods|industr|make in india/i },
  { key: "energy", label: "Energy & Commodities", icon: "bolt", re: /energy|commodit|\boil\b|power|metal|natural resource/i },
  { key: "psu", label: "PSU", icon: "shield", re: /\bpsu\b|cpse|public sector|\bpse\b/i },
  { key: "auto", label: "Auto & Transport", icon: "trend", re: /\bauto|transport|logistic|mobility|\bev\b/i },
  { key: "defence", label: "Defence", icon: "shield", re: /defen[cs]e/i },
  { key: "mnc", label: "MNC", icon: "pie", re: /\bmnc\b/i },
  { key: "esg", label: "ESG", icon: "sparkle", re: /\besg\b|sustainab/i },
  { key: "services", label: "Services", icon: "user", re: /services|tourism/i },
  { key: "cycle", label: "Business Cycle & Rotation", icon: "refresh", re: /business cycle|sector rotation|multi sector/i },
  { key: "conglomerate", label: "Conglomerates", icon: "building", re: /conglomerate|business groups/i },
  { key: "quant", label: "Quant, Factor & Quality", icon: "trend", re: /quant|momentum|minimum variance|low vol|factor|quality/i },
  { key: "innovation", label: "Innovation", icon: "sparkle", re: /innovation/i },
  { key: "shariah", label: "Shariah / Ethical", icon: "check", re: /shariah|ethical/i },
  { key: "opportunities", label: "Opportunities & Special Situations", icon: "bulb", re: /opportunit|special situation|\bipo\b|recently listed|dividend/i },
  { key: "other", label: "Other themes", icon: "pie", re: /.*/ },
];

/** Benchmark name first (the sector the fund is measured against), then the fund's name. */
// Fund-house names that read like a sector ("Bank of India …") are removed before the name is matched.
const AMC_PREFIX = /^(bank of india|baroda bnp paribas|union|lic mf|lic)\s+/i;

export function sectorOf(fund) {
  const bench = (fund.benchmarkName ?? "").replace(/\s+(tri|index|total return index)$/i, "").trim();
  // A broad market index says nothing about the theme: then the fund's name decides.
  const broad = /^(s&p )?(bse|nifty) ?(50|100|200|250|500|midcap 150|smallcap 250|largemidcap 250|total market)$/i.test(bench);
  const name = fund.name.replace(AMC_PREFIX, "");
  const text = broad ? name : `${bench} ${name}`;
  return SECTORS.find((s) => s.re.test(text));
}

const pct = (v) => (v === null || v === undefined ? DASH : `${(v * 100).toFixed(1)}%`);
const pp = (v) => (v === null || v === undefined ? DASH : `${v >= 0 ? "+" : ""}${(v * 100).toFixed(1)} pp`);
const median = (xs) => {
  const v = xs.filter((x) => x !== null && x !== undefined).sort((a, b) => a - b);
  if (!v.length) return null;
  return v.length % 2 ? v[(v.length - 1) / 2] : (v[v.length / 2 - 1] + v[v.length / 2]) / 2;
};
const PERIODS = [{ k: "r1y", p: { years: 1 } }, { k: "r3y", p: { years: 3 } }, { k: "r5y", p: { years: 5 } }];

/** A fund's returns and, on the fund's own NAV date, its benchmark's returns. */
function fundReturns(fund) {
  const a = fund.series ? anchorNav(fund.series) : null;
  const out = { fund: {}, index: {} };
  for (const { k, p } of PERIODS) {
    out.fund[k] = a ? trailingReturn(fund.series, p, a) : null;
    const ia = fund.benchmarkSeries && a ? anchorNav(fund.benchmarkSeries, a.date) : null;
    out.index[k] = ia ? trailingReturn(fund.benchmarkSeries, p, ia) : null;
  }
  return out;
}

/** The index most funds of the group are measured against. */
function mainIndex(funds) {
  const counts = new Map();
  for (const f of funds) if (f.benchmarkName && f.benchmarkSeries) counts.set(f.benchmarkName, (counts.get(f.benchmarkName) ?? 0) + 1);
  const [name] = [...counts.entries()].sort((a, b) => b[1] - a[1])[0] ?? [];
  if (!name) return null;
  const series = funds.find((f) => f.benchmarkName === name).benchmarkSeries;
  const a = anchorNav(series);
  return { name, returns: Object.fromEntries(PERIODS.map(({ k, p }) => [k, a ? trailingReturn(series, p, a) : null])) };
}

export function groupBySector(funds) {
  const groups = new Map();
  for (const f of funds) {
    const s = sectorOf(f);
    if (!groups.has(s.key)) groups.set(s.key, { ...s, funds: [] });
    groups.get(s.key).funds.push(f);
  }
  return SECTORS.filter((s) => groups.has(s.key)).map((s) => groups.get(s.key));
}

export function sectorTabs(groups, total, active, onPick) {
  const tab = (key, label, count, icon) => h("button", { type: "button", role: "tab", class: `fsc-sector-tab${active === key ? " is-on" : ""}`,
    "aria-selected": String(active === key), onclick: () => onPick(key) },
    Icon(icon, { size: 14, strokeWidth: 2 }), h("span", {}, label), h("b", {}, String(count)));
  return h("div", { class: "fsc-sectors", role: "tablist", "aria-label": "Sector" },
    tab(null, "All sectors", total, "layers"),
    ...groups.map((g) => tab(g.key, g.label, g.funds.length, g.icon)));
}

const tone = (v) => (v === null || v === undefined ? "" : v >= 0 ? " is-pos" : " is-neg");

export function sectorOverview(groups, onPick) {
  const rows = groups.map((g) => {
    const idx = mainIndex(g.funds);
    const rets = g.funds.map(fundReturns);
    const med = Object.fromEntries(PERIODS.map(({ k }) => [k, median(rets.map((r) => r.fund[k]))]));
    const best = g.funds.map((f, i) => ({ f, r: rets[i].fund.r3y })).filter((x) => x.r !== null).sort((a, b) => b.r - a.r)[0] ?? null;
    const edge = med.r3y !== null && idx?.returns.r3y != null ? med.r3y - idx.returns.r3y : null;
    return h("tr", { class: "fsc-sector-row", tabindex: "0", role: "button", onclick: () => onPick(g.key),
      onkeydown: (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onPick(g.key); } } },
      h("th", {}, h("span", { class: "fsc-sector-name" }, Icon(g.icon, { size: 14 }), g.label), h("small", {}, idx?.name ?? "Own benchmarks")),
      h("td", {}, String(g.funds.length)),
      h("td", {}, pct(idx?.returns.r1y)), h("td", {}, pct(idx?.returns.r3y)), h("td", {}, pct(idx?.returns.r5y)),
      h("td", {}, h("b", {}, pct(med.r3y))),
      h("td", { class: `fsc-sector-edge${tone(edge)}` }, pp(edge)),
      h("td", { class: "fsc-sector-best" }, best ? h("span", {}, best.f.name, h("small", {}, ` ${pct(best.r)}`)) : DASH));
  });
  return h("section", { class: "fsc-sector-card" },
    h("div", { class: "fsc-sector-card-head" }, h("h3", {}, "Sector overview"), h("p", {}, "Each sector's index against the median fund in it. Click a sector to see its funds.")),
    h("div", { class: "fsc-sector-wrap" }, h("table", { class: "fsc-sector-table" },
      h("thead", {}, h("tr", {}, h("th", {}, "Sector · index"), h("th", {}, "Funds"), h("th", {}, "Index 1Y"), h("th", {}, "Index 3Y"), h("th", {}, "Index 5Y"),
        h("th", {}, "Median fund 3Y"), h("th", {}, "vs index 3Y"), h("th", {}, "Best fund · 3Y"))),
      h("tbody", {}, rows))));
}

export function sectorComparison(funds, label) {
  const idx = mainIndex(funds);
  const rows = funds.map((f) => ({ f, r: fundReturns(f) }))
    .sort((a, b) => (b.r.fund.r3y ?? -9) - (a.r.fund.r3y ?? -9));
  const ex = (r, k) => (r.fund[k] !== null && r.index[k] !== null ? r.fund[k] - r.index[k] : null);
  return h("section", { class: "fsc-sector-card" },
    h("div", { class: "fsc-sector-card-head" }, h("h3", {}, `${label} — funds vs benchmark`),
      h("p", {}, "Each fund against its own benchmark on the fund's latest NAV date. Sorted by 3-year return.")),
    h("div", { class: "fsc-sector-wrap" }, h("table", { class: "fsc-sector-table" },
      h("thead", {}, h("tr", {}, h("th", {}, "Fund · benchmark"), h("th", {}, "1Y"), h("th", {}, "3Y"), h("th", {}, "5Y"), h("th", {}, "vs index 1Y"), h("th", {}, "vs index 3Y"), h("th", {}, "vs index 5Y"))),
      h("tbody", {},
        idx ? h("tr", { class: "is-index" }, h("th", {}, h("span", { class: "fsc-sector-name" }, Icon("trend", { size: 14 }), idx.name), h("small", {}, "Sector index")),
          h("td", {}, pct(idx.returns.r1y)), h("td", {}, pct(idx.returns.r3y)), h("td", {}, pct(idx.returns.r5y)), h("td", {}, DASH), h("td", {}, DASH), h("td", {}, DASH)) : null,
        rows.map(({ f, r }) => h("tr", {},
          h("th", {}, h("b", {}, f.name), h("small", {}, f.benchmarkName ?? "Benchmark not mapped")),
          h("td", {}, pct(r.fund.r1y)), h("td", {}, h("b", {}, pct(r.fund.r3y))), h("td", {}, pct(r.fund.r5y)),
          ...["r1y", "r3y", "r5y"].map((k) => h("td", { class: `fsc-sector-edge${tone(ex(r, k))}` }, pp(ex(r, k))))))))));
}
