/**
 * Portfolio Builder (formerly Model Portfolios) — five risk-profile baskets (two options each) and a Custom Portfolio
 * builder. The "Portfolio Builder" button asks the client's and advisor's names (glass pop-up) and makes the client PDF
 * of a basket (portfolio-pdf.js), exactly as it is set on the page. The button sits in the selector, just above Custom.
 *
 * Fixed line-up (owner, 2026-12-10): each basket's funds are set by the admin once a quarter (Jan–Mar, Apr–Jun, Jul–Sep,
 * Oct–Dec) and kept on the server (/api/model-portfolio-picks); admin and team see the same funds, re-read every minute
 * and whenever the tab comes back. Figures (NAVs, returns, every analysis) stay live. Only the admin login, with the
 * edit password, can change the funds ("Change funds"). Before a basket is fixed, the automatic selection is shown.
 *
 * Basket view: allocation donut with Debt / Commodity switches (a switched-off sleeve moves to equity; the equity
 * category split stays as in the logic) → Option A | Option B holdings → historical performance of both options against the basket's
 * benchmark and NIFTY 500 → equity market-cap look-through → bear-phase drawdowns (click a phase for its chart).
 * Custom view: pick a category → choose from its top 5 funds (3Y / 5Y returns) → set % → Lumpsum or SIP amount →
 * returns against NIFTY 500 with charts. It can start from any basket (owner, 2026-12-15): "Start from a model basket" in
 * Custom, or "Customise Option A / B" on a basket, loads that option's funds and weights exactly as the page shows them.
 */

import { h } from "../../design-system/components/dom.js";
import { Icon } from "../../design-system/components/icons.js";
import { DASH, formatDate, todayIso } from "../shared/format.js";
import { printElement } from "../shared/print.js";
import { loadFundHoldings, loadFundMetadata, loadModelPicks } from "../shared/market-data.js";
import { quarterEnd, quarterLabel } from "./model-portfolio/quarters.js";
import { builderDialog } from "./model-portfolio/builder-dialog.js";
import { lineupEditor } from "./model-portfolio/lineup-editor.js";
import { applyLineup } from "../../calculation-engine/model-portfolio/lineup.js";
import { renderPortfolioPdf } from "./model-portfolio/portfolio-pdf.js";
import { liveBand } from "../shared/live-band.js";
import { ROUTES } from "../shared/site-config.js";
import { MODEL_PORTFOLIOS, APPROX_ANNUAL_RETURN, GOLD_FOF_SLUG, GOLD_TOP_N, REQUIRE_FIVE_YEAR_RECORD, SECOND_SECTOR_SLUG, equityLookThrough } from "../../calculation-engine/model-portfolio/config.js";
import { categoryFunds, loadBasketFunds, loadFixedOption, optionSlugs } from "./model-portfolio/portfolio-data.js";
import { lookThrough, optionLines } from "./model-portfolio/look-through.js";
import { lineWeights, weightMap } from "../../calculation-engine/model-portfolio/weights.js";
import { DEBT_LINES, backtest, bearPhases, effectiveAllocation, loadBacktestInputs, portfolioSlots, riskFigures, simulate } from "./model-portfolio/portfolio-backtest.js";
import { UNIVERSE_GROUPS, classOf, fundForCode, listFor, searchFunds, universeGroup } from "./model-portfolio/fund-universe.js";
import { healthChecks, overlapMatrix } from "../../calculation-engine/model-portfolio/xray.js";
import { factsCard, healthCard, overlapCard, riskCard } from "./model-portfolio/xray-cards.js";
import { EQUITY_CATEGORIES } from "./fund-research/research-config.js";
import { HYBRID_CATEGORIES } from "./fund-scorecard/scorecard-config.js";

const PLAN = "Direct";
const CAT_NAMES = {
  ...Object.fromEntries([...EQUITY_CATEGORIES, ...HYBRID_CATEGORIES].map((c) => [c.slug, c.name])),
  [SECOND_SECTOR_SLUG]: "Sectoral · 2nd sector", [GOLD_FOF_SLUG]: "Gold FoF", shortDuration: "Short Duration", liquid: "Liquid",
};
const catName = (slug) => CAT_NAMES[slug] ?? universeGroup(slug)?.name ?? slug;
const EQUITY_SLUGS = new Set(EQUITY_CATEGORIES.map((c) => c.slug));
const assetClass = (slug) => (EQUITY_SLUGS.has(slug) || slug === SECOND_SECTOR_SLUG ? "equity"
  : slug === GOLD_FOF_SLUG ? "commodity" : ["arbitrage", "shortDuration", "liquid", "short-duration"].includes(slug) ? "debt" : classOf(slug) ?? "hybrid");

const CLASS_META = {
  equity:    { label: "Equity",    color: "var(--navy)" },
  hybrid:    { label: "Hybrid",    color: "var(--teal)" },
  debt:      { label: "Debt",      color: "var(--steel)" },
  commodity: { label: "Commodity", color: "var(--amber)" },
};
const LINE = {
  A: "var(--navy)",
  B: "color-mix(in srgb, var(--navy) 50%, var(--surface))",
  bench: "color-mix(in srgb, var(--text-muted) 75%, var(--surface))",
  n50: "var(--text-muted)",
  n500: "color-mix(in srgb, var(--text-secondary) 80%, var(--surface))",
  n500Bar: "color-mix(in srgb, var(--text-muted) 40%, var(--surface))",
  invested: "color-mix(in srgb, var(--text-muted) 60%, var(--surface))",
};

const pct = (v, d = 1) => (v === null || v === undefined || Number.isNaN(v) ? DASH : `${(v * 100).toFixed(d)}%`);
const signed = (v, d = 1) => (v === null || v === undefined ? DASH : `${v >= 0 ? "+" : ""}${(v * 100).toFixed(d)}`);
const inr = (v) => (v === null || v === undefined ? DASH : `₹${Math.round(v).toLocaleString("en-IN")}`);
const inrShort = (v) => (v >= 1e7 ? `₹${(v / 1e7).toFixed(2)} Cr` : v >= 1e5 ? `₹${(v / 1e5).toFixed(2)} L` : inr(v));
const num = (v, d = 1) => (Number.isInteger(v) ? String(v) : v.toFixed(d));

function amcHue(amc) {
  let x = 0;
  for (const ch of amc) x = (x * 31 + ch.charCodeAt(0)) & 0xffff;
  return x % 360;
}
function amcBadge(amc) {
  const initials = amc.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join("");
  return h("span", { class: "mp-amc", style: { "--hue": String(amcHue(amc)) }, title: amc }, initials);
}
const scoreTone = (s) => (s >= 75 ? "q1" : s >= 50 ? "q2" : s >= 25 ? "q3" : "q4");

// ─── Small SVG charts ────────────────────────────────────────────────────────

/** Donut of { label, value, color }[]; centre shows `centre` text. */
function donut(segments, { size = 168, thickness = 26, centre = "", sub = "" } = {}) {
  const r = (size - thickness) / 2, c = size / 2, circ = 2 * Math.PI * r;
  const total = segments.reduce((a, s) => a + s.value, 0) || 1;
  let offset = 0;
  const arcs = segments.filter((s) => s.value > 0).map((s) => {
    const len = (s.value / total) * circ;
    const gap = segments.filter((x) => x.value > 0).length > 1 ? 2 : 0;
    const arc = h("circle", { cx: c, cy: c, r, fill: "none", stroke: s.color, "stroke-width": thickness,
      "stroke-dasharray": `${Math.max(len - gap, 0)} ${circ}`, "stroke-dashoffset": String(-offset), transform: `rotate(-90 ${c} ${c})`, class: "mp-donut-arc" },
    h("title", {}, `${s.label}: ${num(s.value)}%`));
    offset += len;
    return arc;
  });
  return h("svg", { viewBox: `0 0 ${size} ${size}`, class: "mp-donut", role: "img", "aria-label": segments.map((s) => `${s.label} ${num(s.value)}%`).join(", ") },
    h("circle", { cx: c, cy: c, r, fill: "none", stroke: "var(--border)", "stroke-width": thickness }),
    ...arcs,
    h("text", { x: c, y: c - 2, "text-anchor": "middle", class: "mp-donut-big" }, centre),
    h("text", { x: c, y: c + 16, "text-anchor": "middle", class: "mp-donut-sub" }, sub));
}

function legend(items) {
  return h("div", { class: "mp-legend" }, items.map((i) =>
    h("span", { class: `mp-legend-item${i.dashed ? " is-dashed" : ""}${i.dotted ? " is-dotted" : ""}` }, h("i", { style: { "--c": i.color } }), i.label, i.value !== undefined ? h("b", {}, i.value) : null)));
}

/**
 * Line chart. series: [{ key, label, color, values: (number|null)[], dashed? }], dates: string[].
 * opts: { height, format(v), base (dashed reference line), shadeUntil (index: shade 0..i as the phase) }
 */
function lineChart(series, dates, opts = {}) {
  const W = 1100, H = opts.height ?? 220, L = 62, R = 16, T = 12, B = 28;
  const pw = W - L - R, ph = H - T - B;
  const all = series.flatMap((s) => s.values).filter((v) => v !== null && Number.isFinite(v));
  if (all.length < 2) return h("div", { class: "mp-empty" }, "Not enough history to draw this chart.");
  let lo = Math.min(...all), hi = Math.max(...all);
  if (opts.base !== undefined) { lo = Math.min(lo, opts.base); hi = Math.max(hi, opts.base); }
  const pad = (hi - lo) * 0.08 || 1; lo -= pad; hi += pad;
  const x = (i) => L + (i / Math.max(dates.length - 1, 1)) * pw;
  const y = (v) => T + ph - ((v - lo) / (hi - lo)) * ph;
  const fmt = opts.format ?? ((v) => v.toFixed(0));

  const grid = [0, 1, 2, 3, 4].map((k) => {
    const v = lo + (k / 4) * (hi - lo);
    return h("g", {}, h("line", { x1: L, x2: W - R, y1: y(v), y2: y(v), class: "mp-grid" }),
      h("text", { x: L - 8, y: y(v) + 4, "text-anchor": "end", class: "mp-axis" }, fmt(v)));
  });
  const ticks = [...new Set([0, Math.round((dates.length - 1) / 3), Math.round((2 * (dates.length - 1)) / 3), dates.length - 1])]
    .map((i) => h("text", { x: x(i), y: H - 8, "text-anchor": i === 0 ? "start" : i === dates.length - 1 ? "end" : "middle", class: "mp-axis" }, formatMonth(dates[i])));
  const shade = opts.shadeUntil !== undefined
    ? h("rect", { x: L, y: T, width: Math.max(x(opts.shadeUntil) - L, 0), height: ph, class: "mp-shade" }) : null;
  const base = opts.base !== undefined ? h("line", { x1: L, x2: W - R, y1: y(opts.base), y2: y(opts.base), class: "mp-baseline" }) : null;
  const paths = series.map((s) => {
    let d = "", pen = false;
    s.values.forEach((v, i) => {
      if (v === null || !Number.isFinite(v)) { pen = false; return; }
      d += `${pen ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)}`; pen = true;
    });
    return h("path", { d, fill: "none", style: { stroke: s.color }, "stroke-width": s.key === "A" || s.key === "port" ? 2.4 : 1.8, class: `mp-line${s.dashed ? " is-dashed" : ""}${s.dotted ? " is-dotted" : ""}` });
  });
  // Hover: one column per date with a native tooltip listing every line's value.
  const colW = pw / Math.max(dates.length - 1, 1);
  const hover = dates.map((d, i) => h("rect", { x: x(i) - colW / 2, y: T, width: colW, height: ph, class: "mp-hit" },
    h("title", {}, [formatDate(d), ...series.map((s) => `${s.label}: ${s.values[i] === null || s.values[i] === undefined ? DASH : fmt(s.values[i])}`)].join("\n"))));
  return h("div", { class: "mp-chart-scroll" }, h("svg", { viewBox: `0 0 ${W} ${H}`, class: "mp-chart", role: "img", "aria-label": opts.label ?? "Line chart" },
    shade, ...grid, base, ...paths, ...ticks, ...hover));
}

function formatMonth(iso) {
  if (!iso) return "";
  const [y, m] = iso.split("-");
  return `${["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][Number(m) - 1]} ${y.slice(2)}`;
}

