/**
 * Portfolio Builder — the client PDF of one model portfolio basket, in the Portfolio Analysis report's format
 * (US Letter pages, the same page furniture, tables and section styles).
 *
 * renderPortfolioPdf({ portfolio, alloc, options, plans, fundHoldings, clientName, advisorName, reportDate, catName })
 *   plans: [{ mode: "lumpsum" | "sip", amount }] — Lumpsum, Monthly SIP or both, as asked in the pop-up
 *   → Promise<HTMLElement> (.dr-doc of pages, ready for printElement)
 *   options: [{ key: "A" | "B", funds, perf (backtest rows), phases (bearPhases rows), risk (riskFigures) }]
 *   fundHoldings: PulseDB holdings by ISIN (loadFundHoldings) — the real market-cap, sector and asset split
 *
 * Pages: cover · 01 Prosperr Recommended Portfolio (amounts per fund; Why These Funds on its own page) · 02 Portfolio Allocation · 03 Fund Performance (category-wise,
 * each category's funds against its benchmark) · 04 Returns & Risk, with the three-line disclaimer on the last page.
 *
 * Client-facing (owner's rule): plain professional facts only — no internal scores or notes — and positive wording only
 * (owner, 2026-12-10): no "behind" / "lagged" remarks and no red for a figure below its benchmark. A figure that cannot be
 * measured is a dash, never estimated.
 */

import { h } from "../../../design-system/components/dom.js";
import { Logo } from "../../../design-system/components/basics.js";
import { DonutSvg } from "../../../design-system/components/infographics.js";
import { DASH, formatDate } from "../../shared/format.js";
import { trueSizeZoom } from "../../shared/print.js";
import { lookThrough, optionLines } from "./look-through.js";
import { GOLD_FOF_SLUG, SECOND_SECTOR_SLUG } from "../../../calculation-engine/model-portfolio/config.js";
import { SNAPSHOT_COLORS } from "../../portfolio-analyzer/reports/snapshot-sheet.js";
import { WHAT_THESE_MEAN } from "../../portfolio-analyzer/reports/detailed-copy.js";
import { rupees } from "../../portfolio-analyzer/reports/snapshot-format.js";
import { MCAP_MIN_ZOOM, allocText, num2, overflowing, pctWhole, pending, sectionWriter, titleCase } from "../../portfolio-analyzer/reports/detailed/page-layout.js";

/** A period's figure only when the chosen funds have (nearly) their own full record for it. */
const FULL_RECORD = 0.95;
const measured = (o, period) => { const r = o.perf?.find((x) => x.period === period); return r && r.coverage >= FULL_RECORD ? r.cagr : null; };
const benchOf = (o, period) => o.perf?.find((x) => x.period === period)?.benchCagr ?? null;
const isNum = (v) => typeof v === "number" && Number.isFinite(v);
/** Fractions (0.124) → "12.40" / "12.4%"; percentages (12.4) → "12.4%". */
const val2 = (v) => (isNum(v) ? (v * 100).toFixed(2) : DASH);
const pc1 = (v) => (isNum(v) ? `${(v * 100).toFixed(1)}%` : DASH);
const pct1 = (v) => (isNum(v) ? `${v.toFixed(1)}%` : DASH);
const signed1 = (v) => (isNum(v) ? `${v >= 0 ? "+" : "−"}${Math.abs(v * 100).toFixed(1)}%` : DASH);
const share = (w) => allocText(Math.round(w * 100) / 100);
const PERIODS = [["r1y", "b1y"], ["r3y", "b3y"], ["r5y", "b5y"]];
const AT_INVESTMENT = "Chosen at investment";
/** Section 03 order: equity from large to small company size, then sector funds, hybrid, arbitrage and gold. */
const CATEGORY_ORDER = ["large-cap", "idx-nifty-500", "large-mid-cap", "flexi-cap", "multi-cap", "focused", "value", "contra", "dividend-yield", "elss",
  "mid-cap", "small-cap", "sectoral-thematic", "aggressive-hybrid", "balanced-advantage", "multi-asset", "equity-savings", "conservative-hybrid", "arbitrage", GOLD_FOF_SLUG];

// ---------- document ----------
export async function renderPortfolioPdf({ portfolio: p, alloc, options, plans = [{ mode: "lumpsum", amount: 500000 }], fundHoldings = null, clientName, advisorName, reportDate, catName }) {
  const stage = h("div", { class: "dr-stage", "aria-hidden": "true", style: { zoom: trueSizeZoom() } });
  document.body.append(stage);
  await document.fonts?.ready;
  const lines = options.map((o) => {
    const raw = o.rows ?? fundRows(p, alloc, o, catName);
    return { ...o, rows: raw.map((r) => (r.fund ? { ...r, fund: { ...r.fund, name: titleCase(r.fund.name) } } : r)) };
  });
  const asOf = latestNav(lines);

  stage.append(cover(p, clientName, formatDate(reportDate)));
  sectionRecommended(stage, p, lines, asOf, plans);
  sectionAllocation(stage, p, lines, fundHoldings);
  sectionPerformance(stage, lines, asOf);
  sectionReturnsRisk(stage, p, lines, asOf);

  const doc = h("div", { class: "dr-doc" }, ...stage.children);
  stage.remove();
  return doc;
}

