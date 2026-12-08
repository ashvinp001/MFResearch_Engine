/**
 * Model Portfolios — five risk-profile baskets (two options each) and a Custom Portfolio builder.
 *
 * Basket view: allocation donut with Debt / Commodity switches (a switched-off sleeve moves to equity; the equity
 * category split stays as in the logic) → Option A | Option B holdings → historical performance of both options against the basket's
 * benchmark and NIFTY 500 → equity market-cap look-through → bear-phase drawdowns (click a phase for its chart).
 * Custom view: pick a category → choose from its top 5 funds (3Y / 5Y returns) → set % → Lumpsum or SIP amount →
 * returns against NIFTY 500 with charts.
 */

import { h } from "../../design-system/components/dom.js";
import { Icon } from "../../design-system/components/icons.js";
import { DASH, formatDate } from "../shared/format.js";
import { liveBand } from "../shared/live-band.js";
import { ROUTES } from "../shared/site-config.js";
import { MODEL_PORTFOLIOS, DEFENSIVE_SPLIT, APPROX_ANNUAL_RETURN, GOLD_FOF_SLUG, REQUIRE_FIVE_YEAR_RECORD, SECOND_SECTOR_SLUG, equityLookThrough } from "../../calculation-engine/model-portfolio/config.js";
import { categoryFunds, loadPortfolioOption } from "./model-portfolio/portfolio-data.js";
import { backtest, bearPhases, effectiveAllocation, loadBacktestInputs, portfolioSlots, simulate } from "./model-portfolio/portfolio-backtest.js";
import { EQUITY_CATEGORIES } from "./fund-research/research-config.js";
import { HYBRID_CATEGORIES } from "./fund-scorecard/scorecard-config.js";

const PLAN = "Direct";
const CAT_NAMES = {
  ...Object.fromEntries([...EQUITY_CATEGORIES, ...HYBRID_CATEGORIES].map((c) => [c.slug, c.name])),
  [SECOND_SECTOR_SLUG]: "Sectoral · 2nd sector", [GOLD_FOF_SLUG]: "Gold FoF", shortDuration: "Short Duration", liquid: "Liquid",
};
const catName = (slug) => CAT_NAMES[slug] ?? slug;
const EQUITY_SLUGS = new Set(EQUITY_CATEGORIES.map((c) => c.slug));
const assetClass = (slug) => (EQUITY_SLUGS.has(slug) || slug === SECOND_SECTOR_SLUG ? "equity"
  : slug === GOLD_FOF_SLUG ? "commodity" : ["arbitrage", "shortDuration", "liquid"].includes(slug) ? "debt" : "hybrid");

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

function hero(p, alloc, include, onToggle) {
  const segs = allocationSegments(alloc);
  const changed = !include.debt || !include.commodity;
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
        p.allocation.defensive > 0 ? sleeveSwitch("Debt", include.debt, `${p.allocation.defensive}% · arbitrage, short duration, liquid`, () => onToggle("debt")) : null,
        p.allocation.gold > 0 ? sleeveSwitch("Commodity", include.commodity, `${p.allocation.gold}% · Gold Fund of Fund`, () => onToggle("commodity")) : null,
        changed ? h("p", { class: "mp-switch-note" }, Icon("info", { size: 13 }), " The switched-off share is added to equity; the split between equity categories stays as in the logic. Every figure below is recalculated.") : null)),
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
        : h("span", { class: "mp-hc-score is-q2" }, h("b", {}, `#${fund.rank}`), h("small", {}, "By 3Y")),
      h("div", { class: "mp-hc-metrics" }, metric("3Y", pct(fund.r3y)), metric("5Y", pct(fund.r5y))),
      href ? h("a", { href, class: "mp-hc-link", title: "Open in Fund Scorecard", "aria-label": `Open ${catName(slug)} in Fund Scorecard` }, Icon("arrowRight", { size: 14 })) : null));
}

