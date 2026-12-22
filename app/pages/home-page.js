/**
 * Home — the Prosperr landing page for advisors ("Command Centre", sample A chosen by the owner, 2026-12-15).
 *
 * renderHomePage(view):
 *   hero      a compact band: headline with a rotating phrase, the live market band behind it, and three aligned cards —
 *             a sample Scorecard ranking, the real basket mixes (switchable) and a working SIP calculator
 *   tools     one card per tool, each with its own moving picture (the Fund Scorecard only for the admin login)
 *   flow      "statement to report" in four steps that play on their own; click a step to stop on it
 * (The figures strip and the Arth call were removed at the owner's request, 2026-12-15: Arth stays in its corner.)
 * Every figure that is not real is labelled Sample. Motion stops for visitors who ask for reduced motion.
 */

import { h } from "../../design-system/components/dom.js";
import { Icon } from "../../design-system/components/icons.js";
import { ROUTES } from "../shared/site-config.js";
import { access, hiddenRoutes } from "../shared/access.js";
import { liveBand } from "../shared/live-band.js";
import { MODEL_PORTFOLIOS } from "../../calculation-engine/model-portfolio/config.js";
import { sip } from "../../calculation-engine/calculators/calculators.js";
import { EQUITY_CATEGORIES } from "./fund-research/research-config.js";
import { CALCULATORS } from "./calculators/catalog.js";

const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
const compact = (v) => (v >= 1e7 ? `₹${(v / 1e7).toFixed(2)} Cr` : v >= 1e5 ? `₹${(v / 1e5).toFixed(2)} L` : `₹${Math.round(v).toLocaleString("en-IN")}`);
const SVG = (attrs, ...kids) => h("svg", attrs, ...kids);

export function renderHomePage(view) {
  const live = liveBand();
  const tools = toolCards();
  view.replaceChildren(h("main", { class: "home hx" },
    hero(live),
    live.ticker,
    h("div", { class: "home-container" },
      section("Your tools", "One workspace, every step of the advice", tools.element),
      flow())));
  // The team login does not see the Fund Scorecard: its card is taken out (the server refuses its data too).
  access().then((who) => {
    if (!hiddenRoutes(who.role).includes(ROUTES.FUND_SCORECARD)) return;
    tools.hideScorecard();
    const sample = view.querySelector(".hx-card.is-score");   // the hero's sample ranking points the team to Fund Research
    if (sample) sample.href = ROUTES.FUND_RESEARCH;
  });
}

const section = (eyebrow, title, body) => h("section", { class: "hx-section" },
  h("div", { class: "hx-section-head" }, h("span", { class: "hx-eyebrow" }, eyebrow), h("h2", {}, title)), body);

// ─── hero ───────────────────────────────────────────────────────────────────────────────────

const PHRASES = ["backed by research", "built on real data", "made clear in one report", "planned year by year"];

function hero(live) {
  const word = h("span", { class: "hx-rotate" }, PHRASES[0]);
  let k = 0;
  if (!calm()) {
    const timer = setInterval(() => {
      if (!word.isConnected) { clearInterval(timer); return; }
      word.classList.add("is-out");
      setTimeout(() => { k = (k + 1) % PHRASES.length; word.textContent = PHRASES[k]; word.classList.remove("is-out"); }, 320);
    }, 3200);
  }
  const stage = h("div", { class: "hx-deck", "aria-label": "What the tools show" }, scoreCard(), basketCard(), sipCard());
  return h("section", { class: "site-band hx-hero" },
    live.layer,
    h("div", { class: "site-band-inner hx-hero-inner" },
      h("div", { class: "hx-copy" },
        h("span", { class: "home-pill site-reveal" }, Icon("sparkle", { size: 14 }), "The research desk for mutual fund advisors"),
        h("h1", { class: "hx-title site-reveal", style: { "--i": 1 } }, "Every client conversation, ", word),
        h("p", { class: "hx-lead site-reveal", style: { "--i": 2 } },
          "Review a portfolio from its CAS, find the strongest funds, build a model basket and answer any money question — in one workspace, with client-ready PDFs."),
        h("div", { class: "hx-cta site-reveal", style: { "--i": 3 } },
          h("a", { class: "hx-btn is-primary", href: ROUTES.PORTFOLIO_ANALYZER }, "Analyse a CAS", Icon("arrowRight", { size: 18 })),
          h("a", { class: "hx-btn is-ghost", href: ROUTES.FUND_RESEARCH }, Icon("search", { size: 16 }), "Explore Fund Research")),
        h("div", { class: "hx-trust site-reveal", style: { "--i": 4 } },
          ["CAMS · KFintech · NSDL · CDSL", "Verified to the paisa", "Never uploaded"].map((t) => h("span", {}, Icon("check", { size: 14, strokeWidth: 2.5 }), t)))),
      stage));
}