/** The earliest of the funds' latest NAV dates: every figure is available up to it. */
function latestNav(lines) {
  return lines.flatMap((o) => o.rows.map((r) => r.fund?.series?.last).filter(Boolean)).sort()[0] ?? null;
}

// ---------- cover (the Portfolio Analysis report's cover) ----------
function cover(p, clientName, asOn) {
  return h("section", { class: "dr-page dr-cover ds-paper" },
    h("div", { class: "dr-cover-top" }),
    h("div", { class: "dr-cover-frame" }),
    h("div", { class: "dr-cover-logo" }, Logo({ size: 67 })),
    h("div", { class: "dr-cover-center" },
      h("div", { class: "dr-cover-eyebrow" }, "PRIVATE & CONFIDENTIAL"),
      h("h1", { class: "dr-cover-title" }, ...(p.custom ? [p.name] : ["Model Portfolio", h("br"), p.name])),
      h("div", { class: "dr-cover-rule" }),
      h("div", { class: "dr-cover-for" }, "PREPARED FOR"),
      h("div", { class: "dr-cover-name" }, clientName.toUpperCase()),
      h("div", { class: "dr-cover-date" }, "As On", h("span", { class: "dr-dot" }, "·"), asOn)),
    h("div", { class: "dr-cover-bottom" },
      h("div", { class: "dr-cover-motto" }, "CLARITY.", h("i", {}, "•"), "COMPLIANCE.", h("i", {}, "•"), "CONFIDENCE.")));
}

// ---------- the lines of one option ----------
/** Every line of an option: equity categories, hybrid, the debt sleeve (arbitrage fund + two category lines), gold. */
function fundRows(p, alloc, o, catName) {
  // The same rounded weights (2.5% steps) as the page.
  const CAT = { arbitrage: "Arbitrage", "short-duration": "Short Duration", liquid: "Liquid", [GOLD_FOF_SLUG]: "Gold Fund of Fund" };
  return optionLines(p, o.key, o.funds, alloc).map((r) => ({ ...r, cat: CAT[r.slug] ?? catName(r.slug) }));
}

const optionHead = (p, o, i, text) => h("div", { class: `dr-plan-head ${i ? "is-sip" : "is-lumpsum"}` },
  h("h2", { class: "dr-h" }, `OPTION ${o.key} — ${p.equityOptions[o.key].shortName.toUpperCase()}`), h("p", {}, text));

// ---------- 01 · Prosperr Recommended Portfolio (the report's "Way Forward" format) ----------
const PLAN_TEXT = {
  lumpsum: { tile: "LUMPSUM AMOUNT", column: () => ["LUMPSUM", h("br"), "(₹)"] },
  sip: { tile: "MONTHLY SIP AMOUNT", column: () => ["MONTHLY SIP", h("br"), "(₹)"] },
};