/** The debt sleeve as one card: the arbitrage fund plus the two estimated categories. */
function debtCard(def, arb, reason) {
  const rows = [
    { label: "Arbitrage", weight: (DEFENSIVE_SPLIT.arbitrage / 100) * def,
      detail: arb === undefined ? "Loading…" : arb ? arb.name : (reason ?? "No rated fund"), amc: arb?.amc, ret: arb ? pct(arb.r3y) : null },
    { label: "Short Duration", weight: (DEFENSIVE_SPLIT.shortDuration / 100) * def, detail: `Category estimate · ${pct(APPROX_ANNUAL_RETURN.shortDuration)} p.a.`, est: true },
    { label: "Liquid", weight: (DEFENSIVE_SPLIT.liquid / 100) * def, detail: `Category estimate · ${pct(APPROX_ANNUAL_RETURN.liquid)} p.a.`, est: true },
  ];
  return h("div", { class: "mp-hc is-debt is-group" },
    weightRing(def, "debt"),
    h("div", { class: "mp-hc-body" },
      h("span", { class: "mp-hc-cat is-debt" }, "Debt sleeve"),
      h("div", { class: "mp-debt-rows" }, rows.map((r) => h("div", { class: `mp-debt-row${r.est ? " is-est" : ""}` },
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

  // Weighted summary over the picked, scored funds.
  const holdings = [
    ...opt.categories.map(({ slug, weight }) => ({ slug, weight: (weight / 100) * alloc.equity })),
    { slug: hybrid, weight: alloc.hybrid }, { slug: "arbitrage", weight: (DEFENSIVE_SPLIT.arbitrage / 100) * alloc.defensive },
    { slug: GOLD_FOF_SLUG, weight: alloc.gold },
  ].filter((x) => x.weight > 0);
  const scored = holdings.map((x) => ({ ...x, f: funds?.[x.slug] })).filter((x) => x.f && x.f.score !== null && x.f.score !== undefined);
  const scoreW = scored.reduce((a, x) => a + x.weight, 0);
  const avgScore = scoreW ? scored.reduce((a, x) => a + x.f.score * x.weight, 0) / scoreW : null;
  const houses = funds ? new Set(holdings.map((x) => funds[x.slug]?.amc).filter(Boolean)).size : null;
  const r = (period) => perf?.find((x) => x.period === period)?.cagr ?? null;

  // Composition strip: one segment per holding, shaded by asset class.
  const strip = h("div", { class: "mp-strip", role: "img", "aria-label": "Allocation by holding" },
    [...opt.categories.map(({ slug, weight }) => ({ slug, w: (weight / 100) * alloc.equity, cls: "equity" })),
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
      h("div", {}, h("small", {}, "3Y CAGR"), h("b", {}, pct(r("3Y")))),
      h("div", {}, h("small", {}, "5Y CAGR"), h("b", {}, pct(r("5Y")))),
      h("div", {}, h("small", {}, "Avg. score"), h("b", {}, avgScore === null ? DASH : avgScore.toFixed(0))),
      h("div", {}, h("small", {}, "Fund houses"), h("b", {}, houses === null ? DASH : String(houses)))),
    h("div", { class: "mp-option-strip" }, strip),
    section("Equity", alloc.equity, ...opt.categories.map(({ slug, weight, role }) => card(slug, (weight / 100) * alloc.equity, role))),
    section("Hybrid", alloc.hybrid, card(hybrid, alloc.hybrid)),
    section("Debt", alloc.defensive, debtCard(alloc.defensive, get("arbitrage"), reasons.arbitrage)),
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

function marketCapCard(p) {
  const rows = ["A", "B"].map((k) => ({ key: k, name: p.equityOptions[k].shortName, lt: equityLookThrough(p.equityOptions[k].categories) }));
  const SEG = [{ k: "large", label: "Large cap", color: "var(--navy)" }, { k: "mid", label: "Mid cap", color: "var(--violet)" }, { k: "small", label: "Small cap", color: "var(--green)" }];
  return h("section", { class: "mp-card" },
    h("div", { class: "mp-card-head" }, h("div", {}, h("h3", {}, "Equity Market-Cap Look-Through"), h("p", {}, "Where the equity money ends up, by company size.")),
      legend(SEG.map((s) => ({ label: s.label, color: s.color })))),
    h("div", { class: "mp-mc" }, rows.map((r) => h("div", { class: "mp-mc-row" },
      h("div", { class: "mp-mc-name" }, h("span", { class: `mp-mc-letter is-${r.key.toLowerCase()}` }, r.key), r.name),
      h("div", { class: "mp-mc-bar" }, SEG.map((s) => (r.lt[s.k] > 0 ? h("span", { style: { width: `${r.lt[s.k]}%`, "--c": s.color }, title: `${s.label}: ${r.lt[s.k]}%` }, r.lt[s.k] >= 9 ? `${r.lt[s.k]}%` : "") : null)))))),
    h("div", { class: "mp-mc-donuts" }, rows.map((r) => h("div", { class: "mp-mc-donut" },
      donut(SEG.map((s) => ({ label: s.label, value: r.lt[s.k], color: s.color })), { size: 128, thickness: 20, centre: `${r.lt.large}%`, sub: "Large cap" }),
      h("span", {}, `Option ${r.key}`)))),
    h("p", { class: "mp-foot" }, "Estimated from each category's SEBI mandate and typical holdings."));
}

function drawdownCard(phasesA, phasesB, view, setView) {
  const head = h("div", { class: "mp-card-head" },
    h("div", {}, h("h3", {}, "Drawdown Analysis — Bear Markets"), h("p", {}, "How far each option fell from the start of a crash to its lowest point. Click a phase for its chart.")),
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
    return h("button", { type: "button", class: `mp-phase${on ? " is-on" : ""}`, "aria-pressed": String(on), onclick: () => setView({ phase: i }) },
      h("span", { class: "mp-phase-year" }, a.short),
      h("span", { class: "mp-phase-name" }, a.name),
      bar("A", a.portfolio, LINE.A), bar("B", b.portfolio, LINE.B),
      view.n50 ? bar("N50", a.nifty50, LINE.n50) : null,
      view.n500 ? bar("N500", a.nifty500, LINE.n500Bar) : null);
  });

  const a = phasesA[view.phase], b = phasesB[view.phase];
  const series = [
    a.path ? { key: "A", label: "Option A", color: LINE.A, values: a.path } : null,
    b.path ? { key: "B", label: "Option B", color: LINE.B, values: b.path } : null,
    view.n50 && a.n50Path ? { key: "n50", label: "NIFTY 50", color: LINE.n50, values: a.n50Path, dashed: true } : null,
    view.n500 && a.n500Path ? { key: "n500", label: "NIFTY 500", color: LINE.n500, values: a.n500Path, dotted: true } : null,
  ].filter(Boolean);
  const shadeUntil = a.inPhase.lastIndexOf(true);
  const cushion = a.portfolio !== null && a.nifty500 !== null ? a.portfolio - a.nifty500 : null;
  const facts = [
    { label: "Option A fall", value: pct(a.portfolio), tone: "a" },
    { label: "Option B fall", value: pct(b.portfolio), tone: "b" },
    { label: a.n50FromFund ? "NIFTY 50 fall (via index fund)" : "NIFTY 50 fall", value: a.nifty50 === null ? "No data" : pct(a.nifty50), hint: a.n50FromFund ? "UTI Nifty 50 Index Fund NAV" : "" },
    { label: "NIFTY 500 fall", value: a.nifty500 === null ? "No data" : pct(a.nifty500) },
    { label: "Value after recovery window", value: a.path ? `${a.path.at(-1)?.toFixed(1) ?? DASH} / ${b.path?.at(-1)?.toFixed(1) ?? DASH}` : DASH, hint: "Option A / B, start = 100" },
  ];
  const detail = h("div", { class: "mp-phase-detail" },
    h("div", { class: "mp-phase-detail-head" },
      h("div", {}, h("h4", {}, `${a.name} · ${formatDate(a.start)} – ${formatDate(a.end)}`), h("p", {}, a.story)),
      cushion !== null ? h("span", { class: `mp-verdict ${cushion >= 0 ? "is-pos" : "is-neg"}` },
        Icon(cushion >= 0 ? "shield" : "alert", { size: 14 }), ` Option A fell ${Math.abs(cushion * 100).toFixed(1)} pts ${cushion >= 0 ? "less" : "more"} than NIFTY 500`) : null),
    a.note || a.sources.length ? h("div", { class: "mp-note" }, Icon("info", { size: 14 }), h("span", {}, [a.note, ...a.sources].filter(Boolean).join(" "))) : null,
    h("div", { class: "mp-facts" }, facts.map((f) => h("div", { class: `mp-fact${f.tone ? ` is-${f.tone}` : ""}`, title: f.hint ?? "" }, h("small", {}, f.label), h("b", {}, f.value)))),
    legend(series.map((s) => ({ label: s.label, color: s.color, dashed: s.dashed, dotted: s.dotted })).concat([{ label: "Crash period (shaded)", color: "color-mix(in srgb, var(--text-muted) 18%, var(--surface))" }])),
    lineChart(series, a.dates, { height: 230, base: 100, shadeUntil, format: (v) => v.toFixed(0), label: `${a.name} — value of 100 invested at the start` }));

  return h("section", { class: "mp-card" }, head, h("div", { class: "mp-phases" }, ...tiles), detail,
    h("p", { class: "mp-foot" }, "Value of 100 invested at each phase start (weekly), with four months after the bottom to show the recovery. Debt sleeves use category-average returns; the indices are price indices."));
}

// ─── Custom Portfolio ────────────────────────────────────────────────────────

const CUSTOM_GROUPS = [
  { title: "Equity", items: EQUITY_CATEGORIES.map((c) => ({ slug: c.slug, name: c.name, accent: c.accent })) },
  { title: "Hybrid", items: HYBRID_CATEGORIES.filter((c) => c.slug !== "arbitrage").map((c) => ({ slug: c.slug, name: c.name, accent: c.accent })) },
  { title: "Debt", items: [{ slug: "arbitrage", name: "Arbitrage", accent: "steel" }] },
  { title: "Commodity", items: [{ slug: GOLD_FOF_SLUG, name: "Gold Fund of Fund", accent: "amber" }] },
];

function renderCustom(container) {
  const s = { cat: null, list: null, slots: [], mode: "lumpsum", amount: 500000, years: 5, result: null };
  const total = () => s.slots.reduce((a, x) => a + (Number(x.weight) || 0), 0);
  const ready = () => s.slots.length > 0 && Math.abs(total() - 100) < 0.01 && s.amount > 0;

  async function openCategory(item) {
    s.cat = item; s.list = null; draw();
    const r = await categoryFunds(item.slug, PLAN);
    if (s.cat === item) { s.list = r; draw(); }
  }
  function addFund(fund) {
    if (s.slots.some((x) => x.fund.code === fund.code)) return;
    const left = Math.max(0, 100 - total());
    s.slots.push({ slug: s.cat.slug, fund, weight: left }); s.result = null; draw();
  }
  function equalSplit() {
    const n = s.slots.length; if (!n) return;
    const base = Math.floor(100 / n);
    s.slots.forEach((x, i) => { x.weight = base + (i < 100 - base * n ? 1 : 0); });
    s.result = null; draw();
  }
  async function run() {
    if (!ready()) return;
    s.result = "loading"; draw();
    const { n500 } = await loadBacktestInputs("OB56");
    const slots = s.slots.map((x) => ({ label: x.slug, kind: assetClass(x.slug), weight: x.weight, series: x.fund.series }));
    s.result = { slots, n500, bt: backtest(slots, n500, n500) };
    draw();
  }

  function picker() {
    return h("div", { class: "mp-cx-picker" },
      CUSTOM_GROUPS.map((g) => h("div", { class: "mp-cx-group" }, h("h4", {}, g.title),
        h("div", { class: "mp-cx-cats" }, g.items.map((it) => h("button", { type: "button", class: `mp-cx-cat${s.cat?.slug === it.slug ? " is-on" : ""}`,
          style: { "--accent": `var(--${it.accent})` }, onclick: () => openCategory(it) }, it.name))))));
  }

  function topFive() {
    if (!s.cat) return h("div", { class: "mp-cx-hint" }, Icon("arrowRight", { size: 16 }), " Choose a category to see its top 5 funds.");
    if (!s.list) return h("div", { class: "mp-empty" }, Icon("refresh", { size: 14 }), ` Loading ${s.cat.name}…`);
    if (!s.list.funds.length) return h("div", { class: "mp-note" }, Icon("alert", { size: 14 }), ` ${s.list.reason}`);
    return h("div", { class: "mp-cx-top" },
      h("h4", {}, `Top 5 — ${s.cat.name}`),
      h("div", { class: "mp-table-wrap" }, h("table", { class: "mp-table is-funds" },
        h("thead", {}, h("tr", {}, h("th", { class: "is-rank" }, "#"), h("th", { class: "is-fund" }, "Fund"), h("th", {}, "Score"), h("th", {}, "3Y"), h("th", {}, "5Y"), h("th", {}, ""))),
        h("tbody", {}, s.list.funds.slice(0, 5).map((f) => {
          const added = s.slots.some((x) => x.fund.code === f.code);
          return h("tr", {}, h("td", { class: "is-rank" }, String(f.rank)),
            h("td", { class: "is-fund" }, h("div", { class: "mp-cx-fund" }, amcBadge(f.amc), h("span", {}, f.name))),
            h("td", {}, f.score !== null ? h("span", { class: `mp-pill is-${scoreTone(f.score)}` }, f.score.toFixed(0)) : DASH),
            h("td", {}, pct(f.r3y)), h("td", {}, pct(f.r5y)),
            h("td", {}, h("button", { type: "button", class: `mp-btn is-small${added ? " is-ghost" : ""}`, disabled: added, onclick: () => addFund(f) }, added ? "Added" : "+ Add")));
        })))));
  }

  function basket() {
    const t = total();
    const classes = { equity: 0, hybrid: 0, debt: 0, commodity: 0 };
    s.slots.forEach((x) => { classes[assetClass(x.slug)] += Number(x.weight) || 0; });
    const segs = Object.entries(classes).map(([k, v]) => ({ label: CLASS_META[k].label, value: v, color: CLASS_META[k].color }));
    const rows = s.slots.map((x, i) => h("div", { class: "mp-cx-slot" },
      h("div", { class: "mp-cx-slot-info" }, h("span", { class: `mp-hc-cat is-${assetClass(x.slug)}` }, catName(x.slug)), h("b", {}, x.fund.name),
        h("small", {}, inr(((Number(x.weight) || 0) / 100) * s.amount), s.mode === "sip" ? " / month" : "")),
      h("div", { class: "mp-cx-slot-ctrl" },
        h("input", { type: "number", min: "0", max: "100", step: "1", value: String(x.weight), "aria-label": `Allocation for ${x.fund.name}`,
          onchange: (e) => { x.weight = Math.max(0, Math.min(100, Number(e.target.value) || 0)); s.result = null; draw(); } }),
        h("span", {}, "%"),
        h("button", { type: "button", class: "mp-icon-btn", "aria-label": "Remove", onclick: () => { s.slots.splice(i, 1); s.result = null; draw(); } }, Icon("x", { size: 14 })))));
    const status = Math.abs(t - 100) < 0.01 ? h("span", { class: "mp-total is-ok" }, Icon("checkCircle", { size: 14 }), " 100% allocated")
      : t > 100 ? h("span", { class: "mp-total is-over" }, Icon("alert", { size: 14 }), ` ${num(t)}% — reduce by ${num(t - 100)}%`)
      : h("span", { class: "mp-total" }, `${num(t)}% allocated · ${num(100 - t)}% left`);
    return h("div", { class: "mp-cx-basket" },
      h("h4", {}, "Your portfolio"),
      s.slots.length ? null : h("p", { class: "mp-cx-hint" }, "Add funds from the top-5 lists. Each new fund takes the share still unallocated."),
      ...rows,
      s.slots.length ? h("div", { class: "mp-cx-total" }, status, s.slots.length > 1 ? h("button", { type: "button", class: "mp-btn is-small is-ghost", onclick: equalSplit }, "Equal split") : null) : null,
      s.slots.length ? h("div", { class: "mp-cx-invest" },
        h("h4", {}, "How will you invest?"),
        h("div", { class: "mp-seg" }, [["lumpsum", "Lumpsum"], ["sip", "Monthly SIP"]].map(([k, label]) =>
          h("button", { type: "button", class: s.mode === k ? "is-on" : "", onclick: () => { s.mode = k; if (k === "sip" && s.amount > 200000) s.amount = 25000; if (k === "lumpsum" && s.amount < 50000) s.amount = 500000; s.result = null; draw(); } }, label))),
        h("label", { class: "mp-cx-amount" }, h("span", {}, s.mode === "sip" ? "Amount per month (₹)" : "Amount (₹)"),
          h("input", { type: "number", min: "500", step: "500", value: String(s.amount), onchange: (e) => { s.amount = Math.max(0, Number(e.target.value) || 0); s.result = null; draw(); } })),
        h("div", { class: "mp-seg" }, [3, 5].map((y) => h("button", { type: "button", class: s.years === y ? "is-on" : "", onclick: () => { s.years = y; draw(); } }, `${y} years`)))) : null,
      s.slots.length ? h("button", { type: "button", class: "mp-btn is-primary", disabled: !ready() || s.result === "loading", onclick: run },
        Icon("trend", { size: 15 }), s.result === "loading" ? " Calculating…" : " Show returns vs NIFTY 500") : null,
      h("div", { class: "mp-cx-pie" }, h("h4", {}, "Asset mix"), donut(segs, { size: 150, thickness: 24, centre: `${num(classes.equity)}%`, sub: "Equity" }),
        legend(segs.map((x) => ({ label: x.label, color: x.color, value: `${num(x.value)}%` })))));
  }

  function results() {
    if (!s.result || s.result === "loading") return null;
    const { slots, n500, bt } = s.result;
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
    return h("div", { class: "mp-cx-results" },
      h("section", { class: "mp-card" },
        h("div", { class: "mp-card-head" }, h("div", {}, h("h3", {}, `${s.mode === "sip" ? `SIP of ${inr(s.amount)} a month` : `Lumpsum of ${inr(s.amount)}`} over ${s.years} years`),
          h("p", {}, `${formatDate(sim.start)} to ${formatDate(sim.end)}, today's fund selection.`)),
          legend([{ label: "Your portfolio", color: LINE.A }, { label: "NIFTY 500", color: LINE.n500, dashed: true }, { label: "Money invested", color: LINE.invested, dotted: true }])),
        h("div", { class: "mp-facts is-wide" }, kpis.map((k) => h("div", { class: `mp-fact${k.tone ? ` is-${k.tone}` : ""}` }, h("small", {}, k.label), h("b", {}, k.value)))),
        lineChart([
          { key: "port", label: "Your portfolio", color: LINE.A, values: sim.portfolio },
          sim.benchmark ? { key: "n500", label: "NIFTY 500", color: LINE.n500, values: sim.benchmark, dashed: true } : null,
          { key: "inv", label: "Invested", color: LINE.invested, values: sim.invested, dotted: true },
        ].filter(Boolean), sim.dates, { height: 230, format: inrShort, label: "Value of the investment over time" })),
      h("section", { class: "mp-card" },
        h("div", { class: "mp-card-head" }, h("div", {}, h("h3", {}, "CAGR vs NIFTY 500"), h("p", {}, "Lump sum held to date, by period.")),
          legend([{ label: "Your portfolio", color: LINE.A }, { label: "NIFTY 500", color: LINE.n500Bar }])),
        groupedBars(groups),
        h("div", { class: "mp-table-wrap" }, h("table", { class: "mp-table" },
          h("thead", {}, h("tr", {}, h("th", {}, "Period"), h("th", {}, "Your portfolio"), h("th", {}, "NIFTY 500"), h("th", {}, "Difference"))),
          h("tbody", {}, bt.map((r) => h("tr", {}, h("th", {}, r.period), h("td", {}, h("b", {}, pct(r.cagr)), r.coverage < 0.999 && r.cagr !== null ? h("sup", {}, "*") : null), h("td", {}, pct(r.n500Cagr)),
            h("td", {}, r.alpha500 !== null ? h("span", { class: `mp-alpha ${r.alpha500 >= 0 ? "is-pos" : "is-neg"}` }, `${signed(r.alpha500)} pp`) : DASH)))))),
        h("p", { class: "mp-foot" }, "Hypothetical and based on past NAVs; no rebalancing. * Some funds were launched later — their share is spread over the funds that existed then.")));
  }

  function draw() {
    container.replaceChildren(
      h("section", { class: "mp-hero is-custom", style: { "--accent": "var(--green)" } },
        h("div", { class: "mp-hero-text" }, h("div", { class: "mp-hero-chips" }, h("span", { class: "mp-chip is-accent" }, "Build your own")),
          h("h2", {}, "Custom Portfolio"),
          h("p", {}, "Pick a category, choose from its five best-rated funds, set each fund's share until it adds up to 100%, then enter a lumpsum or SIP amount to compare the returns with NIFTY 500."))),
      h("div", { class: "mp-cx" },
        h("div", { class: "mp-card mp-cx-left" }, picker(), topFive()),
        h("div", { class: "mp-card mp-cx-right" }, basket())),
      results());
  }
  draw();
}

// ─── Page ────────────────────────────────────────────────────────────────────

export function renderModelPortfolioPage(view) {
  const live = liveBand();
  const state = { active: MODEL_PORTFOLIOS[0], custom: false, include: {}, dd: { phase: 3, n50: true, n500: true } };
  const funds = new Map();    // "<id>|A" → selection
  const inputs = new Map();   // benchmark code → index series
  const selector = h("nav", { class: "mp-selector", "aria-label": "Model portfolios" });
  const detail = h("div", { class: "mp-detail" });

  const includeOf = (p) => (state.include[p.id] ??= { debt: true, commodity: true });

  function drawSelector() {
    const card = (label, sub, risk, accent, on, onclick, level) => h("button", { type: "button", class: `mp-sel${on ? " is-on" : ""}`, style: { "--accent": `var(--${accent})` }, "aria-pressed": String(on), onclick },
      h("span", { class: "mp-sel-meter" }, [1, 2, 3, 4, 5].map((k) => h("i", { class: k <= level ? "is-on" : "" }))),
      h("span", { class: "mp-sel-name" }, label), h("span", { class: "mp-sel-sub" }, sub), h("span", { class: "mp-sel-risk" }, risk));
    selector.replaceChildren(
      ...MODEL_PORTFOLIOS.map((p, i) => card(p.name, p.horizon, p.riskLabel, p.accent, !state.custom && p === state.active, () => select(p), i + 1)),
      card("Custom", "Build your own", "Any mix", "green", state.custom, () => { state.custom = true; drawSelector(); renderCustom(detail); }, 0));
  }

  function select(p) {
    state.custom = false; state.active = p;
    drawSelector(); draw(); load(p);
  }

  function draw() {
    if (state.custom) return;
    const p = state.active;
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

    detail.replaceChildren(
      hero(p, alloc, include, (k) => { include[k] = !include[k]; draw(); }),
      h("div", { class: "mp-compare" }, optionPanel(p, "A", fA, alloc, btA), optionPanel(p, "B", fB, alloc, btB)),
      performanceCard(p, btA, btB),
      marketCapCard(p),
      drawdownCard(phA, phB, state.dd, (change) => { Object.assign(state.dd, change); draw(); }));
  }

  async function load(p) {
    const tasks = [];
    if (!inputs.has(p.benchmark.code)) tasks.push(loadBacktestInputs(p.benchmark.code).then((r) => inputs.set(p.benchmark.code, r)));
    if (!funds.has(`${p.id}|A`)) {
      tasks.push((async () => {
        const rule = { requireFiveYears: REQUIRE_FIVE_YEAR_RECORD };
        const a = await loadPortfolioOption(p.equityOptions.A.categories.map((c) => c.slug), p.hybrid.A, PLAN, "A", null, rule);
        funds.set(`${p.id}|A`, a);
        if (state.active === p) draw();
        const b = await loadPortfolioOption(p.equityOptions.B.categories.map((c) => c.slug), p.hybrid.B, PLAN, "B", a, rule);
        funds.set(`${p.id}|B`, b);
      })());
    }
    await Promise.all(tasks);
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
          h("h1", {}, "Model Portfolios"),
          h("p", { class: "frx-band-text" }, "Five ready baskets across risk profiles, each with two options built from the top of the Fund Scorecard — or build your own.")),
        h("div", { class: "live-band-end" }, live.pulse, h("span", { class: "fsc-internal" }, Icon("lock", { size: 14 }), "Internal use only")))),
    live.ticker,
    h("div", { class: "home-container mp-body" }, selector, detail)));
}