/** Grouped bars: groups [{ label, bars: [{ key, label, color, value }] }] — values are ratios (CAGR). */
function groupedBars(groups) {
  const W = 1100, H = 205, L = 46, R = 10, T = 24, B = 26;
  const vals = groups.flatMap((g) => g.bars.map((b) => b.value)).filter((v) => v !== null);
  if (!vals.length) return h("div", { class: "mp-empty" }, "Not enough history yet.");
  const hi = Math.max(0, ...vals) * 1.15 || 0.01, lo = Math.min(0, ...vals) * 1.15;
  const ph = H - T - B, gw = (W - L - R) / groups.length;
  const y = (v) => T + ph - ((v - lo) / (hi - lo)) * ph;
  const ticks = [0, 1, 2, 3, 4].map((k) => lo + (k / 4) * (hi - lo));
  const bars = groups.flatMap((g, gi) => {
    const n = g.bars.length, bw = Math.min(22, (gw - 40) / n), x0 = L + gi * gw + (gw - bw * n - 3 * (n - 1)) / 2;
    return [
      ...g.bars.map((b, bi) => {
        if (b.value === null) return null;
        const top = y(Math.max(b.value, 0)), height = Math.max(Math.abs(y(b.value) - y(0)), 1.5);
        const cx = x0 + bi * (bw + 3) + bw / 2;
        const labelY = b.value >= 0 ? top - 5 : top + height + 12;
        return h("g", {},
          h("rect", { x: x0 + bi * (bw + 3), y: top, width: bw, height, rx: 3, style: { fill: b.color }, class: "mp-bar" },
            h("title", {}, `${g.label} · ${b.label}: ${pct(b.value)}`)),
          h("text", { x: cx, y: labelY, "text-anchor": "middle", class: `mp-bar-value${b.key === "A" || b.key === "B" ? " is-strong" : ""}` }, (b.value * 100).toFixed(1)));
      }),
      h("text", { x: L + gi * gw + gw / 2, y: H - 8, "text-anchor": "middle", class: "mp-axis is-strong" }, g.label),
    ];
  });
  return h("div", { class: "mp-chart-scroll" }, h("svg", { viewBox: `0 0 ${W} ${H}`, class: "mp-chart", role: "img", "aria-label": "CAGR by period" },
    ...ticks.map((v) => h("g", {}, h("line", { x1: L, x2: W - R, y1: y(v), y2: y(v), class: v === 0 ? "mp-baseline" : "mp-grid" }),
      h("text", { x: L - 6, y: y(v) + 4, "text-anchor": "end", class: "mp-axis" }, `${(v * 100).toFixed(0)}%`))),
    ...bars));
}

// ─── Basket view parts ───────────────────────────────────────────────────────

function allocationSegments(alloc) {
  return [
    { key: "equity", label: "Equity", value: alloc.equity, color: CLASS_META.equity.color },
    { key: "hybrid", label: "Hybrid", value: alloc.hybrid, color: CLASS_META.hybrid.color },
    { key: "defensive", label: "Debt", value: alloc.defensive, color: CLASS_META.debt.color },
    { key: "gold", label: "Commodity", value: alloc.gold, color: CLASS_META.commodity.color },
  ];
}

function sleeveSwitch(label, on, sub, onToggle) {
  return h("button", { type: "button", class: `mp-switch${on ? " is-on" : ""}`, role: "switch", "aria-checked": String(on), onclick: onToggle },
    h("span", { class: "mp-switch-track" }, h("span", { class: "mp-switch-knob" })),
    h("span", { class: "mp-switch-text" }, h("b", {}, label), h("small", {}, on ? sub : "Off — moved to equity")));
}

/** The debt lines one by one (shown while Debt is on): a line switched off passes its share to the others. */
function debtLineSwitches(p, include, alloc, onToggleLine) {
  const lines = include.debtLines ?? {};
  const rounded = weightMap(p, "A", alloc);   // the same rounded shares as the holdings (debt is alike in A and B)
  const w = { arbitrage: rounded.arbitrage, shortDuration: rounded["short-duration"], liquid: rounded.liquid };
  return h("div", { class: "mp-debt-lines", role: "group", "aria-label": "Debt lines" },
    DEBT_LINES.map(({ key, label }) => {
      const on = lines[key] !== false;
      const share = on ? w[key] ?? 0 : 0;
      return h("button", { type: "button", class: `mp-debt-line${on ? " is-on" : ""}`, role: "switch", "aria-checked": String(on),
        title: on ? `Switch ${label} off — its share goes to the other debt lines` : `Switch ${label} back on`, onclick: () => onToggleLine(key) },
        h("span", { class: "mp-debt-line-box" }, on ? Icon("check", { size: 12 }) : null),
        h("span", {}, label), h("small", {}, on ? `${num(share)}%` : "Off"));
    }));
}

function hero(p, alloc, include, onToggle, onToggleLine) {
  const segs = allocationSegments(alloc);
  const linesOff = DEBT_LINES.filter(({ key }) => include.debtLines?.[key] === false).length;
  const changed = !include.debt || !include.commodity || linesOff > 0;
  const debtOn = include.debt && linesOff < DEBT_LINES.length;
  const debtSub = DEBT_LINES.filter(({ key }) => include.debtLines?.[key] !== false).map((l) => l.label.toLowerCase()).join(", ");
  return h("section", { class: "mp-hero", style: { "--accent": `var(--${p.accent})` } },
    h("div", { class: "mp-hero-text" },
      h("div", { class: "mp-hero-chips" },
        h("span", { class: "mp-chip is-accent" }, p.riskLabel),
        h("span", { class: "mp-chip" }, Icon("calendar", { size: 13 }), ` ${p.horizon}`),
        h("span", { class: "mp-chip" }, Icon("trend", { size: 13 }), ` vs ${p.benchmark.name}`)),
      h("h2", {}, p.name),
      h("p", {}, p.description),
      h("div", { class: "mp-switches" },
        h("div", { class: "mp-switches-title" }, "Tailor this basket"),
        p.allocation.defensive > 0 ? sleeveSwitch("Debt", debtOn, `${p.allocation.defensive}% · ${debtSub}`, () => onToggle("debt")) : null,
        p.allocation.gold > 0 ? sleeveSwitch("Commodity", include.commodity, `${p.allocation.gold}% · Gold Fund of Fund`, () => onToggle("commodity")) : null,
        p.allocation.defensive > 0 && debtOn ? debtLineSwitches(p, include, alloc, onToggleLine) : null,
        changed ? h("p", { class: "mp-switch-note" }, Icon("info", { size: 13 }), (linesOff && debtOn ? " A debt line switched off passes its share to the other debt lines (Debt stays the same). " : " ")
          + (!include.debt || !include.commodity || !debtOn ? "A switched-off sleeve's share is added to equity; the split between equity categories stays as in the logic. " : "")
          + "Every figure below is recalculated.") : null)),
    h("div", { class: "mp-hero-donut" },
      donut(segs, { centre: `${num(alloc.equity)}%`, sub: "Equity" }),
      legend(segs.map((s) => ({ label: s.label, color: s.color, value: `${num(s.value)}%` })))));
}

const scorecardHref = (slug) => (EQUITY_SLUGS.has(slug) || HYBRID_CATEGORIES.some((c) => c.slug === slug) ? `${ROUTES.FUND_SCORECARD}/${slug}`
  : slug === SECOND_SECTOR_SLUG ? `${ROUTES.FUND_SCORECARD}/sectoral-thematic` : null);

/** Small ring showing a holding's share of the whole portfolio. */
function weightRing(weight, cls) {
  const r = 19, c = 2 * Math.PI * r;
  return h("span", { class: `mp-ring is-${cls}`, title: `${num(weight)}% of the portfolio` },
    h("svg", { viewBox: "0 0 46 46", "aria-hidden": "true" },
      h("circle", { cx: 23, cy: 23, r, class: "mp-ring-track" }),
      h("circle", { cx: 23, cy: 23, r, class: "mp-ring-fill", "stroke-dasharray": `${Math.max((weight / 100) * c, 1.5)} ${c}`, transform: "rotate(-90 23 23)" })),
    h("b", {}, `${num(weight)}%`));
}

const metric = (label, value) => h("span", { class: "mp-hc-metric" }, h("small", {}, label), h("b", {}, value));

/** One holding card. fund: FundInfo | null | undefined (loading). */
function holdingCard({ slug, weight, fund, reason, role }) {
  const cls = assetClass(slug);
  const eyebrow = h("span", { class: `mp-hc-cat is-${cls}` }, catName(slug), role ? h("em", {}, role === "core" ? "Core" : "Satellite") : null);
  if (fund === undefined) {
    return h("div", { class: `mp-hc is-${cls} is-loading` }, weightRing(weight, cls),
      h("div", { class: "mp-hc-body" }, eyebrow, h("span", { class: "mp-skel" }), h("span", { class: "mp-skel is-short" })));
  }
  if (!fund) {
    return h("div", { class: `mp-hc is-${cls} is-missing` }, weightRing(weight, cls),
      h("div", { class: "mp-hc-body" }, eyebrow, h("div", { class: "mp-hc-name is-muted" }, "No fund selected"),
        h("div", { class: "mp-hc-reason" }, Icon("alert", { size: 12 }), ` ${reason ?? "No rated fund is available."}`)));
  }
  const href = scorecardHref(slug);
  const sector = fund.sector && slug.startsWith("sectoral") ? fund.sector : null;
  return h("div", { class: `mp-hc is-${cls}` },
    weightRing(weight, cls),
    h("div", { class: "mp-hc-body" },
      eyebrow,
      h("div", { class: "mp-hc-name", title: fund.name }, fund.name),
      h("div", { class: "mp-hc-amc" }, amcBadge(fund.amc), h("span", {}, sector ? `${fund.amc} · ${sector}` : fund.amc))),
    h("div", { class: "mp-hc-side" },
      fund.score !== null && fund.score !== undefined
        ? h("span", { class: `mp-hc-score is-${scoreTone(fund.score)}`, title: `Fund Scorecard rank ${fund.rank}` }, h("b", {}, fund.score.toFixed(0)), h("small", {}, "Score"))
        : fund.rank ? h("span", { class: "mp-hc-score is-q2" }, h("b", {}, `#${fund.rank}`), h("small", {}, "By 3Y")) : null,
      h("div", { class: "mp-hc-metrics" }, metric("3Y", pct(fund.r3y)), metric("5Y", pct(fund.r5y))),
      href ? h("a", { href, class: "mp-hc-link", title: "Open in Fund Scorecard", "aria-label": `Open ${catName(slug)} in Fund Scorecard` }, Icon("arrowRight", { size: 14 })) : null));
}

/** The debt sleeve as one card: the arbitrage fund plus the two estimated categories. */
function debtCard(def, w, arb, reason) {
  const rows = [
    { label: "Arbitrage", weight: w.arbitrage ?? 0,
      detail: arb === undefined ? "Loading…" : arb ? arb.name : (reason ?? "No rated fund"), amc: arb?.amc, ret: arb ? pct(arb.r3y) : null },
    { label: "Short Duration", weight: w["short-duration"] ?? 0, detail: `Category estimate · ${pct(APPROX_ANNUAL_RETURN.shortDuration)} p.a.`, est: true },
    { label: "Liquid", weight: w.liquid ?? 0, detail: `Category estimate · ${pct(APPROX_ANNUAL_RETURN.liquid)} p.a.`, est: true },
  ];
  return h("div", { class: "mp-hc is-debt is-group" },
    weightRing(def, "debt"),
    h("div", { class: "mp-hc-body" },
      h("span", { class: "mp-hc-cat is-debt" }, "Debt sleeve"),
      h("div", { class: "mp-debt-rows" }, rows.filter((r) => r.weight > 0).map((r) => h("div", { class: `mp-debt-row${r.est ? " is-est" : ""}` },
        h("b", {}, `${num(r.weight)}%`),
        h("span", { class: "mp-debt-label" }, r.label),
        h("span", { class: "mp-debt-detail", title: r.est ? "Debt categories are not yet rated in the Fund Scorecard; the performance figures use this category-average return." : r.detail },
          r.amc ? amcBadge(r.amc) : null, r.detail),
        r.ret ? h("span", { class: "mp-debt-ret" }, "3Y ", h("b", {}, r.ret)) : null)))));
}

function optionPanel(p, key, funds, alloc, perf) {
  const opt = p.equityOptions[key];
  const hybrid = p.hybrid[key];
  const reasons = funds?._reasons ?? {};
  const get = (slug) => (funds ? funds[slug] ?? null : undefined);
  const card = (slug, weight, role) => holdingCard({ slug, weight, fund: get(slug), reason: reasons[slug], role });
  const w = weightMap(p, key, alloc);   // each line's share, rounded to 2.5% steps (owner)

  // Weighted summary over the picked, scored funds.
  const holdings = [
    ...opt.categories.map(({ slug }) => ({ slug, weight: w[slug] ?? 0 })),
    { slug: hybrid, weight: alloc.hybrid }, { slug: "arbitrage", weight: w.arbitrage ?? 0 },
    { slug: GOLD_FOF_SLUG, weight: alloc.gold },
  ].filter((x) => x.weight > 0);
  const scored = holdings.map((x) => ({ ...x, f: funds?.[x.slug] })).filter((x) => x.f && x.f.score !== null && x.f.score !== undefined);
  const scoreW = scored.reduce((a, x) => a + x.weight, 0);
  const avgScore = scoreW ? scored.reduce((a, x) => a + x.f.score * x.weight, 0) / scoreW : null;
  const houses = funds ? new Set(holdings.map((x) => funds[x.slug]?.amc).filter(Boolean)).size : null;
  const r = (period) => perf?.find((x) => x.period === period)?.cagr ?? null;
  // A fund too young for the period is left out of that figure (the others reweighted): marked *, as in the performance table.
  const part = (period) => { const x = perf?.find((y) => y.period === period); return x && x.cagr !== null && x.coverage < 0.999; };
  const kpi = (period) => h("b", { title: part(period) ? "Excludes a fund without a record this long; the other funds are reweighted." : null },
    pct(r(period)), part(period) ? h("sup", {}, "*") : null);

  // Composition strip: one segment per holding, shaded by asset class.
  const strip = h("div", { class: "mp-strip", role: "img", "aria-label": "Allocation by holding" },
    [...opt.categories.map(({ slug }) => ({ slug, w: w[slug] ?? 0, cls: "equity" })),
      { slug: hybrid, w: alloc.hybrid, cls: "hybrid" }, { slug: "debt", w: alloc.defensive, cls: "debt" }, { slug: GOLD_FOF_SLUG, w: alloc.gold, cls: "commodity" }]
      .filter((s) => s.w > 0)
      .map((s) => h("span", { class: `is-${s.cls}`, style: { width: `${s.w}%` }, title: `${s.slug === "debt" ? "Debt" : catName(s.slug)}: ${num(s.w)}%` })));

  const section = (title, share, ...cards) => (share > 0 ? h("div", { class: "mp-sec" },
    h("div", { class: "mp-sec-title" }, h("span", {}, title), h("b", {}, `${num(share)}%`)),
    h("div", { class: "mp-hcs" }, ...cards)) : null);

  return h("article", { class: `mp-option is-${key.toLowerCase()}` },
    h("header", { class: "mp-option-head" },
      h("span", { class: "mp-option-letter" }, key),
      h("div", { class: "mp-option-title" }, h("small", {}, `Option ${key}`), h("h3", {}, opt.shortName), h("p", {}, opt.label))),
    h("div", { class: "mp-option-kpis" },
      h("div", {}, h("small", {}, "3Y CAGR"), kpi("3Y")),
      h("div", {}, h("small", {}, "5Y CAGR"), kpi("5Y")),
      h("div", {}, h("small", {}, "Avg. score"), h("b", {}, avgScore === null ? DASH : avgScore.toFixed(0))),
      h("div", {}, h("small", {}, "Fund houses"), h("b", {}, houses === null ? DASH : String(houses)))),
    h("div", { class: "mp-option-strip" }, strip),
    section("Equity", alloc.equity, ...opt.categories.map(({ slug, role }) => card(slug, w[slug] ?? 0, role))),
    section("Hybrid", alloc.hybrid, card(hybrid, alloc.hybrid)),
    section("Debt", alloc.defensive, debtCard(alloc.defensive, w, get("arbitrage"), reasons.arbitrage)),
    section("Commodity", alloc.gold, card(GOLD_FOF_SLUG, alloc.gold)));
}

