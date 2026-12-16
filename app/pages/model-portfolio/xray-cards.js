/**
 * Portfolio Builder — the X-ray cards shown for every basket option and for a Custom portfolio (owner, 2026-12-16):
 *
 * healthCard(columns)          the research-desk checks side by side: [{ key, title, checks }]  (xray.js healthChecks)
 * overlapCard(columns, ui)     fund-to-fund overlap heatmap; click a cell for the stocks in common.
 *                              columns: [{ key, title, matrix }]; ui: { tab, pair, set(change) } — kept by the caller
 * riskCard(rows, note)         3-year risk ratios: [{ label, color, fig }] with fig = riskMetrics() output
 * factsCard(columns)           each fund's size, age, riskometer, exit load and manager: [{ key, title, lines }]
 *                              lines: [{ label, category, cls, weight, fund, meta }]
 */

import { h } from "../../../design-system/components/dom.js";
import { Icon } from "../../../design-system/components/icons.js";
import { DASH, formatDate } from "../../shared/format.js";
import { overlapBand } from "../../../calculation-engine/model-portfolio/xray.js";

const pct = (v, d = 1) => (Number.isFinite(v) ? `${(v * 100).toFixed(d)}%` : DASH);
const fix = (v, d = 2) => (Number.isFinite(v) ? v.toFixed(d) : DASH);
const short = (name) => name.replace(/\s*\((erstwhile|formerly)[^)]*\)/i, "").replace(/\s+-\s+Direct.*$/i, "").replace(/\s+Fund$/i, "");
const titleish = (s) => (s && s === s.toUpperCase() ? s.toLowerCase().replace(/\b[a-z]/g, (c) => c.toUpperCase()) : s);
const STATUS = { pass: ["checkCircle", "Good"], watch: ["info", "Watch"], flag: ["alert", "Review"] };

function card(title, sub, ...body) {
  return h("section", { class: "mp-card mp-xr" },
    h("div", { class: "mp-card-head" }, h("div", {}, h("h3", {}, title), sub ? h("p", {}, sub) : null)), ...body);
}

// ─── Health check ────────────────────────────────────────────────────────────

export function healthCard(columns) {
  const tally = (checks) => ({ pass: checks.filter((c) => c.status === "pass").length, total: checks.length });
  return card("Portfolio Health Check", "The checks a research desk runs before a portfolio goes to clients — diversification, overlap, concentration, track record and fund size.",
    h("div", { class: `mp-hx-cols${columns.length > 1 ? " is-two" : ""}` }, columns.map((c) => {
      if (!c.checks) return h("div", { class: "mp-hx-col" }, h("div", { class: "mp-empty" }, Icon("refresh", { size: 14 }), " Checking…"));
      const t = tally(c.checks);
      return h("div", { class: "mp-hx-col" },
        columns.length > 1 || c.title ? h("div", { class: "mp-hx-head" }, h("b", {}, c.title), h("span", { class: `mp-hx-score${t.pass === t.total ? " is-all" : ""}` }, `${t.pass} / ${t.total} good`)) : null,
        h("ul", { class: "mp-hx-list" }, c.checks.map((x) => h("li", { class: `mp-hx is-${x.status}` },
          h("span", { class: "mp-hx-icon", title: STATUS[x.status][1] }, Icon(STATUS[x.status][0], { size: 15 })),
          h("div", { class: "mp-hx-text" }, h("span", {}, h("b", {}, x.label), h("em", {}, x.value)), h("small", {}, x.detail))))));
    })));
}

// ─── Overlap ─────────────────────────────────────────────────────────────────

