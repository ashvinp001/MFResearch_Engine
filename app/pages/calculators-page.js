/**
 * Calculators (owner, 2026-12-15): 21 wealth and loan calculators from the owner's calculator workbook.
 *
 *   #/calculators          the hub — every calculator as a card, grouped, with the moving market band and ticker
 *   #/calculators/<slug>   one calculator — inputs on the left (typed box + slider + plain hint), the answer on the
 *                          right, recalculated on every change: headline, a sentence in plain words, key figures, its
 *                          own infographics, the year-by-year table and the step-by-step working.
 *
 * Everything is calculated in the browser (calculation-engine/calculators); nothing is sent or stored.
 */

import { h } from "../../design-system/components/dom.js";
import { Icon } from "../../design-system/components/icons.js";
import { ROUTES } from "../shared/site-config.js";
import { liveBand } from "../shared/live-band.js";
import { CALCULATORS, GROUPS, calculatorBySlug } from "./calculators/catalog.js";
import { setIntro } from "./calculators/charts.js";
import { field } from "./calculators/inputs.js";

export function renderCalculatorsPage(view, sub) {
  const calc = sub ? calculatorBySlug(decodeURIComponent(sub)) : null;
  if (sub && !calc) { history.replaceState(null, "", ROUTES.CALCULATORS); }
  view.replaceChildren(calc ? detailPage(calc) : hubPage());
}

const hrefOf = (calc) => `${ROUTES.CALCULATORS}/${calc.slug}`;
const groupOf = (calc) => GROUPS.find((g) => g.id === calc.group);

// ─── hub ────────────────────────────────────────────────────────────────────────────────────

// "Most used": each tile shows what its example assumes, a small chart drawn from that example's own figures, and the answer.
const POPULAR = [
  { slug: "sip", note: (v) => `₹${(v.monthly / 1000).toFixed(0)}K a month · ${v.years} yrs`, unit: "could grow to", points: (r) => r.yearly.map((y) => y.value) },
  { slug: "home-loan", note: (v) => `₹${(v.amount / 1e5).toFixed(0)} L loan · ${(v.rate * 100).toFixed(1)}% · ${v.years} yrs`, unit: "EMI a month", points: (r, v) => [v.amount, ...r.baseYears.map((y) => y.closing)] },
  { slug: "retirement", note: (v) => `₹${(v.expense / 1000).toFixed(0)}K a month · retire at ${v.retireAge}`, unit: "needed at retirement", points: (r) => r.path.map((p) => p.value) },
  { slug: "fd", note: (v) => `₹${(v.amount / 1e5).toFixed(0)} L · ${(v.rate * 100).toFixed(0)}% · ${v.years} yrs`, unit: "at maturity", points: (r) => [r.yearly[0].opening, ...r.yearly.map((y) => y.closing)] },
];

/** A small area chart of a series, drawn in when shown (and again on hover). */
function spark(values) {
  const max = Math.max(...values), min = Math.min(0, ...values), n = values.length - 1 || 1;
  const pts = values.map((v, k) => `${((k / n) * 120).toFixed(1)},${(42 - ((v - min) / (max - min || 1)) * 38).toFixed(1)}`);
  return h("svg", { class: "cx-spark", viewBox: "0 0 120 44", preserveAspectRatio: "none", "aria-hidden": "true" },
    h("path", { class: "cx-spark-area", d: `M0,44L${pts.join("L")}L120,44Z` }),
    h("path", { class: "cx-spark-line", d: `M${pts.join("L")}` }));
}