function performanceCard(p, btA, btB) {
  const benchName = p.benchmark.name;
  const showN500 = p.benchmark.code !== "OB56";
  const head = h("div", { class: "mp-card-head" },
    h("div", {}, h("h3", {}, "Historical Performance — Option A vs Option B"),
      h("p", {}, `Annualised returns (CAGR) of today's selection, against ${benchName}${showN500 ? " and NIFTY 500" : ""}.`)),
    legend([{ label: "Option A", color: LINE.A }, { label: "Option B", color: LINE.B }, { label: benchName, color: LINE.bench },
      ...(showN500 ? [{ label: "NIFTY 500", color: LINE.n500Bar }] : [])]));
  if (!btA || !btB) return h("section", { class: "mp-card" }, head, h("div", { class: "mp-empty" }, Icon("refresh", { size: 14 }), " Calculating returns…"));
  const groups = btA.map((a, i) => ({ label: a.period, bars: [
    { key: "A", label: "Option A", color: LINE.A, value: a.cagr },
    { key: "B", label: "Option B", color: LINE.B, value: btB[i].cagr },
    { key: "bench", label: benchName, color: LINE.bench, value: a.benchCagr },
    ...(showN500 ? [{ key: "n500", label: "NIFTY 500", color: LINE.n500Bar, value: a.n500Cagr }] : []),
  ] }));
  const partial = [...btA, ...btB].some((r) => r.cagr !== null && r.coverage < 0.999);
  const cell = (r) => h("td", {}, h("b", {}, pct(r.cagr)), r.coverage < 0.999 && r.cagr !== null ? h("sup", {}, "*") : null,
    r.alpha !== null ? h("span", { class: `mp-alpha ${r.alpha >= 0 ? "is-pos" : "is-neg"}`, title: `vs ${benchName}` }, `${signed(r.alpha)} pp`) : null);
  return h("section", { class: "mp-card" }, head, groupedBars(groups),
    h("div", { class: "mp-table-wrap" }, h("table", { class: "mp-table" },
      h("thead", {}, h("tr", {}, h("th", {}, "Period"), h("th", {}, "Option A"), h("th", {}, "Option B"), h("th", {}, benchName), showN500 ? h("th", {}, "NIFTY 500") : null)),
      h("tbody", {}, btA.map((a, i) => h("tr", {}, h("th", {}, a.period), cell(a), cell(btB[i]), h("td", {}, pct(a.benchCagr)), showN500 ? h("td", {}, pct(a.n500Cagr)) : null))))),
    h("p", { class: "mp-foot" }, "Illustrative: today's funds held from the start of each period, no rebalancing. Short Duration and Liquid use category-average returns. Past performance does not guarantee future returns.",
      partial ? " * Some funds were launched later — their share is spread over the funds that existed then." : ""));
}

// ─── Equity look-through (real holdings) ────────────────────────────────────

const CAP_SEG = [
  { k: "large", label: "Large cap", color: "var(--navy)" },
  { k: "mid", label: "Mid cap", color: "var(--violet)" },
  { k: "small", label: "Small cap", color: "var(--green)" },
];
const pct1 = (v) => (Number.isFinite(v) ? `${v.toFixed(1)}%` : DASH);
const shortFund = (name) => name.replace(/\s*\((erstwhile|formerly)[^)]*\)/i, "").replace(/\s+Fund$/i, "");
const titleish = (s) => (s && s === s.toUpperCase() ? s.toLowerCase().replace(/\b[a-z]/g, (c) => c.toUpperCase()) : s);

function capBar(cap, { big = false } = {}) {
  return h("div", { class: `mp-lt-cap${big ? " is-big" : ""}` }, CAP_SEG.map((s) => (cap?.[s.k] > 0
    ? h("span", { style: { width: `${cap[s.k]}%`, "--c": s.color }, title: `${s.label}: ${pct1(cap[s.k])}` }, big && cap[s.k] >= 9 ? `${Math.round(cap[s.k])}%` : "")
    : null)));
}

function ltColumn(p, key, lt) {
  const head = h("div", { class: "mp-lt-head" }, h("span", { class: `mp-mc-letter is-${key.toLowerCase()}` }, key),
    h("div", {}, h("small", {}, `Option ${key}`), h("b", {}, p.equityOptions[key].shortName)));
  if (lt === undefined) return h("div", { class: "mp-lt-col" }, head, h("div", { class: "mp-empty" }, Icon("refresh", { size: 14 }), " Reading the funds' holdings…"));
  if (!lt?.marketCap) {
    // No disclosed holdings to read: the estimate from each category's mandate, clearly labelled.
    const est = equityLookThrough(p.equityOptions[key].categories);
    return h("div", { class: "mp-lt-col" }, head, capBar(est, { big: true }),
      h("div", { class: "mp-note" }, Icon("info", { size: 14 }), h("span", {}, "The funds' holdings could not be read right now, so this is an estimate from each category's SEBI mandate.")));
  }
  const sector = lt.sectors?.[0];
  const kpis = [
    { label: "Companies owned", value: String(lt.companyCount), hint: "Distinct companies across every fund's equity" },
    { label: "Top 10 weight", value: pct1(lt.top10), hint: "Share of the equity in the ten largest companies" },
    { label: "Largest sector", value: sector ? pct1(sector.pct) : DASH, sub: sector?.sector ?? "" },
    { label: "Equity in portfolio", value: lt.composition ? pct1(lt.composition.equity) : DASH, hint: "Look-through equity, hedged arbitrage counted as debt" },
  ];
  const maxContribution = Math.max(...lt.contributions.map((c) => c.equityPct), 1);
  return h("div", { class: "mp-lt-col" },
    head,
    h("div", { class: "mp-lt-kpis" }, kpis.map((k) => h("div", { title: k.hint ?? "" }, h("small", {}, k.label), h("b", {}, k.value), k.sub ? h("em", {}, k.sub) : null))),
    h("div", { class: "mp-lt-block" },
      h("h4", {}, "By company size"),
      capBar(lt.marketCap, { big: true }),
      h("div", { class: "mp-lt-caplegend" }, CAP_SEG.map((s) => h("span", {}, h("i", { style: { "--c": s.color } }), s.label, h("b", {}, pct1(lt.marketCap[s.k])))))),
    h("div", { class: "mp-lt-block" },
      h("h4", {}, "Where each fund's equity goes"),
      h("div", { class: "mp-lt-funds" }, lt.contributions.map((c) => h("div", { class: "mp-lt-fund" },
        h("div", { class: "mp-lt-fund-name", title: c.line.fund.name }, h("span", { class: `mp-hc-cat is-${assetClass(c.line.slug)}` }, catName(c.line.slug)), h("b", {}, shortFund(c.line.fund.name))),
        h("div", { class: "mp-lt-fund-bar" }, h("div", { style: { width: `${(c.equityPct / maxContribution) * 100}%` } }, capBar(c.cap))),
        h("b", { class: "mp-lt-fund-pct" }, pct1(c.equityPct)))))),
    h("div", { class: "mp-lt-split" },
      h("div", { class: "mp-lt-block" },
        h("h4", {}, "Top 10 companies"),
        h("ol", { class: "mp-lt-cos" }, lt.companies.slice(0, 10).map((c) => h("li", {},
          h("span", { class: "mp-lt-co" }, h("b", {}, titleish(c.name)), h("small", {}, [c.sector, c.cap && c.cap !== "foreign" ? `${c.cap} cap` : c.cap === "foreign" ? "overseas" : null].filter(Boolean).join(" · "))),
          h("span", { class: "mp-lt-co-bar" }, h("i", { style: { width: `${Math.min(100, (c.pct / lt.companies[0].pct) * 100)}%` } })),
          h("b", { class: "mp-lt-co-pct" }, pct1(c.pct)))))),
      h("div", { class: "mp-lt-block" },
        h("h4", {}, "Top sectors"),
        h("div", { class: "mp-lt-sectors" }, (lt.sectors ?? []).slice(0, 6).map((s) => h("div", {},
          h("span", {}, s.sector), h("span", { class: "mp-lt-co-bar" }, h("i", { style: { width: `${Math.min(100, (s.pct / lt.sectors[0].pct) * 100)}%` } })), h("b", {}, pct1(s.pct))))))));
}

function lookThroughCard(p, ltA, ltB) {
  const asOn = [ltA?.asOn, ltB?.asOn].filter(Boolean).sort().at(-1);
  return h("section", { class: "mp-card mp-lt" },
    h("div", { class: "mp-card-head" },
      h("div", {}, h("h3", {}, "Equity Look-Through — the companies you actually own"),
        h("p", {}, `Read through every fund's latest disclosed portfolio${asOn ? ` (${formatMonth(`${asOn}-01`)})` : ""}, weighted by its share of the option. Hedged arbitrage, short duration and liquid money count as debt.`)),
      legend(CAP_SEG.map((s) => ({ label: s.label, color: s.color })))),
    h("div", { class: "mp-lt-grid" }, ltColumn(p, "A", ltA), ltColumn(p, "B", ltB)),
    h("p", { class: "mp-foot" }, "Company size follows the SEBI / AMFI list (large: top 100, mid: 101–250, small: 251 onwards by market value). Percentages are of the option's equity, so they add up across funds that hold the same company."));
}

// ─── Bear-market drawdowns ───────────────────────────────────────────────────

let chartSeq = 0;

/** Running fall from the highest value so far (%), for the "Fall from peak" view. */
const underwater = (values) => { let peak = -Infinity; return values.map((v) => { if (v === null) return null; peak = Math.max(peak, v); return (v / peak - 1) * 100; }); };

/**
 * The phase chart: crash and recovery bands, each line's lowest point and its return to the start value marked, and a
 * crosshair tooltip with every line's value. mode "value" (100 at the start) or "peak" (fall from the highest point).
 */