function sectionRecommended(stage, p, lines, asOf, plans) {
  const both = lines.length > 1;
  const w = sectionWriter(stage, { eyebrow: "SECTION 01", title: "Prosperr Recommended Portfolio", footer: "SECTION 01" });
  const kpi = (label, value, variant, extra = "") =>
    h("div", { class: `dr-kpi big is-${variant} ${extra}` }, h("div", { class: "dr-kpi-label" }, label), h("div", { class: "dr-kpi-value" }, value));
  const named = new Set(lines.flatMap((o) => o.rows.map((r) => (r.fund ? `f${r.fund.code}` : r.slug))));
  // Tiles as the report's Way Forward: the amount(s) chosen, then the funds; with one plan, the risk profile too.
  w.block(h("div", { class: "dr-kpis three mpb-kpis" },
    ...plans.map((plan, i) => kpi(PLAN_TEXT[plan.mode].tile, rupees(plan.amount), i ? "navy" : "green", i ? "tinted-navy" : "tinted")),
    kpi("FUNDS RECOMMENDED", String(named.size), plans.length > 1 ? "green" : "navy", plans.length > 1 ? "green-value" : ""),
    ...(plans.length > 1 ? [] : [kpi("RISK PROFILE", p.riskLabel, "green", "green-value")])));
  w.block(h("p", { class: "mpb-lead" }, `${p.description} Risk profile: ${p.riskLabel} · horizon ${p.horizon}.`));

  for (const [i, o] of lines.entries()) {
    if (both) w.block(optionHead(p, o, i, `${p.equityOptions[o.key].label}, across ${o.rows.length} funds.`));
    const ret = (r, k) => h("td", { class: "num" }, r.fund ? pc1(r.fund[k]) : DASH);
    const rows = o.rows.map((r) => h("tr", {},
      h("td", { class: "fund" }, r.fund ? r.fund.name
        : h("span", {}, `${r.cat} Fund`, h("small", { class: "mpb-at" }, r.categoryLine ? " · chosen at the time of investment" : " · to be selected"))),
      h("td", { class: "center cat" }, r.cat.toUpperCase()),
      h("td", { class: "num alloc" }, share(r.weight)),
      ret(r, "r1y"), ret(r, "r3y"), ret(r, "r5y"),
      ...plans.map((plan) => h("td", { class: "num amount" }, rupees((plan.amount * r.weight) / 100)))));
    rows.push(h("tr", { class: "dr-total" },
      h("td", { colspan: 2 }, both ? `Option ${o.key} · Blended Return` : "Total Portfolio · Blended Return"),
      h("td", { class: "num" }, "100%"),
      ...["1Y", "3Y", "5Y"].map((x) => h("td", { class: "num" }, pc1(measured(o, x)))),
      ...plans.map((plan) => h("td", { class: "num" }, rupees(plan.amount)))));
    w.table({
      className: `dr-way mpb-way is-${plans.length}amt${both ? " is-plan" : ""}`,
      head: () => h("thead", {}, h("tr", {}, h("th", { class: "fund" }, "FUND"), h("th", { class: "center" }, "CATEGORY"),
        h("th", { class: "num" }, "ALLOC."), h("th", { class: "num" }, "1Y"), h("th", { class: "num" }, "3Y"), h("th", { class: "num" }, "5Y"),
        ...plans.map((plan) => h("th", { class: "num" }, PLAN_TEXT[plan.mode].column())))),
      groups: rows,
    });
  }
  const debt = lines[0].rows.some((r) => r.categoryLine);
  const amountsNote = plans.length > 1
    ? "Lumpsum amounts are the one-time amount × allocation; Monthly SIP amounts are the monthly amount × allocation, invested every month. "
    : plans[0].mode === "sip" ? "Amounts are the monthly SIP amount × allocation, invested every month. " : "Amounts are the lumpsum amount × allocation. ";
  w.block(h("p", { class: "dr-source" }, amountsNote
    + `Returns are for Direct plans, to the latest NAV date${asOf ? ` (${formatDate(asOf)})` : ""}; 1Y is absolute, 3Y and 5Y are annualised (CAGR). `
    + "Blended returns apply today's fund selection and weights to past prices and are hypothetical. "
    + (debt ? "Short duration and liquid funds hold the short-term part of the debt allocation; they are chosen at the time of investment and use typical category returns here. " : "")
    + "Sources: AMFI NAVs and fund disclosures."));

  // Why These Funds: a page of its own — each fund once, with its share in every option it is part of.
  const why = sectionWriter(stage, { eyebrow: "SECTION 01", title: "Why These Funds", footer: "SECTION 01" });
  const notes = [h("p", { class: "mpb-lead" }, "Each fund is a leading choice in its category from our fund research, picked for the role it plays in the portfolio.")];
  const seen = new Set();
  for (const o of lines) {
    for (const r of o.rows) {
      if (!r.fund || seen.has(r.fund.code)) continue;
      seen.add(r.fund.code);
      const shares = lines.map((x) => [x.key, x.rows.find((y) => y.fund?.code === r.fund.code)]).filter(([, y]) => y);
      const text = both ? shares.map(([k, y]) => `Option ${k} ${share(y.weight)}`).join(" · ") : share(r.weight);
      notes.push(h("div", { class: "dr-why mpb-why" }, h("i"), h("p", {}, h("strong", {}, `${r.fund.name} (${text}): `), whyText(r))));
    }
  }
  if (debt) {
    notes.push(h("div", { class: "dr-why mpb-why" }, h("i"), h("p", {}, h("strong", {}, "Short Duration and Liquid funds: "),
      "They hold the short-term part of the debt allocation, adding stability and easy access to money. The fund is chosen at the time of investment, on the credit quality and yield available then.")));
  }
  fitBlocks(why, notes);
}

/** Keep a run of blocks on the current page, scaled down a little where needed; else they flow onto more pages. */
function fitBlocks(w, nodes, minZoom = 0.8) {
  const wrap = h("div", {}, ...nodes);
  const body = w.page.body;
  body.append(wrap);
  let zoom = 1;
  while (overflowing(body) && zoom > minZoom) {
    zoom = Math.round((zoom - 0.02) * 100) / 100;
    wrap.style.zoom = String(zoom);
  }
  if (!overflowing(body)) return;
  wrap.remove();
  for (const node of nodes) w.block(node);
}