export function overlapCard(columns, ui) {
  const tabs = columns.length > 1 ? h("div", { class: "mp-seg is-small" }, columns.map((c) =>
    h("button", { type: "button", class: ui.tab === c.key ? "is-on" : "", onclick: () => ui.set({ tab: c.key, pair: null }) }, c.title))) : null;
  const col = columns.find((c) => c.key === ui.tab) ?? columns[0];
  const m = col?.matrix;
  const head = h("div", { class: "mp-card-head" },
    h("div", {}, h("h3", {}, "Fund Overlap"), h("p", {}, "How much of each pair of equity funds is invested in the same stocks (each fund's equity = 100%). Low overlap means every fund adds something different. Click a square for the stocks in common.")),
    tabs);
  if (m === undefined) return h("section", { class: "mp-card mp-xr" }, head, h("div", { class: "mp-empty" }, Icon("refresh", { size: 14 }), " Reading the funds' holdings…"));
  if (!m) return h("section", { class: "mp-card mp-xr" }, head, h("div", { class: "mp-note" }, Icon("info", { size: 14 }), h("span", {}, "Overlap needs at least two equity or hybrid funds with disclosed stock holdings.")));

  const n = m.funds.length;
  const sel = ui.pair && ui.pair.i < n && ui.pair.j < n ? ui.pair : { i: m.max.i, j: m.max.j };
  const name = (f) => f.category ?? short(f.label);
  const grid = h("div", { class: "mp-ov-grid", style: { "--n": String(n) }, role: "grid", "aria-label": "Overlap between each pair of funds" },
    h("span", { class: "mp-ov-corner" }),
    ...m.funds.map((f, j) => h("span", { class: "mp-ov-colhead", title: f.label }, h("b", {}, String(j + 1)))),
    ...m.funds.flatMap((f, i) => [
      h("span", { class: "mp-ov-rowhead", title: f.label }, h("b", {}, String(i + 1)), h("span", {}, name(f))),
      ...m.funds.map((g, j) => {
        if (i === j) return h("span", { class: "mp-ov-cell is-self", "aria-hidden": "true" });
        const c = m.cell(i, j);
        const on = (sel.i === i && sel.j === j) || (sel.i === j && sel.j === i);
        return h("button", { type: "button", class: `mp-ov-cell is-${overlapBand(c.overlap)}${on ? " is-on" : ""}`, style: { "--v": String(Math.min(1, c.overlap / 0.6)) },
          title: `${f.label} × ${g.label}: ${pct(c.overlap, 0)} · ${c.count} stocks in common`, onclick: () => ui.set({ pair: { i, j } }) }, `${Math.round(c.overlap * 100)}`);
      }),
    ]));
  const c = m.cell(sel.i, sel.j);
  const a = m.funds[sel.i], b = m.funds[sel.j];
  const maxW = Math.max(...c.shared.map((s) => s.weight), 0.01);
  const detail = h("div", { class: "mp-ov-detail" },
    h("div", { class: "mp-ov-pair" },
      h("span", { class: `mp-ov-big is-${overlapBand(c.overlap)}` }, pct(c.overlap, 0)),
      h("div", {}, h("b", {}, short(a.label)), h("em", {}, "and"), h("b", {}, short(b.label)),
        h("small", {}, `${c.count} stocks in common · ${overlapBand(c.overlap)} overlap`))),
    c.shared.length ? h("ol", { class: "mp-ov-shared" }, c.shared.map((s) => h("li", {},
      h("span", {}, titleish(s.name)), h("span", { class: "mp-lt-co-bar" }, h("i", { style: { width: `${(s.weight / maxW) * 100}%` } })), h("b", {}, `${s.weight.toFixed(1)}%`))))
      : h("p", { class: "mp-cx-hint" }, "These two funds hold no stock in common."));
  const legendRow = h("div", { class: "mp-ov-legend" },
    h("span", {}, h("i", { class: "is-low" }), "Below 25% · low"), h("span", {}, h("i", { class: "is-moderate" }), "25–50% · moderate"), h("span", {}, h("i", { class: "is-high" }), "50%+ · high"),
    h("span", { class: "mp-ov-avg" }, "Average overlap ", h("b", {}, pct(m.avg, 0))));
  return h("section", { class: "mp-card mp-xr" }, head,
    h("div", { class: "mp-ov" }, h("div", { class: "mp-chart-scroll" }, grid), detail),
    legendRow,
    h("p", { class: "mp-foot" }, `From each fund's latest disclosed portfolio${m.asOn ? ` (${formatDate(`${m.asOn}-01`).replace(/^\d+\s/, "")})` : ""}. The figure under a pair is the smaller of the two funds' weights, added up over every stock they share — the same measure as the Portfolio Analysis report. Arbitrage, debt and gold are not compared.`));
}

// ─── Risk ratios ─────────────────────────────────────────────────────────────

const RISK_ROWS = [
  { k: "stdDev", label: "Volatility (std. dev.)", f: (v) => pct(v), hint: "How much returns swing in a year. Lower is steadier.", better: "low" },
  { k: "sharpe", label: "Sharpe ratio", f: (v) => fix(v), hint: "Return above the risk-free rate for each unit of volatility. Higher is better.", better: "high" },
  { k: "sortino", label: "Sortino ratio", f: (v) => fix(v), hint: "Like Sharpe, but only falls count as risk. Higher is better.", better: "high" },
  { k: "beta", label: "Beta", f: (v) => fix(v), hint: "Moves with the market: 1 = like the index, below 1 = calmer.", better: "low" },
  { k: "alpha", label: "Alpha (p.a.)", f: (v) => pct(v), hint: "Return beyond what its beta to the index explains. Higher is better.", better: "high" },
];