function scoreCard() {
  const rows = [["Fund A", 86, "good"], ["Fund B", 82, "good"], ["Fund C", 74, "ok"]];
  return h("a", { class: "hx-card is-score", href: ROUTES.FUND_SCORECARD, "data-tool": "scorecard" },
    h("div", { class: "hx-card-head" }, h("span", {}, "Fund Scorecard · Large Cap"), h("span", { class: "hx-sample" }, "Sample")),
    h("ol", { class: "hx-rank" }, rows.map(([name, score, tone], i) => h("li", { style: { "--w": `${score}%`, "--i": i } },
      h("b", {}, `#${i + 1}`), h("span", { class: "hx-rank-bar" }, h("i"), h("em", {}, name)), h("strong", { class: `is-${tone}` }, String(score))))));
}

function basketCard() {
  const baskets = MODEL_PORTFOLIOS;
  const parts = [["equity", "Equity", "var(--navy)"], ["hybrid", "Hybrid", "var(--green)"], ["defensive", "Debt", "var(--steel)"], ["gold", "Gold", "var(--amber)"]];
  const r = 15.9155, C = 100;   // circumference 100, so a share is its own dash length
  const arcs = parts.map(([, , color]) => h("circle", { cx: 21, cy: 21, r, fill: "none", "stroke-width": 7, style: { stroke: color }, class: "hx-arc" }));
  const legend = h("div", { class: "hx-donut-keys" });
  const centre = h("text", { x: 21, y: 23.2, "text-anchor": "middle", class: "hx-donut-centre" }, "");
  const name = h("span", {}, "");   // the basket shown
  const draw = (b) => {
    let offset = 0;
    parts.forEach(([key], i) => {
      const v = b.allocation[key] ?? 0;
      arcs[i].setAttribute("stroke-dasharray", `${Math.max(v - (v ? 0.8 : 0), 0)} ${C}`);
      arcs[i].setAttribute("stroke-dashoffset", String(25 - offset));
      offset += v;
    });
    centre.textContent = `${b.allocation.equity}%`;
    name.textContent = b.name;
    legend.replaceChildren(...parts.filter(([key]) => b.allocation[key]).map(([key, label, color]) =>
      h("span", {}, h("i", { style: { background: color } }), label, h("b", {}, `${b.allocation[key]}%`))));
    tabs.forEach((t) => t.classList.toggle("is-on", t.dataset.id === b.id));
  };
  const tabs = baskets.map((b) => h("button", { type: "button", class: "hx-tab", "data-id": b.id, title: b.name,
    onclick: (e) => { e.preventDefault(); e.stopPropagation(); stop(); draw(b); } }, b.name.split(/[ –+]/)[0]));
  // The baskets take turns until one is picked.
  let i = baskets.findIndex((b) => b.id === "growth");
  const timer = calm() ? null : setInterval(() => { if (!centre.isConnected) { stop(); return; } i = (i + 1) % baskets.length; draw(baskets[i]); }, 2600);
  function stop() { if (timer) clearInterval(timer); }
  const card = h("a", { class: "hx-card is-basket", href: ROUTES.MODEL_PORTFOLIO },
    h("div", { class: "hx-card-head" }, h("span", {}, "Portfolio Builder"), h("span", { class: "hx-live" }, "Real mix")),
    h("span", { class: "hx-basket-name" }, name),
    h("div", { class: "hx-donut" },
      SVG({ viewBox: "0 0 42 42", width: 104, height: 104, role: "img", "aria-label": "Basket asset mix" },
        h("circle", { cx: 21, cy: 21, r, fill: "none", "stroke-width": 7, class: "hx-arc-track" }), ...arcs, centre,
        h("text", { x: 21, y: 28, "text-anchor": "middle", class: "hx-donut-sub" }, "equity")),
      legend),
    h("div", { class: "hx-tabs", role: "group", "aria-label": "Pick a basket" }, tabs));
  draw(baskets[i]);
  return card;
}