/** What each category brings to the portfolio (client wording, always positive). */
const ROLE = {
  "large-cap": "stability from India's largest, well-established companies",
  "large-mid-cap": "a balance of established leaders and growing mid-sized companies",
  "flexi-cap": "the freedom to invest across large, mid and small companies as opportunities arise",
  "multi-cap": "a spread across large, mid and small companies",
  focused: "a high-conviction portfolio of select companies",
  value: "a value-investing style that complements the growth-oriented funds",
  contra: "a contrarian style that complements the other funds",
  "mid-cap": "growth from mid-sized companies",
  "small-cap": "long-term growth potential from smaller companies",
  "sectoral-thematic": "focused participation in a chosen sector or theme",
  [SECOND_SECTOR_SLUG]: "focused participation in a second sector or theme",
  "multi-asset": "diversification across equity, debt and commodities in one fund",
  "balanced-advantage": "a dynamic equity–debt mix that adjusts with market valuations",
  "aggressive-hybrid": "equity growth with a cushion of debt",
  "equity-savings": "a blend of equity, arbitrage and debt for steadier returns",
  "conservative-hybrid": "steady returns from debt with a small equity component",
  arbitrage: "steady, low-volatility returns from fully hedged positions",
  [GOLD_FOF_SLUG]: "diversification through gold, which tends to move differently from equities",
};

/**
 * One line per fund, always positive (owner, 2026-12-10): its role in the portfolio, then its record — compared with its
 * benchmark over the first period where it is ahead (3Y, then 5Y, then 1Y); without such a period, its own return alone.
 */
function whyText(r) {
  const f = r.fund;
  const kind = /fund$/i.test(r.cat) ? r.cat : `${r.cat} fund`;
  const role = ROLE[r.slug] ? `, chosen for ${ROLE[r.slug]}` : "";
  const lead = `${/^[AEIOU]/i.test(kind) ? "An" : "A"} ${kind} from ${f.amc}${role}.`;
  const periods = [["r3y", "b3y", "Over 3 years it returned", " a year"], ["r5y", "b5y", "Over 5 years it returned", " a year"], ["r1y", "b1y", "Over the last year it returned", ""]];
  const round1 = (v) => Math.round(v * 1000) / 10;
  const ahead = periods.find(([k, b]) => isNum(f[k]) && isNum(f[b]) && f.benchName && round1(f[k]) > round1(f[b]));
  if (ahead) {
    const [k, b, said, unit] = ahead;
    return `${lead} ${said} ${pc1(f[k])}${unit} against ${pc1(f[b])} for ${f.benchName} — ${(round1(f[k]) - round1(f[b])).toFixed(1)} points ahead.`;
  }
  const own = periods.find(([k]) => isNum(f[k]) && f[k] > 0);
  return own ? `${lead} ${own[2]} ${pc1(f[own[0]])}${own[3]}.` : lead;
}

// ---------- 02 · Portfolio Allocation (from each fund's disclosed holdings) ----------
/**
 * buildAllocation over the option's lines, weighted by allocation. Short duration and liquid lines count as debt, and
 * so does the arbitrage fund: its stock positions are fully hedged, so it carries no market or sector exposure (the
 * Portfolio Builder page also places it in Debt).
 */
function optionAllocation(rows, fundHoldings) {
  return lookThrough(rows, fundHoldings);   // shared with the Builder page's look-through card
}

function bars(items, { thin = false, valueText = pctWhole, colored = true } = {}) {
  return h("div", { class: `dr-bars ${thin ? "thin" : ""}` }, items.map((item) =>
    h("div", { class: "dr-bar" },
      h("div", { class: "dr-bar-top" }, h("span", {}, item.label), h("strong", { style: colored ? { color: item.color } : null }, valueText(item.value))),
      h("div", { class: "dr-bar-track" }, h("span", { style: { width: `${Math.max(0, Math.min(100, item.value ?? 0))}%`, background: item.color } })))));
}
const legend = (items) => h("ul", { class: "dr-legend" }, items.map((item) =>
  h("li", {}, h("i", { style: { background: item.color } }), h("span", {}, item.label), h("strong", { style: { color: item.textColor ?? item.color } }, item.value))));