function phaseChart(series, dates, { inPhase, mode, label }) {
  const W = 1100, H = 300, L = 54, R = 18, T = 30, B = 30;
  const pw = W - L - R, ph = H - T - B, n = dates.length;
  const view = series.map((s) => ({ ...s, shown: mode === "peak" ? underwater(s.values) : s.values }));
  const all = view.flatMap((s) => s.shown).filter((v) => v !== null && Number.isFinite(v));
  if (all.length < 2) return h("div", { class: "mp-empty" }, "Not enough history to draw this chart.");
  const base = mode === "peak" ? 0 : 100;
  let lo = Math.min(...all, base), hi = Math.max(...all, base);
  const pad = (hi - lo) * 0.1 || 1; lo -= pad; hi += pad * (mode === "peak" ? 0.4 : 1);
  // Time to scale: daily points through the crash, weekly after it.
  const ts = dates.map((d) => Date.parse(`${d}T00:00:00Z`));
  const t0 = ts[0], tSpan = Math.max(ts[n - 1] - t0, 1);
  const x = (i) => L + ((ts[i] - t0) / tSpan) * pw;
  const y = (v) => T + ph - ((v - lo) / (hi - lo)) * ph;
  const fmt = (v) => (mode === "peak" ? `${v.toFixed(0)}%` : v.toFixed(0));
  const crashEnd = inPhase.lastIndexOf(true);
  const id = `mp-pc-${++chartSeq}`;
  const first = view[0];

  const lineOf = (vals) => { let d = "", pen = false; vals.forEach((v, i) => { if (v === null) { pen = false; return; } d += `${pen ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)}`; pen = true; }); return d; };
  const area = first ? (() => {
    const pts = first.shown.map((v, i) => (v === null ? null : [x(i), y(v)])).filter(Boolean);
    return pts.length > 1 ? `M${pts[0][0]},${y(base)} ${pts.map(([a, b]) => `L${a.toFixed(1)},${b.toFixed(1)}`).join(" ")} L${pts.at(-1)[0]},${y(base)} Z` : "";
  })() : "";

  const markers = view.flatMap((s, si) => {
    const st = s.stats;
    if (!st) return [];
    const out = [];
    if (st.bottomIndex < n && s.shown[st.bottomIndex] !== null) {
      const cx = x(st.bottomIndex), cy = y(s.shown[st.bottomIndex]);
      out.push(h("g", { class: "mp-pc-mark" },
        h("circle", { cx, cy, r: 5, style: { fill: s.color } }),
        s.key === "A" || s.key === "B" || series.length <= 2
          ? h("text", { x: cx + (si % 2 ? -8 : 8), y: cy + 16 + si * 2, "text-anchor": si % 2 ? "end" : "start", class: "mp-pc-label", style: { fill: s.color } }, `${s.label} ${(st.fall * 100).toFixed(1)}%`)
          : null));
    }
    if (st.recoveredIndex !== null && st.recoveredIndex < n && (s.key === "A" || s.key === "B")) {
      const cx = x(st.recoveredIndex);
      out.push(h("g", { class: "mp-pc-rec" },
        h("line", { x1: cx, x2: cx, y1: T, y2: T + ph, style: { stroke: s.color } }),
        h("text", { x: cx - 4, y: T + 12 + si * 13, "text-anchor": "end", class: "mp-pc-label", style: { fill: s.color } }, `${s.label} back to start`)));
    }
    return out;
  });

  const ticks = [0, 1, 2, 3, 4].map((k) => { const v = lo + (k / 4) * (hi - lo); return h("g", {},
    h("line", { x1: L, x2: W - R, y1: y(v), y2: y(v), class: "mp-grid" }), h("text", { x: L - 8, y: y(v) + 4, "text-anchor": "end", class: "mp-axis" }, fmt(v))); });
  const nearest = (frac) => { const t = t0 + frac * tSpan; let b = 0; ts.forEach((v, k) => { if (Math.abs(v - t) < Math.abs(ts[b] - t)) b = k; }); return b; };
  const xt = [...new Set([0, 0.25, 0.5, 0.75, 1].map(nearest))]
    .map((i) => h("text", { x: x(i), y: H - 8, "text-anchor": i === 0 ? "start" : i === n - 1 ? "end" : "middle", class: "mp-axis" }, formatMonth(dates[i])));

  const cross = h("line", { x1: 0, x2: 0, y1: T, y2: T + ph, class: "mp-pc-cross", visibility: "hidden" });
  const dots = view.map((s) => h("circle", { r: 4.5, class: "mp-pc-dot", style: { fill: s.color }, visibility: "hidden" }));
  const tip = h("div", { class: "mp-pc-tip", hidden: true });
  const svg = h("svg", { viewBox: `0 0 ${W} ${H}`, class: "mp-chart mp-pc-svg", role: "img", "aria-label": label },
    h("defs", {}, h("linearGradient", { id, x1: "0", x2: "0", y1: "0", y2: "1" },
      h("stop", { offset: "0%", "stop-color": "var(--navy)", "stop-opacity": "0.16" }), h("stop", { offset: "100%", "stop-color": "var(--navy)", "stop-opacity": "0" }))),
    crashEnd >= 0 ? h("rect", { x: L, y: T, width: Math.max(x(crashEnd) - L, 0), height: ph, class: "mp-pc-crash" }) : null,
    crashEnd >= 0 ? h("text", { x: L + 8, y: T - 10, class: "mp-pc-band" }, "CRASH") : null,
    crashEnd >= 0 && crashEnd < n - 1 ? h("text", { x: x(crashEnd) + 8, y: T - 10, class: "mp-pc-band is-rec" }, "RECOVERY") : null,
    ...ticks,
    h("line", { x1: L, x2: W - R, y1: y(base), y2: y(base), class: "mp-baseline" }),
    mode === "value" && area ? h("path", { d: area, fill: `url(#${id})` }) : null,
    ...view.slice().reverse().map((s) => h("path", { d: lineOf(s.shown), fill: "none", style: { stroke: s.color },
      "stroke-width": s.key === "A" ? 2.8 : s.key === "B" ? 2.4 : 1.8, class: `mp-line${s.dashed ? " is-dashed" : ""}${s.dotted ? " is-dotted" : ""}` })),
    ...markers, ...xt, cross, ...dots,
    h("rect", { x: L, y: T, width: pw, height: ph, class: "mp-pc-hit" }));

  const show = (event) => {
    const r = svg.getBoundingClientRect();
    const vx = ((event.clientX - r.left) / r.width) * W;
    const t = t0 + ((vx - L) / pw) * tSpan;
    let i = 0;
    for (let k = 1; k < n; k++) if (Math.abs(ts[k] - t) < Math.abs(ts[i] - t)) i = k;
    cross.setAttribute("x1", x(i)); cross.setAttribute("x2", x(i)); cross.setAttribute("visibility", "visible");
    view.forEach((s, k) => { const v = s.shown[i]; dots[k].setAttribute("visibility", v === null ? "hidden" : "visible"); if (v !== null) { dots[k].setAttribute("cx", x(i)); dots[k].setAttribute("cy", y(v)); } });
    tip.replaceChildren(h("b", {}, formatDate(dates[i]), inPhase[i] ? h("em", {}, " · crash") : null),
      ...view.map((s) => h("span", {}, h("i", { style: { background: s.color } }), s.label,
        h("strong", {}, s.shown[i] === null ? DASH : mode === "peak" ? `${s.shown[i].toFixed(1)}%` : `${s.shown[i].toFixed(1)} (${s.shown[i] >= 100 ? "+" : ""}${(s.shown[i] - 100).toFixed(1)}%)`))));
    tip.hidden = false;
    const left = (x(i) / W) * 100;
    tip.style.left = `${left}%`;
    tip.classList.toggle("is-left", left > 60);
  };
  const hide = () => { tip.hidden = true; cross.setAttribute("visibility", "hidden"); dots.forEach((d) => d.setAttribute("visibility", "hidden")); };
  svg.addEventListener("pointermove", show);
  svg.addEventListener("pointerdown", show);
  svg.addEventListener("pointerleave", hide);
  return h("div", { class: "mp-chart-scroll" }, h("div", { class: "mp-pc" }, svg, tip));
}

const weeks = (days) => (days === null || days === undefined ? DASH : days < 14 ? `${days} days` : `${Math.round(days / 7)} weeks`);
const span = (days) => (days === null || days === undefined ? null : days >= 365 ? `${(days / 365).toFixed(1)} years` : days >= 60 ? `${Math.round(days / 30.4)} months` : weeks(days));

function drawdownCard(phasesA, phasesB, view, setView) {
  const head = h("div", { class: "mp-card-head" },
    h("div", {}, h("h3", {}, "Bear-Market Stress Test"), h("p", {}, "Today's funds through five past crashes: how deep each option fell, how fast it hit bottom, and how soon it was back at its starting value. Click a crash for its full story.")),
    h("div", { class: "mp-toggles" },
      h("label", {}, h("input", { type: "checkbox", checked: view.n50, onchange: () => setView({ n50: !view.n50 }) }), "NIFTY 50"),
      h("label", {}, h("input", { type: "checkbox", checked: view.n500, onchange: () => setView({ n500: !view.n500 }) }), "NIFTY 500")));
  if (!phasesA || !phasesB) return h("section", { class: "mp-card" }, head, h("div", { class: "mp-empty" }, Icon("refresh", { size: 14 }), " Calculating…"));

  const worst = Math.min(-0.05, ...[...phasesA, ...phasesB].flatMap((p) => [p.portfolio, p.nifty50, p.nifty500]).filter((v) => v !== null));
  const bar = (label, v, color) => h("div", { class: "mp-dd-bar" }, h("span", {}, label),
    h("div", { class: "mp-dd-track" }, v !== null ? h("i", { style: { width: `${(v / worst) * 100}%`, "--c": color } }) : null),
    h("b", {}, v === null ? DASH : pct(v)));
  const tiles = phasesA.map((a, i) => {
    const b = phasesB[i];
    const on = view.phase === i;
    const rec = a.stats?.portfolio?.daysToRecover;
    return h("button", { type: "button", class: `mp-phase${on ? " is-on" : ""}`, "aria-pressed": String(on), onclick: () => setView({ phase: i }) },
      h("span", { class: "mp-phase-year" }, a.short),
      h("span", { class: "mp-phase-name" }, a.name),
      bar("A", a.portfolio, LINE.A), bar("B", b.portfolio, LINE.B),
      view.n50 ? bar("N50", a.nifty50, LINE.n50) : null,
      view.n500 ? bar("N500", a.nifty500, LINE.n500Bar) : null,
      rec !== null && rec !== undefined ? h("span", { class: "mp-phase-rec" }, Icon("refresh", { size: 11 }), ` A back in ${span(rec)}`) : null);
  });

  const a = phasesA[view.phase], b = phasesB[view.phase];
  const series = [
    a.path ? { key: "A", label: "Option A", color: LINE.A, values: a.path, stats: a.stats.portfolio } : null,
    b.path ? { key: "B", label: "Option B", color: LINE.B, values: b.path, stats: b.stats.portfolio } : null,
    view.n50 && a.n50Path ? { key: "n50", label: "NIFTY 50", color: LINE.n50, values: a.n50Path, dashed: true, stats: a.stats.nifty50 } : null,
    view.n500 && a.n500Path ? { key: "n500", label: "NIFTY 500", color: LINE.n500, values: a.n500Path, dotted: true, stats: a.stats.nifty500 } : null,
  ].filter(Boolean);

  // Scorecard: one row per line — the same measures for every line, so they read side by side.
  const n50Fall = a.stats.nifty50?.fall ?? null;
  const rows = [
    { label: "Option A", color: LINE.A, st: a.stats.portfolio, tone: "a" },
    { label: "Option B", color: LINE.B, st: b.stats.portfolio, tone: "b" },
    { label: a.n50FromFund ? "NIFTY 50 (via index fund)" : "NIFTY 50", color: LINE.n50, st: a.stats.nifty50, index: true, n50: true },
    { label: "NIFTY 500", color: LINE.n500, st: a.stats.nifty500, index: true },
  ];
  const lastDate = a.dates.at(-1);
  const backText = (st) => (st?.recovered ? formatDate(st.recovered) : st ? "Not within 3 years" : DASH);
  const capture = (st) => (st && n50Fall ? `${Math.round((st.fall / n50Fall) * 100)}%` : DASH);
  const table = h("div", { class: "mp-table-wrap" }, h("table", { class: "mp-table mp-dd-table" },
    h("thead", {}, h("tr", {}, ["", "Deepest fall", "Bottom on", "Time to bottom", "Back at start", "Time to recover", "Share of NIFTY 50's fall"].map((t, i) => h("th", { class: i ? "" : "is-name" }, t)))),
    h("tbody", {}, rows.map((r) => h("tr", { class: r.tone ? `is-${r.tone}` : "is-index" },
      h("th", { class: "is-name" }, h("i", { style: { background: r.color } }), r.label),
      h("td", {}, h("b", { class: "mp-dd-fall" }, r.st ? pct(r.st.fall) : DASH)),
      h("td", {}, r.st ? formatDate(r.st.bottom) : DASH),
      h("td", {}, r.st ? span(r.st.daysToBottom) : DASH),
      h("td", {}, backText(r.st)),
      h("td", {}, r.st?.daysToRecover !== null && r.st?.daysToRecover !== undefined ? span(r.st.daysToRecover) : DASH),
      h("td", {}, r.n50 ? "100%" : capture(r.st)))))));

  // Plain-language takeaways (only those the data supports).
  const insights = [];
  for (const [k, st] of [["A", a.stats.portfolio], ["B", b.stats.portfolio]]) {
    if (st && n50Fall) {
      const share = st.fall / n50Fall;
      insights.push({ tone: share < 1 ? "pos" : "neg", icon: share < 1 ? "shield" : "alert",
        text: share < 1 ? `Option ${k} took ${Math.round((1 - share) * 100)}% less of the fall than NIFTY 50` : `Option ${k} fell ${Math.round((share - 1) * 100)}% more than NIFTY 50` });
    }
    const ix = a.stats.nifty50;
    if (st?.daysToRecover !== null && st?.daysToRecover !== undefined && ix?.daysToRecover !== null && ix?.daysToRecover !== undefined && st.recovered !== ix.recovered) {
      const d = ix.daysToRecover - st.daysToRecover;
      insights.push({ tone: d > 0 ? "pos" : "neg", icon: "refresh",
        text: d > 0 ? `Option ${k} was back at its start ${span(d)} before NIFTY 50` : `Option ${k} took ${span(-d)} longer than NIFTY 50 to recover` });
    } else if (st?.recovered && ix && !ix.recovered) insights.push({ tone: "pos", icon: "refresh", text: `Option ${k} recovered; NIFTY 50 had not within 3 years` });
  }

  const modeSeg = h("div", { class: "mp-seg is-small" }, [["value", "Value of ₹100"], ["peak", "Fall from peak"]].map(([k, t]) =>
    h("button", { type: "button", class: (view.mode ?? "value") === k ? "is-on" : "", onclick: () => setView({ mode: k }) }, t)));

  const detail = h("div", { class: "mp-phase-detail" },
    h("div", { class: "mp-phase-detail-head" },
      h("div", {}, h("h4", {}, `${a.name} · ${formatDate(a.start)} – ${formatDate(a.end)}`), h("p", {}, a.story)),
      modeSeg),
    a.note || a.sources.length ? h("div", { class: "mp-note" }, Icon("info", { size: 14 }), h("span", {}, [a.note, ...a.sources].filter(Boolean).join(" "))) : null,
    insights.length ? h("div", { class: "mp-dd-insights" }, insights.map((x) => h("span", { class: `mp-verdict is-${x.tone}` }, Icon(x.icon, { size: 14 }), ` ${x.text}`))) : null,
    legend(series.map((s) => ({ label: s.label, color: s.color, dashed: s.dashed, dotted: s.dotted }))),
    phaseChart(series, a.dates, { inPhase: a.inPhase, mode: view.mode ?? "value", label: `${a.name} — value of 100 invested at the start` }),
    table);

  return h("section", { class: "mp-card" }, head, h("div", { class: "mp-phases" }, ...tiles), detail,
    h("p", { class: "mp-foot" }, `Value of 100 invested at each crash's start — daily through the crash, weekly after — followed until it is back at 100 (looked for up to 3 years; data to ${formatDate(lastDate)} in this chart). "Share of NIFTY 50's fall" below 100% means the option fell less than the market. Debt sleeves use category-average returns; the indices are price indices. Hover the chart for any week's values.`));
}