function sipCard() {
  const years = { v: 15 };
  const amount = h("input", { type: "range", min: 1000, max: 100000, step: 1000, value: 25000, class: "hx-range", "aria-label": "Monthly SIP amount" });
  const value = h("b", { class: "hx-sip-value" });
  const meta = h("span", { class: "hx-sip-meta" });
  const area = h("path", { class: "hx-sip-area" }), lineP = h("path", { class: "hx-sip-line" }), base = h("path", { class: "hx-sip-base" });
  const yearBtns = [10, 15, 20].map((y) => h("button", { type: "button", class: `hx-tab${y === years.v ? " is-on" : ""}`,
    onclick: (e) => { e.preventDefault(); e.stopPropagation(); years.v = y; yearBtns.forEach((b) => b.classList.toggle("is-on", b.textContent === `${y} yrs`)); calc(); } }, `${y} yrs`));
  function calc() {
    const m = Number(amount.value);
    const r = sip({ monthly: m, rate: 0.12, years: years.v, stepUp: 0.1, inflation: 0.06 });
    value.textContent = compact(r.value);
    meta.textContent = `₹${m.toLocaleString("en-IN")} a month · ${years.v} yrs · 12% · +10% a year · you put in ${compact(r.invested)}`;
    // Scaled to the same amount over 20 years, so 10 / 15 / 20 years show how much longer saving adds.
    const max = sip({ monthly: m, rate: 0.12, years: 20, stepUp: 0.1 }).value;
    const pts = [[0, 0], ...r.yearly.map((y, k) => [(k + 1) / 20, y.value])];
    const inv = [[0, 0], ...r.yearly.map((y, k) => [(k + 1) / 20, y.invested])];
    const xy = ([x, v]) => `${(x * 300).toFixed(1)},${(90 - (v / max) * 84).toFixed(1)}`;
    lineP.setAttribute("d", `M${pts.map(xy).join("L")}`);
    area.setAttribute("d", `M${pts.map(xy).join("L")}L${xy([pts.at(-1)[0], 0])}Z`);
    base.setAttribute("d", `M${inv.map(xy).join("L")}L${xy([inv.at(-1)[0], 0])}Z`);
    amount.style.setProperty("--p", `${((m - 1000) / 99000) * 100}%`);
  }
  for (const ev of ["pointerdown", "click"]) amount.addEventListener(ev, (e) => e.stopPropagation());
  amount.addEventListener("input", calc);
  calc();
  return h("div", { class: "hx-card is-sip" },
    h("div", { class: "hx-card-head" }, h("span", {}, "SIP calculator · try it"), value),
    meta,
    SVG({ viewBox: "0 0 300 92", preserveAspectRatio: "none", class: "hx-sip-chart", "aria-hidden": "true" }, base, area, lineP),
    h("div", { class: "hx-sip-controls" }, amount, h("div", { class: "hx-tabs" }, yearBtns)),
    h("a", { class: "hx-card-link", href: `${ROUTES.CALCULATORS}/sip` }, "Open the full SIP calculator", Icon("arrowRight", { size: 14 })));
}

// ─── tools ──────────────────────────────────────────────────────────────────────────────────