function sectionAllocation(stage, p, lines, fundHoldings) {
  const both = lines.length > 1;
  const w = sectionWriter(stage, { eyebrow: "SECTION 02", title: "Portfolio Allocation", footer: "SECTION 02" });
  for (const [i, o] of lines.entries()) {
    const a = optionAllocation(o.rows, fundHoldings);
    const m = a.marketCap, c = a.composition;
    const capCard = h("div", { class: "dr-card" }, h("h3", { class: "dr-h in-card" }, "MARKET CAP (EQUITY)"),
      m ? bars([
        { label: "Large Cap", value: m.large, color: "var(--navy)" },
        { label: "Mid Cap", value: m.mid, color: "var(--blue)" },
        { label: "Small Cap", value: m.small, color: "var(--green)" },
      ]) : pending());
    const assetItems = c ? [
      { label: "Equity", value: c.equity, color: "var(--navy)" },
      { label: "Debt", value: c.debt, color: "var(--green)" },
      { label: "Gold / Silver", value: c.goldSilver, color: "var(--lime)", textColor: "var(--olive)" },
      ...(c.other > 0 ? [{ label: "Other (REIT / InvIT)", value: c.other, color: "var(--grey)" }] : []),
    ] : null;
    const assetCard = h("div", { class: "dr-card" }, h("h3", { class: "dr-h in-card" }, "ASSET ALLOCATION"),
      assetItems ? h("div", { class: "dr-donut-row" },
        DonutSvg({ items: assetItems, size: 110, thickness: 30, centerTop: `${o.rows.length} funds`, ariaLabel: "Asset allocation" }),
        legend(assetItems.map((item) => ({ ...item, value: pct1(item.value) })))) : pending());
    // The option's heading travels with its first cards, so it is never left alone at the foot of a page.
    w.block(h("div", {}, both ? optionHead(p, o, i, p.equityOptions[o.key].label) : null, h("div", { class: "dr-grid2" }, capCard, assetCard)));

    const sectorCard = h("div", {}, h("h2", { class: "dr-h" }, "TOP SECTORS (EQUITY)"),
      h("div", { class: "dr-card" }, a.sectors?.length
        ? bars(a.sectors.slice(0, 7).map((s) => ({ label: s.sector, value: s.pct, color: "var(--blue)" })), { thin: true, valueText: pct1, colored: false })
        : pending()));
    const amcs = new Map();
    for (const r of o.rows) {
      const name = r.categoryLine || !r.fund ? AT_INVESTMENT : r.fund.amc;
      amcs.set(name, (amcs.get(name) ?? 0) + r.weight);
    }
    const houses = [...amcs.keys()].filter((k) => k !== AT_INVESTMENT).length;
    const amcItems = [...amcs.entries()]
      .sort((x, y) => (x[0] === AT_INVESTMENT) - (y[0] === AT_INVESTMENT) || y[1] - x[1])
      .map(([amc, value], j) => ({ label: amc, value, color: amc === AT_INVESTMENT ? "var(--grey)" : SNAPSHOT_COLORS[j % SNAPSHOT_COLORS.length] }));
    const amcCard = h("div", {}, h("h2", { class: "dr-h" }, "AMC-WISE ALLOCATION"),
      h("div", { class: "dr-card dr-amc" }, h("div", { class: "dr-donut-row" },
        DonutSvg({ items: amcItems, size: 92, thickness: 24, centerTop: String(houses), centerBottom: "AMCS", ariaLabel: "AMC-wise allocation" }),
        legend(amcItems.map((item) => ({ ...item, value: pct1(item.value) }))))));
    w.block(h("div", { class: "dr-grid2 top" }, sectorCard, amcCard));

    const equity = o.rows.filter((r) => r.cls === "equity" && r.fund);
    const intro = h("div", {}, h("h2", { class: "dr-h" }, "MARKET-CAP BREAKDOWN — FUND WISE"),
      h("p", { class: "dr-sub" }, "How each equity fund distributes across Large, Mid & Small cap."));
    const fundCap = (r) => a.funds[r.fund.isin]?.marketCap ?? null;
    if (!equity.some(fundCap)) {
      w.block(h("div", {}, intro, pending("Fund-wise market-capitalisation data is not available for these funds.")));
      continue;
    }
    const composition = (cap) => h("div", { class: "dr-stack" },
      h("span", { style: { width: `${cap.large}%`, background: "var(--navy)" } }),
      h("span", { style: { width: `${cap.mid}%`, background: "var(--blue)" } }),
      h("span", { style: { width: `${cap.small}%`, background: "var(--green)" } }));
    const row = (name, cap, blended = false) => h("tr", { class: blended ? "dr-blended" : "" },
      h("td", { class: "fund" }, name), h("td", { class: "center" }, cap ? pctWhole(cap.large) : DASH), h("td", { class: "center" }, cap ? pctWhole(cap.mid) : DASH),
      h("td", { class: "center" }, cap ? pctWhole(cap.small) : DASH), h("td", {}, cap ? composition(cap) : null));
    const rows = equity.map((r) => row(r.fund.name, fundCap(r)));
    if (m) rows.push(row("Blended Equity", m, true));
    w.fitTable({
      className: "dr-mcap",
      before: intro,
      head: () => h("thead", {}, h("tr", {}, h("th", { class: "fund" }, "EQUITY FUND"), h("th", { class: "center" }, "LARGE"), h("th", { class: "center" }, "MID"), h("th", { class: "center" }, "SMALL"), h("th", {}, "COMPOSITION"))),
      groups: rows,
      after: h("div", { class: "dr-keys" },
        h("span", {}, h("i", { style: { background: "var(--navy)" } }), "Large"),
        h("span", {}, h("i", { style: { background: "var(--blue)" } }), "Mid"),
        h("span", {}, h("i", { style: { background: "var(--green)" } }), "Small")),
      minZoom: MCAP_MIN_ZOOM,
    });
  }
  const months = lines.flatMap((o) => o.rows.map((r) => fundHoldings?.[r.fund?.isin]?.asOn).filter(Boolean)).sort();
  w.block(h("p", { class: "dr-source" }, `Allocation is read through each fund's latest disclosed portfolio${months.length ? ` (as of ${months.at(-1)})` : ""}, weighted by its share of this portfolio. `
    + "Arbitrage, short duration and liquid allocations are counted as debt (an arbitrage fund's stock positions are fully hedged). Market cap follows the SEBI / AMFI classification of companies."));
}