// ─── X-ray: health check, overlap, risk ratios, fund facts ───────────────────

const META = new Map();   // scheme code → PulseDB fund details (AUM, inception, manager, riskometer, exit load) | null
/** Loads the details of codes not read yet; resolves true when something new arrived (the caller redraws). */
async function ensureMeta(codes) {
  const need = [...new Set(codes)].filter((c) => Number.isInteger(c) && !META.has(c));
  if (!need.length) return false;
  need.forEach((c) => META.set(c, null));
  const r = await loadFundMetadata(need);
  for (const c of need) META.set(c, r?.funds?.[String(c)] ?? null);
  return Boolean(r);
}

const isStockLine = (l) => Boolean(l.fund?.isin) && !l.categoryLine && !["debt", "commodity"].includes(assetClass(l.slug));
const shortName = (name) => name.replace(/\s*\((erstwhile|formerly)[^)]*\)/i, "").replace(/\s+Fund$/i, "");

/**
 * Overlap matrix and health checks of one portfolio. lines: [{ slug, weight, fund, categoryLine? }]; held: the funds'
 * disclosed holdings (undefined while loading); lt: its look-through. byFund: label lines by fund name (Custom).
 */
function xrayOf(lines, held, lt, { byFund = false } = {}) {
  if (held === undefined) return { matrix: undefined, checks: undefined };
  const label = (l) => (byFund && l.fund ? shortName(l.fund.name) : catName(l.slug));
  const matrix = overlapMatrix(lines.filter(isStockLine).map((l, i) => ({ id: i, label: shortName(l.fund.name), category: byFund ? shortName(l.fund.name) : catName(l.slug), weight: l.weight, isin: l.fund.isin })), held);
  const checks = healthChecks({
    lines: lines.map((l) => ({ label: label(l), weight: l.weight, amc: l.fund?.amc || null, cls: assetClass(l.slug), r5y: l.fund?.r5y ?? null,
      aum: l.fund ? META.get(l.fund.code)?.aum ?? null : null, estimate: Boolean(l.categoryLine || !l.fund?.series) })),
    overlap: matrix, lookThrough: lt?.marketCap ? lt : null });
  return { matrix, checks };
}
const factLines = (lines) => lines.filter((l) => l.fund && !l.categoryLine && l.weight > 0)
  .map((l) => ({ label: catName(l.slug), category: catName(l.slug), cls: assetClass(l.slug), weight: l.weight, fund: l.fund, meta: META.get(l.fund.code) ?? null }));

/** In-page jump bar: one chip per section of the long basket / Custom page. */
function jumpBar(items) {
  return h("nav", { class: "mp-jump", "aria-label": "Sections on this page" }, items.map(([id, label]) =>
    h("button", { type: "button", onclick: () => { const el = document.getElementById(id); if (el) window.scrollTo({ top: el.getBoundingClientRect().top + scrollY - 120, behavior: "smooth" }); } }, label)));
}
const anchor = (id, el) => { if (el) el.id = id; return el; };

// ─── Custom Portfolio ────────────────────────────────────────────────────────

const CUSTOM_GROUPS = [
  { title: "Equity", items: EQUITY_CATEGORIES.map((c) => ({ slug: c.slug, name: c.name, accent: c.accent })) },
  { title: "Hybrid", items: HYBRID_CATEGORIES.filter((c) => c.slug !== "arbitrage").map((c) => ({ slug: c.slug, name: c.name, accent: c.accent })) },
  { title: "Debt", items: [{ slug: "arbitrage", name: "Arbitrage", accent: "steel" },
    ...UNIVERSE_GROUPS.filter((g) => g.group === "Debt").map((g) => ({ slug: g.slug, name: g.name, accent: "steel" }))] },
  { title: "Index & Global", items: UNIVERSE_GROUPS.filter((g) => g.group === "Index & Global" || g.group === "Solution").map((g) => ({ slug: g.slug, name: g.name, accent: g.cls === "equity" ? "violet" : "teal" })) },
  { title: "Commodity", items: [{ slug: GOLD_FOF_SLUG, name: "Gold Fund of Fund", accent: "amber" },
    ...UNIVERSE_GROUPS.filter((g) => g.group === "Commodity").map((g) => ({ slug: g.slug, name: g.name, accent: "amber" }))] },
];
const ALL_CUSTOM_ITEMS = CUSTOM_GROUPS.flatMap((g) => g.items);
const CUSTOM_TOP = 5;
const isEstimate = (fund) => String(fund?.code ?? "").startsWith("est-");