function toolCards() {
  const card = (cls, href, accent, art, title, text, extra = null) => h("a", { class: `hx-tool ${cls}`, href, style: { "--accent": `var(--${accent})` } },
    h("div", { class: "hx-tool-art", "aria-hidden": "true" }, art),
    h("div", { class: "hx-tool-body" },
      h("div", {}, h("h3", {}, title), h("p", {}, text)),
      extra,
      h("span", { class: "hx-tool-go" }, "Open", Icon("arrowRight", { size: 15 }))));
  const reportArt = h("div", { class: "hx-art-report" },
    h("div", { class: "hx-paper" }, h("i", { class: "is-band" }), h("i", { class: "is-line" }), h("i", { class: "is-line is-short" }), h("i", { class: "is-ring" })),
    h("span", { class: "hx-arrow" }, Icon("arrowRight", { size: 22 })),
    h("div", { class: "hx-paper" }, h("i", { class: "is-band is-green" }),
      ...[["INVEST", "pos"], ["HOLD", "info"], ["SELL", "neg"]].map(([t, tone]) => h("span", { class: `hx-verdict is-${tone}` }, t))));
  const scoreArt = h("div", { class: "hx-art-bars" }, [100, 82, 66, 52].map((w, i) => h("span", { style: { "--w": `${w}%`, "--i": i } }, h("b", {}, `#${i + 1}`), h("i"))));
  const researchArt = h("div", { class: "hx-art-chips" }, EQUITY_CATEGORIES.slice(0, 8).map((c, i) => h("span", { style: { "--i": i } }, c.name)));
  const builderArt = h("div", { class: "hx-art-cols" }, [34, 52, 72, 96].map((v, i) => h("i", { style: { "--h": `${v}%`, "--i": i } })));
  const goalArt = h("div", { class: "hx-art-cols" }, [45, 62, 80, 100].map((v, i) => h("i", { style: { "--h": `${v}%`, "--i": i } })));
  const calcArt = h("div", { class: "hx-art-calc" },
    h("div", { class: "hx-keypad" }, h("i", { class: "is-screen" }), ...Array.from({ length: 6 }, (_, i) => h("i", { class: i === 5 ? "is-eq" : "" }))),
    SVG({ viewBox: "0 0 100 70", width: 110, height: 76 }, h("path", { d: "M4 66 C40 62 62 40 96 4", class: "hx-art-curve" })));
  const scorecard = card("is-scorecard", ROUTES.FUND_SCORECARD, "violet", scoreArt, "Fund Scorecard", "Every fund rated 0–100 and ranked inside its category.");
  const grid = h("div", { class: "hx-tools" },
    card("is-wide", ROUTES.PORTFOLIO_ANALYZER, "green", reportArt, "Portfolio Analyzer",
      "Upload a CAS and get a verified review with Invest / Hold / Sell calls, a One-Pager Snapshot and a Detailed Recommendation Report.",
      h("div", { class: "hx-steps-mini" }, ["Upload CAS", "Verify", "Share report"].map((s, i) => h("span", {}, h("b", {}, String(i + 1)), s)))),
    scorecard,
    card("", ROUTES.FUND_RESEARCH, "blue", researchArt, "Fund Research", "Returns, risk and holdings for every category, on live NAVs."),
    card("", ROUTES.MODEL_PORTFOLIO, "amber", builderArt, "Portfolio Builder", `${MODEL_PORTFOLIOS.length} risk-based baskets from the top of the Scorecard, with a client PDF.`),
    card("", ROUTES.CALCULATORS, "teal", calcArt, "Calculators", `SIP, retirement, EMI and ${CALCULATORS.length - 3} more — answers in plain words.`),
    card("", ROUTES.GOAL_PLANNER, "green", goalArt, "Financial Planning", "Plan retirement and your goals: the SIP you need, what you can spare, and a PDF or Excel plan for the client."));
  // A tool card leans gently towards the pointer.
  if (!calm()) {
    grid.addEventListener("pointermove", (e) => {
      const el = e.target.closest?.(".hx-tool");
      if (!el) return;
      const r = el.getBoundingClientRect();
      el.style.setProperty("--tx", `${(((e.clientX - r.left) / r.width) - 0.5) * 6}deg`);
      el.style.setProperty("--ty", `${(((e.clientY - r.top) / r.height) - 0.5) * -6}deg`);
      el.style.setProperty("--gx", `${((e.clientX - r.left) / r.width) * 100}%`);
      el.style.setProperty("--gy", `${((e.clientY - r.top) / r.height) * 100}%`);
    });
    grid.addEventListener("pointerout", (e) => {
      const el = e.target.closest?.(".hx-tool");
      if (el && !el.contains(e.relatedTarget)) { el.style.setProperty("--tx", "0deg"); el.style.setProperty("--ty", "0deg"); }
    });
  }
  return { element: grid, hideScorecard: () => { scorecard.remove(); grid.classList.add("is-team"); } };
}