// ---------- 03 · Fund Performance — category-wise, each category's funds against its benchmark ----------
function sectionPerformance(stage, lines, asOf) {
  const both = lines.length > 1;
  const w = sectionWriter(stage, { eyebrow: "SECTION 03", title: "Fund Performance", footer: "SECTION 03" });
  // Categories in the portfolio's order; each fund once, with the options it is in.
  const cats = new Map();
  for (const o of lines) {
    for (const r of o.rows) {
      if (!r.fund) continue;
      const key = r.slug === SECOND_SECTOR_SLUG ? "sectoral-thematic" : r.slug;
      if (!cats.has(key)) cats.set(key, { name: r.cat, funds: new Map() });
      const list = cats.get(key).funds;
      if (list.has(r.fund.code)) list.get(r.fund.code).keys.push(o.key);
      else list.set(r.fund.code, { fund: r.fund, keys: [o.key] });
    }
  }
  // Positive wording only: a fund ahead of its benchmark is shown in green; any other figure stays plain.
  const tone = (f, k, b) => (isNum(f[k]) && isNum(f[b]) && f[k] >= f[b] ? "up" : "");
  const groups = [];
  const rank = (slug) => { const i = CATEGORY_ORDER.indexOf(slug); return i < 0 ? CATEGORY_ORDER.length : i; };
  for (const { name, funds } of [...cats.entries()].sort((x, y) => rank(x[0]) - rank(y[0])).map(([, c]) => c)) {
    // Funds sharing a benchmark are listed together, then that benchmark's line (sector funds each have their own index).
    const byBench = new Map();
    for (const item of funds.values()) {
      const b = item.fund.benchName ?? "";
      if (!byBench.has(b)) byBench.set(b, []);
      byBench.get(b).push(item);
    }
    let first = true;
    for (const [bench, items] of byBench) {
      const rows = first ? [h("tr", { class: "dr-perf-group" }, h("td", { colspan: 4 }, name.toUpperCase()))] : [];
      first = false;
      rows.push(...items.map(({ fund, keys }) => h("tr", { class: "dr-perf-fund" },
        h("td", {}, fund.name, both ? h("span", { class: "mpb-opt-tag" }, keys.map((k) => `Option ${k}`).join(" · ")) : null),
        ...PERIODS.map(([k, b]) => h("td", { class: `num ${tone(fund, k, b)}` }, val2(fund[k]))))));
      rows.push(h("tr", { class: "dr-perf-bench" },
        h("td", {}, h("i"), bench ? bench.toUpperCase() : "BENCHMARK DATA NOT AVAILABLE"),
        ...PERIODS.map(([, b]) => h("td", { class: "num" }, val2(items[0].fund[b])))));
      groups.push(rows);
    }
  }
  // Kept on one page where it can be (scaled down to a readable minimum), as the report's tables.
  w.fitTable({
    className: "dr-perf",
    before: h("div", { class: "dr-h-row" }, h("h2", { class: "dr-h" }, "TRAILING RETURNS VS BENCHMARK"),
      h("div", { class: "dr-keys" }, h("span", {}, h("i", { class: "up" }), "Ahead of benchmark"),
        asOf ? h("span", { class: "dr-asof" }, `Data as on ${formatDate(asOf)}`) : null)),
    head: () => h("thead", {}, h("tr", {}, h("th", {}, "FUND / BENCHMARK"), h("th", { class: "num" }, "1Y"), h("th", { class: "num" }, "3Y"), h("th", { class: "num" }, "5Y"))),
    groups,
    after: h("p", { class: "dr-note" }, "Funds are grouped by category: each category's funds, then its benchmark on the blue line below (1Y, 3Y, 5Y in %; 3Y & 5Y annualised). "
      + "Sector funds are measured against their own sector index. Short duration and liquid funds are chosen at the time of investment and are not included in this table."),
  });
}