function renderCustom(container, { basketLines = null, start = null, dialog = null, page = {} } = {}) {
  const s = { cat: null, list: null, showAll: false, filter: "", query: "", hits: null, adding: null, slots: [], mode: "lumpsum", amount: 500000, years: 5,
    result: null, from: null, fromId: start?.id ?? "growth", fromKey: start?.key ?? "A", loadingFrom: false, ov: { tab: "C", pair: null }, held: undefined, heldKey: null };

  /** Loads a basket option's funds and weights (as on the page) as the starting point. */
  async function loadFrom(id, key) {
    if (!basketLines) return;
    s.fromId = id; s.fromKey = key; s.loadingFrom = true; draw();
    const lines = await basketLines(id, key);
    s.loadingFrom = false;
    if (!lines?.length) { draw(); return; }
    s.slots = lines.map((l) => ({ slug: l.slug, fund: l.fund, weight: l.weight }));
    s.from = { name: MODEL_PORTFOLIOS.find((x) => x.id === id)?.name ?? id, key };
    changed();
  }
  const total = () => s.slots.reduce((a, x) => a + (Number(x.weight) || 0), 0);
  const ready = () => s.slots.length > 0 && Math.abs(total() - 100) < 0.01 && s.amount > 0;
  const changed = () => { s.result = null; page.setCustomPdf(null); draw(); };

  async function openCategory(item) {
    const debtCat = assetClass(item.slug) === "debt";
    s.cat = item; s.list = null; s.showAll = debtCat; s.filter = ""; draw();
    const r = await listFor(item.slug, PLAN);
    if (s.cat === item) { s.list = r; draw(); }
  }
  function addFund(fund, slug = s.cat.slug) {
    if (s.slots.some((x) => x.fund.code === fund.code)) return;
    const left = Math.max(0, 100 - total());
    s.slots.push({ slug, fund, weight: Math.round(left * 2) / 2 });
    changed();
  }
  /** A fund picked from the search: its category list is read for the score / rank, else its own NAV history. */
  async function addFromSearch(hit) {
    s.adding = hit.code; draw();
    const r = await fundForCode(hit.code, PLAN).catch(() => null);
    s.adding = null;
    if (r?.fund) { s.query = ""; s.hits = null; searchInput.value = ""; addFund(r.fund, r.slug); } else draw();
  }
  let searchSeq = 0;
  async function search(q) {
    s.query = q;
    const seq = ++searchSeq;
    if (q.trim().length < 2) { s.hits = null; drawSearch(); return; }
    const hits = await searchFunds(q, PLAN, 12);
    if (seq === searchSeq) { s.hits = hits; drawSearch(); }
  }
  function equalSplit() {
    const n = s.slots.length; if (!n) return;
    const base = Math.floor((100 / n) * 2) / 2;
    s.slots.forEach((x) => { x.weight = base; });
    s.slots[0].weight = Math.round((100 - base * (n - 1)) * 2) / 2;
    changed();
  }
  /** Scales every weight so they add up to 100% (0.5% steps; the rounding difference goes to the largest line). */
  function makeHundred() {
    const t = total(); if (!(t > 0)) { equalSplit(); return; }
    s.slots.forEach((x) => { x.weight = Math.round(((Number(x.weight) || 0) * 100 / t) * 2) / 2; });
    const big = s.slots.reduce((a, x) => (x.weight > a.weight ? x : a), s.slots[0]);
    big.weight = Math.round((big.weight + 100 - total()) * 2) / 2;
    changed();
  }
  async function run() {
    if (!ready()) return;
    s.result = "loading"; draw();
    const { n500 } = await loadBacktestInputs("OB56");
    // Lines without NAVs (short-duration and liquid debt) and gold use the same estimates as the baskets.
    const approx = (x) => x.fund.approxAnnual ?? (assetClass(x.slug) === "debt" ? APPROX_ANNUAL_RETURN.liquid : assetClass(x.slug) === "commodity" ? APPROX_ANNUAL_RETURN.gold : undefined);
    const slots = s.slots.map((x) => ({ label: x.slug, kind: assetClass(x.slug), weight: x.weight, series: x.fund.series, approxAnnual: approx(x) }));
    s.result = { slots, n500, bt: backtest(slots, n500, n500), risk: riskFigures(slots, n500) };
    page.setCustomPdf(buildCustomPdf);
    // The X-ray reads every fund's disclosed holdings and details.
    const lines = xLines();
    const key = lines.map((l) => l.fund?.isin).filter(Boolean).sort().join(",");
    if (key !== s.heldKey) {
      s.heldKey = key; s.held = undefined;
      loadFundHoldings(key ? key.split(",") : []).then((r) => { if (s.heldKey === key) { s.held = r ?? null; draw(); } });
    }
    ensureMeta(lines.map((l) => l.fund?.code)).then((fresh) => { if (fresh) draw(); });
    draw();
  }
  const xLines = () => s.slots.map((x) => ({ slug: x.slug, weight: Number(x.weight) || 0, fund: isEstimate(x.fund) ? null : x.fund, categoryLine: isEstimate(x.fund) }));

  async function buildCustomPdf() {
    if (!dialog || !s.result || s.result === "loading") return;
    const choice = await dialog.open({ custom: true });
    if (!choice) return;
    page.setBuilding(true); draw();
    try {
      const { slots, n500, bt, risk } = s.result;
      const classes = { equity: 0, hybrid: 0, debt: 0, commodity: 0 };
      s.slots.forEach((x) => { classes[assetClass(x.slug)] += Number(x.weight) || 0; });
      const eq = classes.equity;
      const riskLabel = eq <= 30 ? "Low to Moderate" : eq <= 50 ? "Moderate" : eq <= 75 ? "Moderately High" : "High";
      const horizon = eq <= 30 ? "2–3 years" : eq <= 50 ? "3–5 years" : eq <= 75 ? "5–7 years" : "7+ years";
      const portfolio = {
        custom: true, name: "Custom Portfolio",
        riskLabel, horizon,
        description: "A portfolio designed for the client's specific needs and risk appetite.",
        benchmark: { code: "OB56", name: "NIFTY 500" },
        allocation: { equity: classes.equity, defensive: classes.debt, hybrid: classes.hybrid, gold: classes.commodity },
      };
      const rows = s.slots.map((x) => ({
        slug: x.slug, cls: assetClass(x.slug), weight: Number(x.weight) || 0,
        fund: isEstimate(x.fund) ? null : x.fund,
        categoryLine: isEstimate(x.fund),
        cat: catName(x.slug),
      }));
      const { n50, n50Proxy } = await loadBacktestInputs("OB56");
      const phases = bearPhases(slots, n50, n500, n50Proxy);
      const fundHoldings = s.held ?? null;
      const reportDate = todayIso();
      const doc = await renderPortfolioPdf({
        portfolio, alloc: null,
        options: [{ key: "C", funds: null, rows, perf: bt, phases, risk }],
        plans: choice.plans, fundHoldings,
        clientName: choice.clientName, reportDate,
        catName: (slug) => catName(slug),
      });
      printElement(doc, `${choice.clientName} - Custom Portfolio - ${reportDate}`);
    } finally {
      page.setBuilding(false); draw();
    }
  }

  // ---- left: search + categories + the chosen category's funds ----
  const searchBox = h("div", { class: "mp-cx-search" });
  const searchInput = h("input", { type: "search", class: "ds-input", placeholder: "Search any mutual fund — e.g. “parag flexi”, “nifty next 50”, “hdfc gilt”",
    "aria-label": "Search any mutual fund", autocomplete: "off", oninput: (e) => search(e.target.value),
    onkeydown: (e) => { if (e.key === "Escape") { e.target.value = ""; search(""); } if (e.key === "Enter" && s.hits?.[0]) { e.preventDefault(); addFromSearch(s.hits[0]); } } });
  const hitsBox = h("div", { class: "mp-cx-hits", role: "listbox", "aria-label": "Matching funds" });
  searchBox.append(h("span", { class: "mp-cx-search-icon" }, Icon("search", { size: 16 })), searchInput, hitsBox);
  function drawSearch() {
    if (!s.hits) { hitsBox.hidden = true; hitsBox.replaceChildren(); return; }
    hitsBox.hidden = false;
    hitsBox.replaceChildren(...(s.hits.length ? s.hits.map((hit) => {
      const added = s.slots.some((x) => x.fund.code === hit.code);
      return h("button", { type: "button", role: "option", class: "mp-cx-hit", disabled: added || s.adding === hit.code, onclick: () => addFromSearch(hit) },
        amcBadge(hit.amc), h("span", { class: "mp-cx-hit-name" }, h("b", {}, hit.name), h("small", {}, h("span", { class: `mp-hc-cat is-${hit.cls}` }, hit.category))),
        h("span", { class: "mp-cx-hit-add" }, added ? "Added" : s.adding === hit.code ? "Adding…" : "+ Add"));
    }) : [h("p", { class: "mp-cx-hint" }, "No Direct-plan fund matches. Try fewer words or the fund house name.")]));
  }

  function picker() {
    return h("div", { class: "mp-cx-picker" },
      CUSTOM_GROUPS.map((g) => h("div", { class: "mp-cx-group" }, h("h4", {}, g.title),
        h("div", { class: "mp-cx-cats" }, g.items.map((it) => h("button", { type: "button", class: `mp-cx-cat${s.cat?.slug === it.slug ? " is-on" : ""}`,
          style: { "--accent": `var(--${it.accent})` }, onclick: () => openCategory(it) }, it.name))))));
  }

  function categoryList() {
    if (!s.cat) return h("div", { class: "mp-cx-hint" }, Icon("arrowRight", { size: 16 }), " Search above, or choose a category to see its best funds — every fund of the category is one click away.");
    if (!s.list) return h("div", { class: "mp-empty" }, Icon("refresh", { size: 14 }), ` Loading ${s.cat.name}…`);
    const all = s.list.all?.length ? s.list.all : s.list.funds;
    if (!all.length) return h("div", { class: "mp-note" }, Icon("alert", { size: 14 }), ` ${s.list.reason}`);
    const rated = s.list.funds.length > 0 && s.list.funds.some((f) => f.score !== null);
    const gold = s.cat.slug === GOLD_FOF_SLUG;
    const q = s.filter.trim().toLowerCase();
    const shown = s.showAll ? all.filter((f) => !q || f.name.toLowerCase().includes(q)) : s.list.funds.slice(0, gold ? GOLD_TOP_N : CUSTOM_TOP);
    const how = rated ? "Fund Scorecard ranking" : "ranked by 3-year return";
    return h("div", { class: "mp-cx-top" },
      h("div", { class: "mp-cx-top-head" },
        h("h4", {}, s.showAll ? `All ${all.length} ${s.cat.name} funds` : `Top ${shown.length} — ${s.cat.name}`, h("small", {}, ` · ${how}`)),
        all.length > shown.length || s.showAll ? h("button", { type: "button", class: "mp-btn is-small is-ghost", onclick: () => { s.showAll = !s.showAll; s.filter = ""; draw(); } },
          s.showAll ? "Show top only" : `Show all ${all.length}`) : null),
      s.showAll ? h("input", { type: "search", class: "ds-input mp-cx-filter", placeholder: `Filter ${s.cat.name} funds…`, value: s.filter, "aria-label": "Filter this list",
        oninput: (e) => { s.filter = e.target.value; const pos = e.target.selectionStart; draw(); const el = container.querySelector(".mp-cx-filter"); el?.focus(); el?.setSelectionRange(pos, pos); } }) : null,
      h("div", { class: `mp-table-wrap${s.showAll ? " is-tall" : ""}` }, h("table", { class: "mp-table is-funds" },
        h("thead", {}, h("tr", {}, h("th", { class: "is-rank" }, "#"), h("th", { class: "is-fund" }, "Fund"), h("th", {}, rated ? "Score" : "1Y"), h("th", {}, "3Y"), h("th", {}, "5Y"), h("th", {}, ""))),
        h("tbody", {}, shown.map((f) => {
          const added = s.slots.some((x) => x.fund.code === f.code);
          return h("tr", {}, h("td", { class: "is-rank" }, f.rank ? String(f.rank) : DASH),
            h("td", { class: "is-fund" }, h("div", { class: "mp-cx-fund" }, amcBadge(f.amc), h("span", {}, f.name))),
            h("td", {}, rated ? (f.score !== null ? h("span", { class: `mp-pill is-${scoreTone(f.score)}` }, f.score.toFixed(0)) : h("small", { class: "mp-muted", title: "Not rated: too young or outside the Scorecard's conditions" }, "Not rated")) : pct(f.r1y)),
            h("td", {}, pct(f.r3y)), h("td", {}, pct(f.r5y)),
            h("td", {}, h("button", { type: "button", class: `mp-btn is-small${added ? " is-ghost" : ""}`, disabled: added, onclick: () => addFund(f) }, added ? "Added" : "+ Add")));
        })))));
  }

  // ---- right: the portfolio being built ----
  function basket() {
    const t = total();
    const classes = { equity: 0, hybrid: 0, debt: 0, commodity: 0 };
    s.slots.forEach((x) => { classes[assetClass(x.slug)] += Number(x.weight) || 0; });
    const segs = Object.entries(classes).map(([k, v]) => ({ label: CLASS_META[k].label, value: v, color: CLASS_META[k].color }));
    const rows = s.slots.map((x, i) => {
      const amount = h("small", {}, inr(((Number(x.weight) || 0) / 100) * s.amount), s.mode === "sip" ? " / month" : "");
      const box = h("input", { type: "number", min: "0", max: "100", step: "0.5", value: String(x.weight), "aria-label": `Allocation for ${x.fund.name}`,
        onchange: (e) => { x.weight = Math.max(0, Math.min(100, Math.round((Number(e.target.value) || 0) * 2) / 2)); changed(); } });
      // The slider moves the number at once; the totals and charts follow when it is let go.
      const slider = h("input", { type: "range", min: "0", max: "100", step: "0.5", value: String(x.weight), class: "mp-cx-range", style: { "--p": `${x.weight}%` }, "aria-label": `Slide the allocation for ${x.fund.name}`,
        oninput: (e) => { x.weight = Number(e.target.value); box.value = e.target.value; e.target.style.setProperty("--p", `${x.weight}%`); amount.firstChild.textContent = inr((x.weight / 100) * s.amount); },
        onchange: () => changed() });
      return h("div", { class: `mp-cx-slot is-${assetClass(x.slug)}` },
        h("div", { class: "mp-cx-slot-info" }, h("span", { class: `mp-hc-cat is-${assetClass(x.slug)}` }, catName(x.slug)), h("b", { title: x.fund.name }, x.fund.name), amount),
        h("div", { class: "mp-cx-slot-ctrl" }, box, h("span", {}, "%"),
          h("button", { type: "button", class: "mp-icon-btn", "aria-label": `Remove ${x.fund.name}`, onclick: () => { s.slots.splice(i, 1); changed(); } }, Icon("x", { size: 14 }))),
        slider);
    });
    const status = Math.abs(t - 100) < 0.01 ? h("span", { class: "mp-total is-ok" }, Icon("checkCircle", { size: 14 }), " 100% allocated")
      : t > 100 ? h("span", { class: "mp-total is-over" }, Icon("alert", { size: 14 }), ` ${num(t)}% — reduce by ${num(t - 100)}%`)
      : h("span", { class: "mp-total" }, `${num(t)}% allocated · ${num(100 - t)}% left`);
    return h("div", { class: "mp-cx-basket" },
      h("div", { class: "mp-cx-basket-head" }, h("h4", {}, "Your portfolio"), s.slots.length ? h("small", {}, `${s.slots.length} fund${s.slots.length === 1 ? "" : "s"}`) : null),
      s.slots.length ? h("div", { class: "mp-strip is-cx", role: "img", "aria-label": "Allocation by asset class" },
        segs.filter((x) => x.value > 0).map((x) => h("span", { style: { width: `${(x.value / Math.max(t, 100)) * 100}%`, background: x.color }, title: `${x.label}: ${num(x.value)}%` }))) : null,
      s.slots.length ? null : h("p", { class: "mp-cx-hint" }, "Search any fund or add from a category list. Each new fund takes the share still unallocated — then drag the sliders."),
      ...rows,
      s.slots.length ? h("div", { class: "mp-cx-total" }, status,
        h("div", { class: "mp-cx-total-btns" },
          Math.abs(t - 100) >= 0.01 && t > 0 ? h("button", { type: "button", class: "mp-btn is-small", onclick: makeHundred }, "Make it 100%") : null,
          s.slots.length > 1 ? h("button", { type: "button", class: "mp-btn is-small is-ghost", onclick: equalSplit }, "Equal split") : null,
          h("button", { type: "button", class: "mp-btn is-small is-ghost", onclick: () => { s.slots = []; s.from = null; changed(); } }, "Clear all"))) : null,
      s.slots.length ? h("div", { class: "mp-cx-invest" },
        h("h4", {}, "How will you invest?"),
        h("div", { class: "mp-seg" }, [["lumpsum", "Lumpsum"], ["sip", "Monthly SIP"]].map(([k, label]) =>
          h("button", { type: "button", class: s.mode === k ? "is-on" : "", onclick: () => { s.mode = k; if (k === "sip" && s.amount > 200000) s.amount = 25000; if (k === "lumpsum" && s.amount < 50000) s.amount = 500000; changed(); } }, label))),
        h("label", { class: "mp-cx-amount" }, h("span", {}, s.mode === "sip" ? "Amount per month (₹)" : "Amount (₹)"),
          h("input", { type: "number", min: "500", step: "500", value: String(s.amount), onchange: (e) => { s.amount = Math.max(0, Number(e.target.value) || 0); changed(); } })),
        h("div", { class: "mp-seg" }, [3, 5].map((y) => h("button", { type: "button", class: s.years === y ? "is-on" : "", onclick: () => { s.years = y; draw(); } }, `${y} years`)))) : null,
      s.slots.length ? h("button", { type: "button", class: "mp-btn is-primary", disabled: !ready() || s.result === "loading", onclick: run },
        Icon("trend", { size: 15 }), s.result === "loading" ? " Analysing…" : " Analyse portfolio") : null,
      s.slots.length && !ready() ? h("small", { class: "mp-cx-why" }, Math.abs(t - 100) >= 0.01 ? "Weights must add up to 100% to analyse." : "Enter an amount to analyse.") : null,
      h("div", { class: "mp-cx-pie" }, h("h4", {}, "Asset mix"), donut(segs, { size: 150, thickness: 24, centre: `${num(classes.equity)}%`, sub: "Equity" }),
        legend(segs.map((x) => ({ label: x.label, color: x.color, value: `${num(x.value)}%` })))));
  }

  function results() {
    if (!s.result || s.result === "loading") return [];
    const { slots, n500, bt, risk } = s.result;
    const sim = simulate(slots, n500, { mode: s.mode, amount: s.amount, years: s.years });
    const gain = sim.finalPortfolio - sim.totalInvested;
    const kpis = [
      { label: "Invested", value: inrShort(sim.totalInvested) },
      { label: "Value today", value: inrShort(sim.finalPortfolio), tone: "a" },
      { label: "Gain", value: `${inrShort(gain)}`, tone: gain >= 0 ? "pos" : "neg" },
      { label: "XIRR — your portfolio", value: pct(sim.xirrPortfolio), tone: "a" },
      { label: "XIRR — NIFTY 500", value: pct(sim.xirrBenchmark) },
      { label: "Same money in NIFTY 500", value: sim.finalBenchmark !== null ? inrShort(sim.finalBenchmark) : DASH },
    ];
    const groups = bt.map((r) => ({ label: r.period, bars: [{ key: "A", label: "Your portfolio", color: LINE.A, value: r.cagr }, { key: "n500", label: "NIFTY 500", color: LINE.n500Bar, value: r.n500Cagr }] }));
    const lines = xLines();
    const lt = s.held === undefined ? undefined : lookThrough(lines, s.held);
    const x = xrayOf(lines, s.held, lt, { byFund: true });
    const ltP = { equityOptions: { C: { shortName: "Your portfolio", categories: [] } } };
    return [
      jumpBar([["mp-c-returns", "Returns"], ["mp-c-health", "Health check"], ["mp-c-overlap", "Overlap"], ["mp-c-risk", "Risk ratios"], ["mp-c-lt", "Look-through"], ["mp-c-facts", "Fund facts"]]),
      anchor("mp-c-returns", h("section", { class: "mp-card" },
        h("div", { class: "mp-card-head" }, h("div", {}, h("h3", {}, `${s.mode === "sip" ? `SIP of ${inr(s.amount)} a month` : `Lumpsum of ${inr(s.amount)}`} over ${s.years} years`),
          h("p", {}, `${formatDate(sim.start)} to ${formatDate(sim.end)}, today's fund selection.`)),
          legend([{ label: "Your portfolio", color: LINE.A }, { label: "NIFTY 500", color: LINE.n500, dashed: true }, { label: "Money invested", color: LINE.invested, dotted: true }])),
        h("div", { class: "mp-facts is-wide" }, kpis.map((k) => h("div", { class: `mp-fact${k.tone ? ` is-${k.tone}` : ""}` }, h("small", {}, k.label), h("b", {}, k.value)))),
        lineChart([
          { key: "port", label: "Your portfolio", color: LINE.A, values: sim.portfolio },
          sim.benchmark ? { key: "n500", label: "NIFTY 500", color: LINE.n500, values: sim.benchmark, dashed: true } : null,
          { key: "inv", label: "Invested", color: LINE.invested, values: sim.invested, dotted: true },
        ].filter(Boolean), sim.dates, { height: 230, format: inrShort, label: "Value of the investment over time" }))),
      h("section", { class: "mp-card" },
        h("div", { class: "mp-card-head" }, h("div", {}, h("h3", {}, "CAGR vs NIFTY 500"), h("p", {}, "Lump sum held to date, by period.")),
          legend([{ label: "Your portfolio", color: LINE.A }, { label: "NIFTY 500", color: LINE.n500Bar }])),
        groupedBars(groups),
        h("div", { class: "mp-table-wrap" }, h("table", { class: "mp-table" },
          h("thead", {}, h("tr", {}, h("th", {}, "Period"), h("th", {}, "Your portfolio"), h("th", {}, "NIFTY 500"), h("th", {}, "Difference"))),
          h("tbody", {}, bt.map((r) => h("tr", {}, h("th", {}, r.period), h("td", {}, h("b", {}, pct(r.cagr)), r.coverage < 0.999 && r.cagr !== null ? h("sup", {}, "*") : null), h("td", {}, pct(r.n500Cagr)),
            h("td", {}, r.alpha500 !== null ? h("span", { class: `mp-alpha ${r.alpha500 >= 0 ? "is-pos" : "is-neg"}` }, `${signed(r.alpha500)} pp`) : DASH)))))),
        h("p", { class: "mp-foot" }, "Hypothetical and based on past NAVs; no rebalancing. * Some funds were launched later — their share is spread over the funds that existed then.")),
      anchor("mp-c-health", healthCard([{ key: "C", title: "", checks: x.checks }])),
      anchor("mp-c-overlap", overlapCard([{ key: "C", title: "Your portfolio", matrix: x.matrix }], { ...s.ov, set: (c) => { Object.assign(s.ov, c); draw(); } })),
      anchor("mp-c-risk", riskCard([{ label: "Your portfolio", color: LINE.A, fig: risk?.portfolio ?? null }, { label: "NIFTY 500", color: LINE.n500, fig: risk?.benchmark ?? null, index: true }])),
      anchor("mp-c-lt", h("section", { class: "mp-card mp-lt" },
        h("div", { class: "mp-card-head" }, h("div", {}, h("h3", {}, "Equity Look-Through — the companies you actually own"),
          h("p", {}, "Every fund's latest disclosed portfolio, weighted by its share. Hedged arbitrage and debt count as debt.")), legend(CAP_SEG.map((c) => ({ label: c.label, color: c.color })))),
        h("div", { class: "mp-lt-grid is-one" }, ltColumn(ltP, "C", lt)))),
      anchor("mp-c-facts", factsCard([{ key: "C", title: "", lines: factLines(lines.map((l, i) => ({ ...l, label: s.slots[i].fund.name }))) }])),
    ];
  }

  function startBar() {
    if (!basketLines) return null;
    const select = h("select", { class: "ds-input mp-cx-from-select", "aria-label": "Model basket", onchange: (e) => { s.fromId = e.target.value; } },
      MODEL_PORTFOLIOS.map((p) => h("option", { value: p.id, selected: p.id === s.fromId }, p.name)));
    return h("section", { class: `mp-cx-from${s.from ? " is-on" : ""}` },
      h("span", { class: "mp-cx-from-icon" }, Icon("layers", { size: 18 })),
      h("div", { class: "mp-cx-from-text" },
        h("b", {}, s.from ? `Started from ${s.from.name} · Option ${s.from.key}` : "Start from a model basket"),
        h("small", {}, s.from ? "Its funds and weights as fixed for this quarter. Your changes here are for this client only — the basket itself does not change."
          : "Load a basket's funds and weights, then adjust them for your client.")),
      h("div", { class: "mp-cx-from-ctrl" }, select,
        h("div", { class: "mp-seg" }, ["A", "B"].map((k) => h("button", { type: "button", class: s.fromKey === k ? "is-on" : "", onclick: () => { s.fromKey = k; draw(); } }, `Option ${k}`))),
        h("button", { type: "button", class: "mp-btn is-small", disabled: s.loadingFrom, onclick: () => loadFrom(s.fromId, s.fromKey) },
          Icon(s.loadingFrom ? "refresh" : "download", { size: 14 }), s.loadingFrom ? " Loading…" : s.from ? " Load again" : " Load its funds"),
        s.from ? h("button", { type: "button", class: "mp-btn is-small is-ghost", onclick: () => { s.from = null; s.slots = []; changed(); } }, "Clear") : null));
  }

  const steps = () => {
    const done = [s.slots.length > 0, s.slots.length > 0 && Math.abs(total() - 100) < 0.01, Boolean(s.result && s.result !== "loading")];
    return h("ol", { class: "mp-cx-steps" }, ["Add funds", "Set weights to 100%", "Analyse"].map((t, i) =>
      h("li", { class: done[i] ? "is-done" : done.slice(0, i).every(Boolean) ? "is-now" : "" }, h("span", {}, done[i] ? Icon("check", { size: 12 }) : String(i + 1)), t)));
  };

  function draw() {
    const left = h("div", { class: "mp-card mp-cx-left" }, searchBox, picker(), categoryList());
    drawSearch();
    container.replaceChildren(...[
      h("section", { class: "mp-hero is-custom", style: { "--accent": "var(--green)" } },
        h("div", { class: "mp-hero-text" }, h("div", { class: "mp-hero-chips" }, h("span", { class: "mp-chip is-accent" }, "Build your own")),
          h("h2", {}, "Custom Portfolio"),
          h("p", {}, "Any Direct-plan mutual fund — equity, hybrid, debt, index, international or gold. Start from a model basket or from scratch, set the weights, then analyse: returns against NIFTY 500, overlap, risk ratios and a health check."),
          steps())),
      startBar(),
      h("div", { class: "mp-cx" }, left, h("div", { class: "mp-card mp-cx-right" }, basket())),
      ...results()].filter(Boolean));
  }
  draw();
  if (start) loadFrom(start.id, start.key);
}