// ─── flow ───────────────────────────────────────────────────────────────────────────────────

const STEPS = [
  { title: "Upload the CAS", text: "CAMS, KFintech, NSDL or CDSL — detected automatically and read fund by fund, on this computer.", icon: "upload", accent: "navy", href: ROUTES.PORTFOLIO_ANALYZER, cta: "Analyse a CAS" },
  { title: "Review & verify", text: "Every holding matched to the statement's totals, with returns, risk and overlap worked out.", icon: "shield", accent: "blue", href: ROUTES.PORTFOLIO_ANALYZER, cta: "See a review" },
  { title: "Research & rate", text: "Scorecard ranks and live category research show where a stronger fund exists.", icon: "search", accent: "violet", href: ROUTES.FUND_RESEARCH, cta: "Open Fund Research" },
  { title: "Share the plan", text: "A model basket, a goal or retirement plan, and a polished PDF your client understands.", icon: "file", accent: "green", href: ROUTES.MODEL_PORTFOLIO, cta: "Build a basket" },
];

function flow() {
  let active = 0, timer = null, paused = false;
  const tabs = STEPS.map((s, i) => h("button", { type: "button", class: "hx-step", role: "tab", style: { "--accent": `var(--${s.accent})` },
    onclick: () => { stopAuto(); show(i); } },
    h("span", { class: "hx-step-n" }, String(i + 1)), h("span", { class: "hx-step-title" }, s.title), h("span", { class: "hx-step-bar" }, h("i"))));
  const panel = h("div", { class: "hx-step-panel", role: "tabpanel", "aria-live": "polite" });
  function show(i) {
    active = i;
    tabs.forEach((t, k) => { t.classList.toggle("is-on", k === i); t.classList.toggle("is-done", k < i); t.setAttribute("aria-selected", String(k === i)); });
    const s = STEPS[i];
    panel.style.setProperty("--accent", `var(--${s.accent})`);
    panel.replaceChildren(
      h("span", { class: "hx-step-ico" }, Icon(s.icon, { size: 30 })),
      h("div", {}, h("span", { class: "hx-eyebrow" }, `Step ${i + 1} of ${STEPS.length}`), h("h3", {}, s.title), h("p", {}, s.text),
        h("a", { class: "hx-btn is-soft", href: s.href }, s.cta, Icon("arrowRight", { size: 16 }))));
  }
  function startAuto() {
    if (calm()) return;
    timer = setInterval(() => {
      if (!panel.isConnected) { clearInterval(timer); return; }
      if (!paused) show((active + 1) % STEPS.length);
    }, 4200);
  }
  function stopAuto() { clearInterval(timer); timer = null; box.classList.add("is-manual"); }
  const box = h("section", { class: "hx-flow" },
    h("div", { class: "hx-section-head" }, h("span", { class: "hx-eyebrow" }, "How it flows"), h("h2", {}, "From a client's statement to a confident answer")),
    h("div", { class: "hx-step-tabs", role: "tablist", "aria-label": "Steps" }, tabs),
    panel);
  box.addEventListener("pointerenter", () => { paused = true; box.classList.add("is-paused"); });
  box.addEventListener("pointerleave", () => { paused = false; box.classList.remove("is-paused"); });
  show(0);
  startAuto();
  return box;
}