// ---------- 04 · Returns & Risk ----------
function sectionReturnsRisk(stage, p, lines, asOf) {
  const both = lines.length > 1;
  const w = sectionWriter(stage, { eyebrow: "SECTION 04", title: "Returns & Risk", footer: "SECTION 04" });
  const bench = p.benchmark.name;
  w.block(h("p", { class: "dr-intro" }, `Portfolio returns across time frames, and three-year risk-adjusted performance — both measured against the ${bench}, the benchmark for this basket.`));

  const excessCell = (v) => h("td", { class: `num excess ${isNum(v) && v >= 0 ? "up" : ""}` }, signed1(v));
  const ex = (o, x) => (isNum(measured(o, x)) && isNum(benchOf(o, x)) ? measured(o, x) - benchOf(o, x) : null);
  const retHead = both ? ["PERIOD", "OPTION A", "EXCESS", "OPTION B", "EXCESS", bench.toUpperCase()] : ["PERIOD", "PORTFOLIO", bench.toUpperCase(), "EXCESS"];
  w.block(h("div", {},
    h("h2", { class: "dr-h" }, "PORTFOLIO RETURN VS BENCHMARK RETURN"),
    h("table", { class: `dr-table dr-ret${both ? " mpb-ret2" : ""}` },
      h("thead", {}, h("tr", {}, retHead.map((t, i) => h("th", { class: i ? "num" : "" }, t)))),
      h("tbody", {}, ["1Y", "3Y", "5Y"].map((x) => h("tr", {}, h("td", {}, x),
        ...(both
          ? [h("td", { class: "num strong" }, pc1(measured(lines[0], x))), excessCell(ex(lines[0], x)),
             h("td", { class: "num strong" }, pc1(measured(lines[1], x))), excessCell(ex(lines[1], x)),
             h("td", { class: "num muted" }, pc1(benchOf(lines[0], x)))]
          : [h("td", { class: "num strong" }, pc1(measured(lines[0], x))), h("td", { class: "num muted" }, pc1(benchOf(lines[0], x))), excessCell(ex(lines[0], x))]))))),
    h("div", { class: "dr-keys outline" }, h("span", {}, h("i", { class: "up" }), "Ahead of benchmark"))));

  const riskB = lines.find((o) => o.risk?.benchmark)?.risk?.benchmark ?? null;
  const riskCols = [...lines.map((o) => (both ? `OPTION ${o.key}` : "PORTFOLIO")), bench.toUpperCase()];
  const riskRow = (label, get, bValue) => h("tr", {}, h("td", {}, label),
    ...lines.map((o) => h("td", { class: "num strong" }, get(o.risk?.portfolio ?? null))), h("td", { class: "num muted" }, bValue));
  w.block(h("div", { class: "dr-grid-risk" },
    h("div", {},
      h("h2", { class: "dr-h" }, "RISK MEASUREMENT (3-YEAR)"),
      h("table", { class: `dr-table dr-risk mpb-risk${both ? " mpb-risk2" : ""}` },
        h("thead", {}, h("tr", {}, h("th", {}, "MEASURE (3-YEAR)"), riskCols.map((t) => h("th", { class: "num" }, t)))),
        h("tbody", {},
          riskRow("Alpha", (r) => (isNum(r?.alpha) ? num2(r.alpha * 100) : DASH), riskB ? "0.00" : DASH),
          riskRow("Beta", (r) => num2(r?.beta ?? null), num2(riskB?.beta ?? null)),
          riskRow("Standard Deviation", (r) => pc1(r?.stdDev ?? null), pc1(riskB?.stdDev ?? null)),
          riskRow("Sharpe Ratio", (r) => num2(r?.sharpe ?? null), num2(riskB?.sharpe ?? null))))),
    h("div", {},
      h("h2", { class: "dr-h" }, "WHAT THESE MEAN"),
      h("div", { class: "dr-meanings" }, WHAT_THESE_MEAN.map((item) =>
        h("div", { class: `dr-meaning is-${item.tone}` }, h("strong", {}, item.title), h("p", {}, item.text)))))));

  w.block(h("div", { class: "dr-obs-head" }, h("h2", {}, "Portfolio Observation"), h("span", { class: "dr-obs-line" }), h("span", { class: "dr-obs-tag" }, "AT A GLANCE")));
  w.block(h("div", { class: "dr-obs-grid" }, observations(p, lines).map((card) =>
    h("div", { class: `dr-obs is-${card.tone}` },
      h("div", { class: "dr-obs-title" }, h("span", { class: "dr-obs-icon" }, card.icon), card.title),
      h("p", {}, card.text)))));
  w.block(h("p", { class: "dr-source" }, `Figures are hypothetical: today's fund selection held at these weights over the past, Direct plans, to ${asOf ? formatDate(asOf) : "the latest NAV date"}. `
    + "Risk measures use 36 monthly returns and a risk-free rate of 6.5%. Short duration and liquid allocations use typical category returns (7.5% and 6.0% a year). A dash means the funds do not have a full record for that period."));

  w.block(disclaimer());
}