// ─── Fixed line-up (quarterly, set by the admin) ────────────────────────────

const isFixed = (entry) => Boolean(entry?.A && entry?.B);

function lineupBar(entry, canEdit, editing, ready, onEdit) {
  // Until the saved line-up has been read, say so (not "not fixed", which would be wrong for a moment).
  if (!ready) return h("section", { class: "mp-lineup" },
    h("span", { class: "mp-lineup-icon" }, Icon("refresh", { size: 18 })),
    h("div", { class: "mp-lineup-text" }, h("b", {}, "Loading this quarter's funds…"), h("small", {}, "Reading the line-up fixed by the admin.")));
  const fixed = isFixed(entry);
  const due = fixed && quarterEnd(entry.quarter) < todayIso();
  return h("section", { class: `mp-lineup${fixed ? " is-fixed" : ""}` },
    h("span", { class: "mp-lineup-icon" }, Icon(fixed ? "lock" : "refresh", { size: 18 })),
    h("div", { class: "mp-lineup-text" },
      h("b", {}, fixed ? `Funds fixed for ${quarterLabel(entry.quarter)}` : "Funds not fixed yet"),
      h("small", {}, fixed
        ? `Set by the admin on ${formatDate(entry.savedAt.slice(0, 10))}; they stay until the admin changes them (next review after ${formatDate(quarterEnd(entry.quarter))}). NAVs, returns and every analysis update daily.`
        : "Showing the automatic selection from the Fund Scorecard until the admin fixes this quarter's funds.")),
    due && canEdit ? h("span", { class: "mp-chip is-warn" }, Icon("alert", { size: 13 }), " Quarterly review due") : null,
    canEdit && !editing ? h("button", { type: "button", class: "mp-btn is-small", onclick: onEdit }, Icon("refresh", { size: 14 }), fixed ? " Change funds" : " Fix these funds") : null);
}

/** Admin: choose each line's fund (best-rated first), the quarter, and save with the edit password. */

// ─── Page ────────────────────────────────────────────────────────────────────

const isinKey = (...selections) => [...new Set(selections.flatMap((f) => Object.values(f ?? {}).map((x) => x?.isin)).filter(Boolean))].sort().join(",");
const PICKS_REFRESH_MS = 60_000;   // backup re-read of the fixed line-up (saves are also pushed live)