export function riskCard(rows, note) {
  const ready = rows.filter((r) => r.fig);
  const head = h("div", { class: "mp-card-head" }, h("div", {}, h("h3", {}, "Risk & Return Ratios"), h("p", {}, "Last 36 months, month by month — the ratios fund-rating agencies use to compare portfolios.")));
  if (!rows.length || rows.some((r) => r.fig === undefined)) return h("section", { class: "mp-card mp-xr" }, head, h("div", { class: "mp-empty" }, Icon("refresh", { size: 14 }), " Calculating…"));
  if (!ready.length) return h("section", { class: "mp-card mp-xr" }, head, h("div", { class: "mp-note" }, Icon("info", { size: 14 }), h("span", {}, "Not enough monthly history yet (some funds are younger than three years).")));
  const best = (row) => {
    const vals = ready.filter((r) => !r.index).map((r) => r.fig[row.k]).filter(Number.isFinite);
    if (vals.length < 2) return null;
    return row.better === "low" ? Math.min(...vals) : Math.max(...vals);
  };
  return h("section", { class: "mp-card mp-xr" }, head,
    h("div", { class: "mp-table-wrap" }, h("table", { class: "mp-table mp-risk" },
      h("thead", {}, h("tr", {}, h("th", { class: "is-name" }, ""), ...ready.map((r) => h("th", {}, r.label)))),
      h("tbody", {}, RISK_ROWS.map((row) => {
        const top = best(row);
        return h("tr", {}, h("th", { class: "is-name" }, h("b", {}, row.label), h("small", {}, row.hint)),
          ...ready.map((r) => { const v = r.fig[row.k]; return h("td", { class: !r.index && top !== null && v === top ? "is-best" : "" }, r.index && row.k === "alpha" ? DASH : row.f(v)); }));
      })))),
    h("p", { class: "mp-foot" }, note ?? "Risk-free rate as on the Fund Scorecard. Today's funds held for the whole period, weights reset monthly. Debt lines without a NAV use category-average returns."));
}

// ─── Fund facts ──────────────────────────────────────────────────────────────

const years = (iso) => {
  if (!iso) return DASH;
  const y = (Date.now() - Date.parse(`${iso}T00:00:00Z`)) / (365.25 * 864e5);
  return y >= 1 ? `${Math.floor(y)} yrs` : `${Math.max(1, Math.round(y * 12))} mo`;
};
const aum = (v) => (Number.isFinite(v) ? `₹${Math.round(v).toLocaleString("en-IN")} Cr` : DASH);
const RISKO = { "Low": 1, "Low to Moderate": 2, "Moderate": 3, "Moderately High": 4, "High": 5, "Very High": 6 };

export function factsCard(columns) {
  const tabsNeeded = columns.length > 1;
  const body = columns.map((c) => h("div", { class: "mp-facts-col" },
    tabsNeeded ? h("h4", {}, c.title) : null,
    h("div", { class: "mp-table-wrap" }, h("table", { class: "mp-table mp-facts-t" },
      h("thead", {}, h("tr", {}, ["Fund", "Weight", "AUM", "Age", "Riskometer", "Exit load"].map((t, i) => h("th", { class: i ? "" : "is-name" }, t)))),
      h("tbody", {}, c.lines.map((l) => {
        const m = l.meta ?? {};
        const level = RISKO[m.riskometer] ?? 0;
        return h("tr", {},
          h("th", { class: "is-name" }, h("span", { class: `mp-hc-cat is-${l.cls}` }, l.category), h("b", { title: l.fund?.name ?? "" }, l.fund ? short(l.fund.name) : l.label),
            m.manager ? h("small", {}, m.manager) : null),
          h("td", {}, h("b", {}, `${Number.isInteger(l.weight) ? l.weight : l.weight.toFixed(1)}%`)),
          h("td", { class: Number.isFinite(m.aum) && m.aum < 500 ? "is-warn" : "" }, aum(m.aum)),
          h("td", {}, years(m.inception)),
          h("td", {}, m.riskometer ? h("span", { class: "mp-risko", title: m.riskometer }, h("span", { class: "mp-risko-bar" }, [1, 2, 3, 4, 5, 6].map((k) => h("i", { class: k <= level ? `is-on is-l${level}` : "" }))), h("small", {}, m.riskometer)) : DASH),
          h("td", { class: "mp-facts-exit" }, m.exitLoad ?? (l.fund ? DASH : "Nil")));
      }))))));
  return card("Fund Facts", "Size, age, SEBI riskometer, exit load and fund manager of every fund — from the fund houses' latest factsheets.",
    h("div", { class: `mp-facts-grid${tabsNeeded ? " is-two" : ""}` }, ...body));
}