/**
 * Three cards, positive wording only (owner, 2026-12-10): returns (with the benchmark only where the portfolio is ahead),
 * risk (with the benchmark only where the portfolio is steadier), and the most recent market fall where the portfolio fell
 * less than NIFTY 50 — otherwise how the portfolio is diversified.
 */
function observations(p, lines) {
  const two = lines.length > 1;
  const cards = [];
  const ret = lines.map((o) => {
    const x = isNum(measured(o, "3Y")) ? "3Y" : "1Y";
    const v = measured(o, x), b = benchOf(o, x);
    if (!isNum(v)) return null;
    const diff = isNum(b) && v > b ? `, ${((v - b) * 100).toFixed(1)} points ahead of the benchmark's ${pc1(b)}` : "";
    return `${two ? `Option ${o.key}: ` : "The portfolio returned "}${pc1(v)}${x === "3Y" ? " a year over 3 years" : " over the last year"}${diff}.`;
  }).filter(Boolean);
  if (ret.length) cards.push({ title: "RETURNS", icon: "▲", tone: "green", text: ret.join(" ") });

  const risk = lines.map((o) => {
    const r = o.risk?.portfolio, b = o.risk?.benchmark;
    if (!r || !isNum(r.stdDev)) return null;
    const steadier = isNum(b?.stdDev) && r.stdDev < b.stdDev;
    const sharpe = isNum(r.sharpe) && r.sharpe > 0 ? `, a Sharpe ratio of ${num2(r.sharpe)}` : "";
    return `${two ? `Option ${o.key}: volatility of ` : "The portfolio's volatility is "}${pc1(r.stdDev)} a year${steadier ? `, steadier than the benchmark's ${pc1(b.stdDev)}` : ""}${sharpe}.`;
  }).filter(Boolean);
  if (risk.length) cards.push({ title: "RISK", icon: "●", tone: "blue", text: risk.join(" ") });

  const phases = lines[0].phases ?? [];
  const better = (o, i) => isNum(o.phases?.[i]?.portfolio) && isNum(phases[i]?.nifty50) && o.phases[i].portfolio > phases[i].nifty50;
  const recent = [...phases.keys()].reverse().find((i) => lines.some((o) => better(o, i)));
  if (recent !== undefined) {
    const ph = phases[recent];
    const falls = lines.filter((o) => better(o, recent)).map((o) => `${two ? `Option ${o.key}` : "the portfolio"} fell ${pc1(Math.abs(o.phases[recent].portfolio))}`);
    cards.push({ title: "IN A MARKET FALL", icon: "◆", tone: "navy",
      text: `In the ${ph.name} (${ph.short}), ${falls.join(" and ")} at the deepest point, less than NIFTY 50's ${pc1(Math.abs(ph.nifty50))}.` });
  }
  const houses = new Set(lines.flatMap((o) => o.rows.map((r) => r.fund?.amc).filter(Boolean))).size;
  const diversification = { title: "DIVERSIFICATION", icon: "✦", tone: "navy", text: `Spread across ${houses} fund house${houses !== 1 ? "s" : ""}${p.custom ? "" : ", with no fund house used twice in an option"}, and across ${[p.allocation.equity && "equity", p.allocation.hybrid && "hybrid", p.allocation.defensive && "debt", p.allocation.gold && "gold"].filter(Boolean).join(", ")}.` };
  const horizon = { title: "BUILT FOR", icon: "✓", tone: "green", text: `A ${p.riskLabel.toLowerCase()} risk profile and a ${p.horizon} horizon. ${p.description}` };
  for (const extra of [diversification, horizon]) if (cards.length < 3) cards.push(extra);
  return cards;
}

function disclaimer() {
  return h("div", { class: "dr-disclaimer" },
    h("div", { class: "dr-disclaimer-head" }, "DISCLAIMER"),
    h("p", {}, "Investments in securities and mutual funds are subject to market risks. Please read all relevant scheme documents carefully before investing. Past performance does not guarantee future returns."),
    h("p", {}, "Investment recommendations are based on individual financial goals, risk profile and investment horizon. Investors should assess all associated risks and costs."));
}