export function renderModelPortfolioPage(view) {
  const live = liveBand();
  const state = { active: MODEL_PORTFOLIOS[0], custom: false, include: {}, dd: { phase: 3, n50: true, n500: true, mode: "value" }, editing: false, ov: { tab: "A", pair: null } };
  const funds = new Map();    // "<id>|A" → selection
  const inputs = new Map();   // benchmark code → index series
  const holdings = new Map(); // "<isin,isin…>" → PulseDB holdings of those funds (undefined while loading)
  const picks = { baskets: {}, canEdit: false, stamps: {}, ready: false };   // the admin's fixed line-up, as last read from the server
  const selector = h("nav", { class: "mp-selector", "aria-label": "Model portfolios" });
  const detail = h("div", { class: "mp-detail" });

  const includeOf = (p) => (state.include[p.id] ??= { debt: true, commodity: true, debtLines: {} });

  /** Reads the fixed line-up; a basket whose funds changed is reloaded (so the team sees an admin change at once). */
  async function refreshPicks() {
    const r = await loadModelPicks();
    const first = !picks.ready;
    picks.ready = true;
    if (!r) { if (first && !state.custom) draw(); return; }
    picks.canEdit = Boolean(r.canEdit);
    const baskets = r.picks?.baskets ?? {};
    const changed = [];
    for (const p of MODEL_PORTFOLIOS) {
      const stamp = JSON.stringify(baskets[p.id] ?? null);
      if (picks.stamps[p.id] !== undefined && picks.stamps[p.id] !== stamp) changed.push(p);
      picks.stamps[p.id] = stamp;
    }
    picks.baskets = baskets;
    for (const p of changed) {
      if (state.editing && state.editor?.id === p.id) continue;   // being edited: the admin's preview stays until Save / Cancel
      funds.delete(`${p.id}|A`); funds.delete(`${p.id}|B`);
    }
    if (!state.custom && changed.includes(state.active)) { draw(); load(state.active); }
    else if (first && !state.custom) draw();
  }
  const picksReady = refreshPicks();
  // Live: the server announces every save at once (admin → team within a second); the timed re-read is the backup.
  let picksStream = null;
  try {
    picksStream = new EventSource("/api/model-portfolio-picks/events");
    picksStream.addEventListener("picks", () => { if (detail.isConnected) refreshPicks(); else picksStream.close(); });
  } catch { picksStream = null; }
  const timer = setInterval(() => {
    if (!view.isConnected || !detail.isConnected) { clearInterval(timer); picksStream?.close(); return; }
    refreshPicks();
  }, PICKS_REFRESH_MS);
  window.addEventListener("hashchange", function leave() {
    if (!detail.isConnected) { picksStream?.close(); clearInterval(timer); window.removeEventListener("hashchange", leave); }
  });
  const onVisible = () => {
    if (!detail.isConnected) { document.removeEventListener("visibilitychange", onVisible); return; }
    if (document.visibilityState === "visible") refreshPicks();
  };
  document.addEventListener("visibilitychange", onVisible);

  // Portfolio Builder: names → the basket's client PDF (the page's own Debt / Commodity switches apply).
  const dialog = builderDialog();
  let building = false;
  let customPdfHandler = null;
  async function buildPdf() {
    if (state.custom && customPdfHandler) return customPdfHandler();
    const choice = await dialog.open({ portfolios: MODEL_PORTFOLIOS, activeId: state.active.id });
    if (!choice) return;
    const p = MODEL_PORTFOLIOS.find((x) => x.id === choice.basketId) ?? state.active;
    building = true; drawSelector();
    try {
      await load(p);
      const pb = basketOf(p);   // with any category the admin changed
      const alloc = effectiveAllocation(p.allocation, includeOf(p));
      const inp = inputs.get(p.benchmark.code);
      const options = choice.keys.map((key) => {
        const f = funds.get(`${p.id}|${key}`) ?? null;
        const slots = f && inp ? portfolioSlots(pb, key, f, alloc) : null;
        return { key, funds: f, perf: slots ? backtest(slots, inp.bench, inp.n500) : null, phases: slots ? bearPhases(slots, inp.n50, inp.n500, inp.n50Proxy) : null,
          risk: slots ? riskFigures(slots, inp.bench) : null };
      });
      // Each fund's disclosed holdings (PulseDB) for the market-cap, sector and asset split — the Portfolio Analysis source.
      const isins = options.flatMap((o) => Object.values(o.funds ?? {}).map((x) => x?.isin)).filter(Boolean);
      const fundHoldings = await loadFundHoldings(isins);
      const reportDate = todayIso();
      const doc = await renderPortfolioPdf({ portfolio: pb, alloc, options, plans: choice.plans, fundHoldings, clientName: choice.clientName, reportDate,
        catName: (slug) => (slug === SECOND_SECTOR_SLUG ? "Sectoral / Thematic" : catName(slug)) });
      printElement(doc, `${choice.clientName} - ${p.name} Model Portfolio - ${reportDate}`);
    } finally {
      building = false; drawSelector();
    }
  }

  function drawSelector() {
    const card = (label, sub, risk, accent, on, onclick, level) => h("button", { type: "button", class: `mp-sel${on ? " is-on" : ""}`, style: { "--accent": `var(--${accent})` }, "aria-pressed": String(on), onclick },
      h("span", { class: "mp-sel-meter" }, [1, 2, 3, 4, 5].map((k) => h("i", { class: k <= level ? "is-on" : "" }))),
      h("span", { class: "mp-sel-name" }, label), h("span", { class: "mp-sel-sub" }, sub), h("span", { class: "mp-sel-risk" }, risk));
    // The Portfolio Builder (client PDF) sits on its own row, directly above the Custom card (same column, same width).
    const customReady = state.custom && customPdfHandler;
    const builderSub = building ? "Preparing the PDF…" : customReady ? "Client PDF for your Custom Portfolio" : "Client PDF";
    const builder = h("button", { type: "button", class: "mp-sel-builder", disabled: building || (state.custom && !customReady), onclick: buildPdf, "aria-label": "Portfolio Builder: make the client PDF" },
      h("span", { class: "mp-sel-builder-icon" }, Icon(building ? "refresh" : "file", { size: 18 })),
      h("span", { class: "mp-sel-builder-text" }, h("b", {}, "Portfolio Builder"), h("small", {}, builderSub)),
      Icon("arrowRight", { size: 16 }));
    selector.replaceChildren(
      h("div", { class: "mp-sel-top" }, builder),
      ...MODEL_PORTFOLIOS.map((p, i) => card(p.name, p.horizon, p.riskLabel, p.accent, !state.custom && p === state.active, () => select(p), i + 1)),
      card("Custom", "Build your own", "Any mix", "green", state.custom, () => openCustom(), 0));
  }

  /** A basket option's lines for Custom: its funds and weights exactly as this page shows them (switches included). */
  const DEBT_ESTIMATES = { "short-duration": ["shortDuration", "Short Duration debt", APPROX_ANNUAL_RETURN.shortDuration], liquid: ["liquid", "Liquid debt", APPROX_ANNUAL_RETURN.liquid] };
  async function basketLines(id, key) {
    const base = MODEL_PORTFOLIOS.find((x) => x.id === id);
    if (!base) return [];
    await load(base);
    const p = basketOf(base);
    const alloc = effectiveAllocation(p.allocation, includeOf(p));
    const f = funds.get(`${id}|${key}`) ?? {};
    return lineWeights(p, key, alloc).map((l) => {
      const est = DEBT_ESTIMATES[l.slug];
      if (est) return { slug: est[0], weight: l.weight, fund: { code: `est-${est[0]}`, name: `${est[1]} — estimate, ${pct(est[2])} a year`, amc: "", series: null, approxAnnual: est[2] } };
      return f[l.slug] ? { slug: l.slug, weight: l.weight, fund: f[l.slug] } : null;
    }).filter(Boolean);
  }
  function openCustom(start = null) {
    if (state.editing) stopEditing();
    state.custom = true; state.editing = false;
    drawSelector();
    renderCustom(detail, { basketLines, start, dialog, page: {
      setBuilding: (v) => { building = v; drawSelector(); },
      setCustomPdf: (fn) => { customPdfHandler = fn; drawSelector(); },
      building: () => building,
    } });
    window.scrollTo({ top: detail.getBoundingClientRect().top + scrollY - 90, behavior: "smooth" });
  }

  /** Leaves the fund editor; a previewed (unsaved) line-up is dropped and the saved one loads again. */
  function stopEditing() {
    const id = state.editor?.id;
    state.editing = false; state.editor = null; state.previewLineup = null; previewToken++;
    if (id && state.previewed) {
      state.previewed = false;
      funds.delete(`${id}|A`); funds.delete(`${id}|B`);
      const basket = MODEL_PORTFOLIOS.find((x) => x.id === id);
      if (basket) load(basket);
    }
  }
  /** Preview: the chosen funds with their live figures, in place of the saved line-up (not saved). */
  let previewToken = 0;
  async function previewFunds(p, choice) {
    const token = ++previewToken;
    const view = applyLineup(p, choice);
    const [A, B] = await Promise.all(["A", "B"].map((k) => loadFixedOption(optionSlugs(view, k), choice[k], PLAN)));
    if (token !== previewToken || !state.editing || state.editor?.id !== p.id) return;
    state.previewed = true;
    state.previewLineup = { swaps: choice.swaps, mix: choice.mix ?? null };
    funds.set(`${p.id}|A`, A); funds.set(`${p.id}|B`, B);
    if (!state.custom && state.active === p) draw();
  }

  function select(p) {
    if (state.editing) stopEditing();
    state.custom = false; state.active = p; state.editing = false; state.ov = { tab: state.ov.tab, pair: null }; customPdfHandler = null;
    drawSelector(); draw(); load(p);
  }

  /** The basket as it stands: with the categories and mix the admin changed (saved, or being previewed in the editor). */
  function basketOf(base) {
    const previewing = state.editing && state.editor?.id === base.id && state.previewed;
    return applyLineup(base, previewing ? state.previewLineup : picks.baskets[base.id]);
  }

  function draw() {
    if (state.custom) return;
    const base = state.active;
    const p = basketOf(base);
    const include = includeOf(p);
    const alloc = effectiveAllocation(p.allocation, include);
    const fA = funds.get(`${p.id}|A`), fB = funds.get(`${p.id}|B`);
    const inp = inputs.get(p.benchmark.code);
    const ready = fA && fB && inp;
    const slotsA = ready ? portfolioSlots(p, "A", fA, alloc) : null;
    const slotsB = ready ? portfolioSlots(p, "B", fB, alloc) : null;
    const btA = ready ? backtest(slotsA, inp.bench, inp.n500) : null;
    const btB = ready ? backtest(slotsB, inp.bench, inp.n500) : null;
    const phA = ready ? bearPhases(slotsA, inp.n50, inp.n500, inp.n50Proxy) : null;
    const phB = ready ? bearPhases(slotsB, inp.n50, inp.n500, inp.n50Proxy) : null;
    const entry = picks.baskets[p.id] ?? null;
    // Look-through from the funds' disclosed holdings (loaded once per set of funds).
    const hKey = fA && fB ? isinKey(fA, fB) : null;
    const held = hKey ? holdings.get(hKey) : undefined;
    if (hKey && !holdings.has(hKey)) {
      holdings.set(hKey, undefined);
      loadFundHoldings(hKey.split(",")).then((r) => { holdings.set(hKey, r ?? null); if (!state.custom && state.active === base) draw(); });
    }
    const linesA = fA ? optionLines(p, "A", fA, alloc) : null, linesB = fB ? optionLines(p, "B", fB, alloc) : null;
    const ltA = held === undefined ? undefined : lookThrough(linesA, held);
    const ltB = held === undefined ? undefined : lookThrough(linesB, held);
    // Fund details (AUM, age, riskometer, exit load) for the facts table and the fund-size check.
    if (fA && fB) ensureMeta([...linesA, ...linesB].map((l) => l.fund?.code)).then((fresh) => { if (fresh && !state.custom && state.active === base) draw(); });
    const xA = linesA ? xrayOf(linesA, held, ltA) : { matrix: undefined, checks: undefined };
    const xB = linesB ? xrayOf(linesB, held, ltB) : { matrix: undefined, checks: undefined };
    const riskA = ready ? riskFigures(slotsA, inp.bench) : undefined;
    const riskB = ready ? riskFigures(slotsB, inp.bench) : undefined;
    const riskRows = ready ? [
      { label: "Option A", color: LINE.A, fig: riskA?.portfolio ?? null },
      { label: "Option B", color: LINE.B, fig: riskB?.portfolio ?? null },
      { label: p.benchmark.name, color: LINE.bench, fig: riskA?.benchmark ?? riskB?.benchmark ?? null, index: true },
    ] : [{ fig: undefined }];
      // The editor is made once per editing session (its choices stay while the preview redraws the page).
    if (state.editing && fA && fB && state.editor?.id !== p.id) {
      state.editor = { id: p.id, el: lineupEditor(base, {
        selection: { A: fA, B: fB }, entry: picks.baskets[base.id] ?? null,
        helpers: { catName, assetClass, amcBadge, scoreTone, pct, num, scorecardHref },
        onCancel: () => { stopEditing(); draw(); },
        onSaved: (saved) => {
          picks.baskets = saved.baskets ?? {};
          for (const x of MODEL_PORTFOLIOS) picks.stamps[x.id] = JSON.stringify(picks.baskets[x.id] ?? null);
          state.previewed = true;   // reload the basket from the line-up just saved
          stopEditing();
          draw();
        },
        onPreview: (choice) => previewFunds(base, choice),
      }) };
    }
    const editor = state.editing && state.editor?.id === p.id ? state.editor.el : null;

    detail.replaceChildren(...[
      hero(p, alloc, include, (k) => {
        // Debt back on after every line was switched off: all three lines come back.
        if (k === "debt" && DEBT_LINES.every(({ key }) => include.debtLines[key] === false)) { include.debtLines = {}; include.debt = true; }
        else include[k] = !include[k];
        draw();
      }, (line) => { include.debtLines[line] = include.debtLines[line] === false; draw(); }),
      lineupBar(entry, picks.canEdit, state.editing, picks.ready, () => { state.editing = true; draw(); }),
      ...(editor ? [editor] : []),
      h("section", { class: "mp-to-custom" },
        h("span", {}, Icon("layers", { size: 16 }), " Adjust this basket for a client — open it in Custom with its funds and weights:"),
        ["A", "B"].map((k) => h("button", { type: "button", class: "mp-btn is-small is-ghost", onclick: () => openCustom({ id: base.id, key: k }) }, `Customise Option ${k}`))),
      jumpBar([["mp-s-funds", "Funds"], ["mp-s-perf", "Performance"], ["mp-s-health", "Health check"], ["mp-s-overlap", "Overlap"], ["mp-s-risk", "Risk ratios"],
        ["mp-s-lt", "Look-through"], ["mp-s-crash", "Crash test"], ["mp-s-facts", "Fund facts"]]),
      anchor("mp-s-funds", h("div", { class: "mp-compare" }, optionPanel(p, "A", fA, alloc, btA), optionPanel(p, "B", fB, alloc, btB))),
      anchor("mp-s-perf", performanceCard(p, btA, btB)),
      anchor("mp-s-health", healthCard([{ key: "A", title: `Option A · ${p.equityOptions.A.shortName}`, checks: xA.checks }, { key: "B", title: `Option B · ${p.equityOptions.B.shortName}`, checks: xB.checks }])),
      anchor("mp-s-overlap", overlapCard([{ key: "A", title: "Option A", matrix: xA.matrix }, { key: "B", title: "Option B", matrix: xB.matrix }],
        { ...state.ov, set: (c) => { Object.assign(state.ov, c); draw(); } })),
      anchor("mp-s-risk", riskCard(riskRows)),
      anchor("mp-s-lt", lookThroughCard(p, ltA, ltB)),
      anchor("mp-s-crash", drawdownCard(phA, phB, state.dd, (change) => { Object.assign(state.dd, change); draw(); })),
      anchor("mp-s-facts", linesA && linesB ? factsCard([{ key: "A", title: "Option A", lines: factLines(linesA) }, { key: "B", title: "Option B", lines: factLines(linesB) }]) : null)].filter(Boolean));
  }

  const loading = new Map();   // "<id>" → the job loading that basket's funds (one at a time per basket)
  async function load(p) {
    await picksReady;
    const tasks = [];
    if (!inputs.has(p.benchmark.code)) tasks.push(loadBacktestInputs(p.benchmark.code).then((r) => inputs.set(p.benchmark.code, r)));
    if (!funds.has(`${p.id}|A`)) {
      if (!loading.has(p.id)) {
        const entry = picks.baskets[p.id] ?? null;
        loading.set(p.id, loadBasketFunds(applyLineup(p, isFixed(entry) ? entry : null), isFixed(entry) ? entry : null, PLAN, { requireFiveYears: REQUIRE_FIVE_YEAR_RECORD })
          .then(({ A, B }) => {
            // A newer line-up arrived while loading: keep only a result that matches what is fixed now.
            if (JSON.stringify(picks.baskets[p.id] ?? null) === JSON.stringify(entry)) { funds.set(`${p.id}|A`, A); funds.set(`${p.id}|B`, B); }
          })
          .catch(() => { funds.set(`${p.id}|A`, { _reasons: {} }); funds.set(`${p.id}|B`, { _reasons: {} }); })
          .finally(() => loading.delete(p.id)));
      }
      tasks.push(loading.get(p.id));
    }
    await Promise.all(tasks);
    if (!funds.has(`${p.id}|A`)) return load(p);   // the line-up changed meanwhile: load the new one
    if (!state.custom && state.active === p) draw();
  }

  drawSelector();
  draw();
  load(state.active);

  view.replaceChildren(h("main", { class: "mp" },
    h("section", { class: "site-band frx-band" },
      live.layer,
      h("div", { class: "site-band-inner live-band-row" },
        h("div", {},
          h("div", { class: "ds-eyebrow" }, "Prosperr Wealth"),
          h("h1", {}, "Portfolio Builder"),
          h("p", { class: "frx-band-text" }, "Five ready baskets across risk profiles, each with two options built from the top of the Fund Scorecard — or build your own.")),
        h("div", { class: "live-band-end" }, live.pulse, h("span", { class: "fsc-internal" }, Icon("lock", { size: 14 }), "Internal use only")))),
    live.ticker,
    h("div", { class: "home-container mp-body" }, selector, detail),
    dialog.element));
}