/** Counts a figure like "₹2.17 Cr" or "₹43,391" up from zero, keeping its format. */
function countUp(el, text) {
  const m = /([\d,]+(?:\.\d+)?)/.exec(text);
  if (!m || matchMedia("(prefers-reduced-motion: reduce)").matches) { el.textContent = text; return; }
  const target = Number(m[1].replace(/,/g, "")), decimals = (m[1].split(".")[1] ?? "").length, grouped = m[1].includes(",");
  const t0 = performance.now();
  const tick = (t) => {
    if (!el.isConnected && t - t0 > 100) return;
    const p = Math.min(1, (t - t0) / 1200), v = target * (1 - (1 - p) ** 3);
    const shown = grouped ? Math.round(v).toLocaleString("en-IN") : v.toFixed(decimals);
    el.textContent = text.replace(m[1], p < 1 ? shown : m[1]);
    if (p < 1) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

/** Each calculator's answer with its starting values (the card's worked example), worked out once per visit. */
const examples = new Map();
function exampleOf(c) {
  if (!examples.has(c.slug)) {
    let text = null;
    try { const out = c.view(c.compute(structuredClone(c.defaults)), c.defaults); text = { label: out.hero.label, value: out.hero.value }; } catch { /* no example */ }
    examples.set(c.slug, text);
  }
  return examples.get(c.slug);
}

function hubPage() {
  setIntro(false);
  const live = liveBand();   // the moving market chart and the index ticker, as on the other pages
  let active = "all";
  const chips = [{ id: "all", name: "All", icon: "list" }, ...GROUPS].map((g) => {
    const n = g.id === "all" ? CALCULATORS.length : CALCULATORS.filter((c) => c.group === g.id).length;
    const b = h("button", { type: "button", class: `cx-chip${g.id === "all" ? " is-on" : ""}`, "aria-pressed": String(g.id === "all"), style: g.accent ? { "--accent": `var(--${g.accent})` } : null },
      h("i", { class: "cx-chip-dot" }), g.name, h("span", { class: "cx-chip-count" }, String(n)));
    b.addEventListener("click", () => { active = g.id; chips.forEach((x) => { x.classList.toggle("is-on", x === b); x.setAttribute("aria-pressed", String(x === b)); }); filter(); });
    return b;
  });
  const sections = GROUPS.map((g) => {
    const list = CALCULATORS.filter((c) => c.group === g.id);
    const cards = list.map((c, k) => card(c, k));
    const sec = h("section", { class: "cx-group", style: { "--accent": `var(--${g.accent})` } },
      h("div", { class: "cx-group-head" },
        h("div", {}, h("h2", {}, g.name), h("p", {}, g.text)),
        h("span", { class: "cx-group-count" }, `${list.length} calculators`)),
      h("div", { class: "cx-cards" }, cards));
    return { g, sec, cards };
  });
  const filter = () => {
    for (const { g, sec, cards } of sections) {
      let any = false;
      for (const c of cards) {
        const ok = active === "all" || active === g.id;
        c.hidden = !ok; any ||= ok;
      }
      sec.hidden = !any;
    }
  };
  const popular = POPULAR.map((pop, k) => {
    const c = calculatorBySlug(pop.slug);
    if (!c) return null;
    const g = groupOf(c), ex = exampleOf(c);
    let chart = null;
    try { const v = structuredClone(c.defaults); chart = spark(pop.points(c.compute(v), v)); } catch { /* no chart */ }
    const value = h("b", { class: "cx-pop-value" }, ex?.value ?? "");
    if (ex) countUp(value, ex.value);
    const tile = h("a", { class: "cx-pop", href: hrefOf(c), style: { "--accent": `var(--${g.accent})`, "--i": k } },
      h("div", { class: "cx-pop-head" },
        h("span", { class: "cx-pop-art" }, miniArt(c.art)),
        h("span", { class: "cx-pop-name" }, h("b", {}, c.short), h("small", {}, pop.note(c.defaults)))),
      h("div", { class: "cx-pop-figure" }, h("span", { class: "cx-pop-unit" }, pop.unit), value),
      chart,
      h("span", { class: "cx-pop-go" }, "Calculate", Icon("arrowRight", { size: 14 })));
    // Hovering draws the chart again.
    tile.addEventListener("pointerenter", () => { if (!chart) return; chart.classList.remove("is-drawn"); void chart.getBoundingClientRect(); chart.classList.add("is-drawn"); });
    requestAnimationFrame(() => chart?.classList.add("is-drawn"));
    return tile;
  }).filter(Boolean);

  return h("main", { class: "cx" },
    h("section", { class: "site-band cx-band is-hub" },
      live.layer,
      h("div", { class: "site-band-inner cx-hub-hero" },
        h("div", { class: "cx-hub-copy site-reveal" },
          h("div", { class: "ds-eyebrow" }, "Prosperr Wealth · Calculators"),
          h("h1", {}, "Money maths, made simple"),
          h("p", { class: "cx-band-text" }, "Investing, saving, planning and borrowing — fill in a few boxes and see the answer, the charts and the working, year by year.")),
        h("div", { class: "cx-pops site-reveal", style: { "--i": 2 } },
          h("div", { class: "cx-pops-head" }, h("span", { class: "cx-pops-title" }, h("i", { class: "cx-pops-dot" }), "Most used"), h("small", {}, "Worked examples — open one to use your own numbers")),
          h("div", { class: "cx-pops-grid" }, popular)))),
    live.ticker,
    h("div", { class: "cx-filterbar" }, h("div", { class: "home-container" }, h("div", { class: "cx-chips", role: "group", "aria-label": "Filter by area" }, chips))),
    h("div", { class: "home-container cx-hub" }, sections.map((s) => s.sec)));
}

function card(c, k) {
  const g = groupOf(c), ex = exampleOf(c);
  return h("a", { class: "cx-card site-reveal", href: hrefOf(c), style: { "--accent": `var(--${g.accent})`, "--i": k },
    "data-find": `${c.name} ${c.short} ${c.question} ${c.intro} ${g.name}`.toLowerCase() },
    h("div", { class: "cx-card-top" }, h("div", { class: "cx-card-art" }, miniArt(c.art))),
    h("div", { class: "cx-card-body" }, h("h3", {}, c.name), h("p", {}, c.question)),
    ex ? h("div", { class: "cx-card-example" }, h("span", {}, ex.label), h("b", {}, ex.value)) : null,
    h("span", { class: "cx-card-go" }, "Open calculator", Icon("arrowRight", { size: 15 })));
}

/** A small drawing of the kind of chart each calculator shows. Colour comes from the card's accent. */
function miniArt(kind) {
  const S = (children) => h("svg", { viewBox: "0 0 96 60", class: "cx-art", "aria-hidden": "true" }, children);
  const bar = (x, y, w, hh, o = 1) => h("rect", { x, y, width: w, height: hh, rx: 2, class: "cx-art-fill", style: { opacity: o } });
  const line = (d, cls = "cx-art-line") => h("path", { d, class: cls });
  const base = h("line", { x1: 6, x2: 90, y1: 54, y2: 54, class: "cx-art-base" });
  switch (kind) {
    case "steps": return S([base, ...[0, 1, 2, 3, 4, 5, 6].map((k) => bar(10 + k * 11, 50 - (k * k * 0.9 + k * 2 + 4), 8, k * k * 0.9 + k * 2 + 4, 0.35 + k * 0.1)), line("M12 46 C40 42 60 30 86 8")]);
    case "curve": return S([base, h("path", { d: "M8 50 C40 48 62 36 88 8 L88 54 L8 54Z", class: "cx-art-area" }), line("M8 50 C40 48 62 36 88 8"), line("M8 50 C40 49 62 44 88 32", "cx-art-line is-dash")]);
    case "fall": return S([base, ...[0, 1, 2, 3, 4, 5, 6].map((k) => bar(10 + k * 11, 42, 7, 12, 0.5)), line("M10 14 C34 18 58 26 88 40")]);
    case "line": return S([base, line("M8 48 L30 40 L48 34 L66 26"), line("M66 26 L88 14", "cx-art-line is-dash"), h("circle", { cx: 8, cy: 48, r: 3.5, class: "cx-art-dot" }), h("circle", { cx: 66, cy: 26, r: 3.5, class: "cx-art-dot" })]);
    case "flows": return S([h("line", { x1: 6, x2: 90, y1: 32, y2: 32, class: "cx-art-base" }), bar(12, 32, 8, 14, 0.45), bar(26, 32, 8, 9, 0.45), bar(40, 32, 8, 9, 0.45), bar(54, 32, 8, 6, 0.45), bar(70, 8, 10, 24, 1)]);
    case "ladder": return S([base, bar(12, 44, 18, 10, 0.4), bar(38, 34, 18, 20, 0.6), bar(64, 14, 18, 40, 0.9), h("text", { x: 21, y: 40, class: "cx-art-text", "text-anchor": "middle" }, "1×"), h("text", { x: 47, y: 30, class: "cx-art-text", "text-anchor": "middle" }, "2×"), h("text", { x: 73, y: 10, class: "cx-art-text", "text-anchor": "middle" }, "4×")]);
    case "waterfall": return S([base, bar(8, 22, 12, 32, 0.45), bar(24, 10, 12, 12, 1), bar(40, 10, 12, 5, 0.7), bar(56, 15, 12, 39, 0.8), bar(72, 15, 12, 8, 0.35)]);
    case "bars": return S([base, ...[0, 1, 2, 3, 4, 5].map((k) => [bar(10 + k * 13, 54 - (8 + k * 5), 9, 8 + k * 5, 0.45), bar(10 + k * 13, 54 - (8 + k * 5) - k * k * 0.8, 9, k * k * 0.8, 1)]).flat()]);
    case "area": return S([base, h("path", { d: "M8 50 C30 46 56 34 88 10 L88 54 L8 54Z", class: "cx-art-area" }), h("path", { d: "M8 52 C30 50 56 44 88 30 L88 54 L8 54Z", class: "cx-art-fill", style: { opacity: 0.45 } })]);
    case "split": return S([h("rect", { x: 8, y: 22, width: 80, height: 16, rx: 8, class: "cx-art-fill", style: { opacity: 0.35 } }), h("rect", { x: 8, y: 22, width: 48, height: 16, rx: 8, class: "cx-art-fill" }), h("text", { x: 32, y: 52, class: "cx-art-text", "text-anchor": "middle" }, "60%"), h("text", { x: 72, y: 52, class: "cx-art-text", "text-anchor": "middle" }, "40%")]);
    case "timeline": return S([base, ...[0, 1, 2, 3, 4, 5, 6, 7, 8].map((k) => bar(8 + k * 9.3, 54 - (6 + k * k * 0.55), 6.5, 6 + k * k * 0.55, k < 6 ? 1 : 0.45))]);
    case "target": return S([h("circle", { cx: 48, cy: 30, r: 22, class: "cx-art-ring" }), h("circle", { cx: 48, cy: 30, r: 14, class: "cx-art-ring" }), h("circle", { cx: 48, cy: 30, r: 6, class: "cx-art-dot" }), line("M80 6 L52 28")]);
    case "journey": return S([base, h("path", { d: "M8 52 C30 50 44 30 58 14 C70 24 80 40 88 52 Z", class: "cx-art-area" }), line("M8 52 C30 50 44 30 58 14 C70 24 80 40 88 52"), h("line", { x1: 58, x2: 58, y1: 8, y2: 54, class: "cx-art-base is-dash" })]);
    case "flag": return S([base, line("M8 50 C30 46 52 34 80 14"), line("M8 30 C30 28 52 24 88 18", "cx-art-line is-dash"), h("path", { d: "M74 6 L74 22 M74 6 L86 10 L74 14", class: "cx-art-line" })]);
    case "house": return S([h("path", { d: "M14 30 L36 12 L58 30 L58 52 L14 52 Z", class: "cx-art-area" }), h("path", { d: "M14 30 L36 12 L58 30", class: "cx-art-line" }), ...[0, 1, 2, 3].map((k) => bar(64 + k * 7, 52 - (30 - k * 7), 5, 30 - k * 7, 0.8 - k * 0.12))]);
    case "car": return S([h("path", { d: "M10 40 L16 28 Q20 22 28 22 L58 22 Q66 22 72 30 L84 34 Q88 36 88 42 L88 46 L10 46 Z", class: "cx-art-area" }), h("circle", { cx: 26, cy: 46, r: 6, class: "cx-art-dot" }), h("circle", { cx: 72, cy: 46, r: 6, class: "cx-art-dot" })]);
    case "wallet": return S([h("rect", { x: 12, y: 16, width: 64, height: 38, rx: 6, class: "cx-art-area" }), h("rect", { x: 56, y: 28, width: 26, height: 14, rx: 4, class: "cx-art-fill" }), line("M12 24 L66 10")]);
    case "scissors": return S([base, line("M8 10 L88 52", "cx-art-line is-dash"), line("M8 10 C30 26 46 40 62 54")]);
    case "gauge": return S([h("path", { d: "M14 50 A34 34 0 0 1 82 50", class: "cx-art-ring" }), h("path", { d: "M14 50 A34 34 0 0 1 64 22", class: "cx-art-line is-thick" }), h("line", { x1: 48, y1: 50, x2: 64, y2: 24, class: "cx-art-line" }), h("circle", { cx: 48, cy: 50, r: 4, class: "cx-art-dot" })]);
    case "swap": return S([bar(12, 14, 50, 10, 0.4), bar(12, 34, 34, 10, 1), line("M70 14 L84 22 L70 30"), line("M84 22 L60 22")]);
    default: return S([base]);
  }
}

// ─── one calculator ─────────────────────────────────────────────────────────────────────────

function detailPage(calc) {
  const g = groupOf(calc);
  const values = structuredClone(calc.defaults);
  const results = h("div", { class: "cx-results", "aria-live": "polite" });
  const ui = { tableOpen: false, stepsOpen: false };
  let frame = 0;

  const update = () => {
    frame = 0;
    let out;
    try { out = calc.view(calc.compute(values), values); } catch (error) {
      console.error(error);
      results.replaceChildren(h("p", { class: "cx-note is-neg" }, "Please check the numbers on the left — this combination cannot be calculated."));
      return;
    }
    results.replaceChildren(...resultNodes(calc, out, ui));
    for (const f of fields) f.refresh?.(values);   // calendar-year notes that depend on another input (an age)
    setIntro(false);
  };
  const onChange = (key, value) => { values[key] = value; if (!frame) frame = requestAnimationFrame(update); };

  const inputsBox = h("div", { class: "cx-fields" });
  let fields = [];
  const drawInputs = () => inputsBox.replaceChildren(...(fields = calc.inputs.map((spec) => (spec.kind === "custom"
    ? h("div", { class: "cx-field is-custom" }, h("div", { class: "cx-field-top" }, h("span", { class: "cx-label" }, spec.label)), spec.hint ? h("span", { class: "cx-hint" }, spec.hint) : null, spec.render(values[spec.key], (v) => onChange(spec.key, v)))
    : field(spec, values[spec.key], onChange, values)))));
  drawInputs();
  const reset = h("button", { type: "button", class: "cx-reset" }, Icon("refresh", { size: 14 }), "Reset");
  reset.addEventListener("click", () => {
    for (const k of Object.keys(values)) delete values[k];   // also forgets "own figure" choices (back to Auto)
    Object.assign(values, structuredClone(calc.defaults)); drawInputs(); update();
  });

  setIntro(true);
  update();

  const related = calc.related.map(calculatorBySlug).filter(Boolean);
  return h("main", { class: "cx is-detail", style: { "--accent": `var(--${g.accent})` } },
    h("section", { class: "site-band cx-band is-detail" },
      liveBand().layer,
      h("div", { class: "site-band-inner cx-band-inner" },
        h("div", { class: "site-reveal" },
          h("nav", { class: "cx-crumbs", "aria-label": "Breadcrumb" }, h("a", { href: ROUTES.CALCULATORS }, "Calculators"), h("span", { "aria-hidden": "true" }, "/"), h("span", {}, g.name)),
          h("h1", {}, calc.name),
          h("p", { class: "cx-band-q" }, calc.question),
          h("p", { class: "cx-band-text" }, calc.intro)),
        h("div", { class: "cx-band-art site-reveal", style: { "--i": 2 } }, miniArt(calc.art)))),
    h("div", { class: "home-container cx-body" },
      h("a", { class: "cx-back", href: ROUTES.CALCULATORS }, Icon("arrowRight", { size: 14, className: "is-flip" }), "All calculators"),
      h("div", { class: "cx-layout" },
        h("aside", { class: "cx-inputs" },
          h("div", { class: "cx-inputs-head" }, h("span", { class: "cx-inputs-badge", "aria-hidden": "true" }, Icon("sparkle", { size: 18 })), h("div", {}, h("h2", {}, "Your details"), h("p", {}, "Tap a quick pick, drag or type — the answer updates instantly.")), reset),
          inputsBox),
        results),
      related.length ? h("section", { class: "cx-related" }, h("h2", {}, "Try next"), h("div", { class: "cx-cards is-related" }, related.map((c, k) => card(c, k)))) : null,
      h("p", { class: "cx-disclaimer" }, "Illustrations only. Returns are assumed, not guaranteed; mutual fund investments are subject to market risks. Tax figures are indicative — please confirm with a tax adviser.")));
}

function resultNodes(calc, out, ui) {
  // One result card (owner, 2026-12-15): the answer, the three figures that matter, the sentence in plain words and the
  // main chart together; secondary pictures follow as smaller cards.
  const hasChart = (p) => [].concat(p.body).some((n) => n?.classList?.contains("cx-chart") || n?.querySelector?.(".cx-chart"));
  const main = out.panels.find((p) => p.wide && hasChart(p)) ?? null;
  const rest = out.panels.filter((p) => p !== main);
  const figs = out.kpis.filter((k) => !k.minor).slice(0, 3);
  const card = h("section", { class: `cx-result${out.hero.tone ? ` is-${out.hero.tone}` : ""}` },
    h("div", { class: "cx-result-head" },
      h("div", { class: "cx-result-main" },
        h("span", { class: "cx-hero-label" }, out.hero.label),
        h("b", { class: "cx-hero-value" }, out.hero.value),
        out.hero.sub ? h("span", { class: "cx-hero-sub" }, out.hero.sub) : null),
      figs.length ? h("div", { class: "cx-figs" }, figs.map((k) => h("div", { class: `cx-fig${k.tone ? ` is-${k.tone}` : ""}` },
        h("span", {}, k.label), h("b", {}, k.value), k.sub ? h("small", {}, k.sub) : null))) : null),
    h("p", { class: "cx-story" }, Icon("bulb", { size: 17 }), h("span", {}, out.story)),
    main ? h("div", { class: "cx-result-chart" },
      h("div", { class: "cx-panel-head" }, h("h3", {}, main.title), main.sub ? h("p", {}, main.sub) : null),
      h("div", { class: "cx-panel-body" }, main.body)) : null);
  out = { ...out, panels: rest };
  // A half-width panel left alone on its row takes the full width, so no row has an empty half.
  let col = 0;
  const wide = out.panels.map((p, k) => {
    if (p.wide) { col = 0; return true; }
    const alone = col === 0 && (k === out.panels.length - 1 || out.panels[k + 1].wide);
    col = alone ? 0 : (col + 1) % 2;
    return alone;
  });
  const panels = h("div", { class: "cx-panels" }, out.panels.map((p, k) => h("section", { class: `cx-panel${wide[k] ? " is-wide" : ""}` },
    h("div", { class: "cx-panel-head" }, h("h3", {}, p.title), p.sub ? h("p", {}, p.sub) : null),
    h("div", { class: "cx-panel-body" }, p.body))));
  // The table is built only while it is open, so typing and dragging stay smooth (a home loan has 240 rows).
  const tableBox = out.table ? h("details", { class: "cx-more", open: ui.tableOpen },
    h("summary", {}, Icon("list", { size: 16 }), out.tableTitle ?? "See it year by year", h("small", {}, `${out.table.rows.length} rows`)),
    ui.tableOpen ? out.table.node() : null) : null;
  tableBox?.addEventListener("toggle", () => {
    ui.tableOpen = tableBox.open;
    if (tableBox.open && tableBox.children.length === 1) tableBox.append(out.table.node());
  });
  const steps = h("details", { class: "cx-more is-steps", open: ui.stepsOpen },
    h("summary", {}, Icon("info", { size: 16 }), "How it's calculated, step by step"),
    h("ol", { class: "cx-steps" }, calc.steps.map((s) => h("li", {}, s))),
    h("p", { class: "cx-formula" }, h("span", {}, "Formula"), h("code", {}, calc.formula)));
  steps.addEventListener("toggle", () => { ui.stepsOpen = steps.open; });
  return [card, out.panels.length ? panels : null, tableBox, steps].filter(Boolean);
}
