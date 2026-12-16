/**
 * Fund Scorecard — internal research: every fund of a category rated 0–100 and ranked (engine research/fund-scorecard.js),
 * shown beside the Recommendation Logic's grade for the same fund (fund-grading.js gradeFund).
 *
 * renderFundScorecardPage(view, slug)
 *   #/fund-scorecard            Home: Equity section with category cards; click → that category's scorecard.
 *   #/fund-scorecard/<slug>     Category: plan switch · summary · top three · ranked list · weights & conditions · model check · method.
 */

import { h } from "../../design-system/components/dom.js";
import { Icon } from "../../design-system/components/icons.js";
import { backtestCategory, gradeFund, lastMove, quarterlyQuartiles, recentPoints, resolveSettings, SCORECARD, SCORECARD_PILLARS, scoreCategory, scoreIndexCategory } from "../../calculation-engine/index.js";
import { loadScorecardSettings } from "../shared/market-data.js";
import { DASH, formatDate } from "../shared/format.js";
import { ROUTES } from "../shared/site-config.js";
import { EQUITY_CATEGORIES } from "./fund-research/research-config.js";
import { OWN_INDEX_CATEGORIES, scorecardData } from "./fund-scorecard/scorecard-data.js";
import { openPasswordDialog, openSettingsDialog } from "./fund-scorecard/settings-dialog.js";
import { ETF_HOME_LINK, ETF_PENDING, isEtfScheme, HOME_SECTIONS, HYBRID_CATEGORIES, OTHER_CATEGORIES, scorecardCategory, INDEX_CARD, INDEX_GROUPS, INDEX_SCORECARD, SCORECARD_LIVE } from "./fund-scorecard/scorecard-config.js";
import { indexCloses, liveBand } from "../shared/live-band.js";
import { openFundDialog } from "./fund-scorecard/fund-dialog.js";
import { formatMeasure, quartilePill } from "./fund-scorecard/scorecard-parts.js";
import { groupBySector, sectorComparison, sectorOverview, sectorTabs } from "./fund-scorecard/sector-view.js";

const PLANS = ["Regular", "Direct"];
const PILLAR_COLOR = { returns: "blue", riskAdjusted: "violet", benchmark: "teal", volatility: "amber", downside: "red", consistency: "green", quality: "steel",
  trackingDiff: "blue", trackingError: "violet", trackingConsistency: "green" };   // index funds (research/index-scorecard.js)
const isIndex = (c) => c?.kind === "index";
const isLive = (c) => isIndex(c) || SCORECARD_LIVE.has(c.slug);
// The Recommendation Logic's grade, shown as a signal badge: colour + icon + words (never colour alone).
const GRADE = {
  STRONG: { label: "Recommended to Buy", tone: "invest", icon: "trend", hint: "STRONG in the Recommendation Logic — recommended for fresh investment" },
  MIXED: { label: "Hold", tone: "hold", icon: "shield", hint: "MIXED in the Recommendation Logic — stay invested" },
  HOLD: { label: "Hold", tone: "hold", icon: "shield", hint: "A hold-type fund in the Recommendation Logic — stay invested" },
  WEAK: { label: "Exit", tone: "exit", icon: "alert", hint: "WEAK in the Recommendation Logic — exit and redeploy" },
  REVIEW: { label: "Review", tone: "review", icon: "eye", hint: "REVIEW in the Recommendation Logic — the advisor decides" },
};
const NEEDLE = { exit: 150, hold: 90, invest: 30 };   // degrees on the dial: red (left) → amber → green (right)

/** Signal gauge: a red / amber / green dial with the needle on the fund's grade, and the grade beside it. */
function gradeGauge(grade) {
  const C = 30, R = 22;
  const at = (deg, r = R) => [C + r * Math.cos((deg * Math.PI) / 180), 30 - r * Math.sin((deg * Math.PI) / 180)];
  const arc = (from, to, cls) => {
    const [x1, y1] = at(from), [x2, y2] = at(to);
    return h("path", { class: `fsc-dial-${cls}`, d: `M${x1.toFixed(2)},${y1.toFixed(2)} A${R},${R} 0 0 1 ${x2.toFixed(2)},${y2.toFixed(2)}` });
  };
  const angle = NEEDLE[grade.tone];
  const [nx, ny] = angle === undefined ? [C, 30] : at(angle, R - 5);
  return h("span", { class: `fsc-gauge is-${grade.tone}`, title: grade.hint },
    h("svg", { viewBox: "0 0 60 36", "aria-hidden": "true" },
      arc(180, 122, "exit"), arc(118, 62, "hold"), arc(58, 0, "invest"),
      angle === undefined
        ? h("text", { x: C, y: 31, "text-anchor": "middle", class: "fsc-dial-q" }, "?")
        : [h("path", { class: "fsc-needle", d: `M${C},30 L${nx.toFixed(2)},${ny.toFixed(2)}` }), h("circle", { class: "fsc-hub", cx: C, cy: 30, r: 3.2 })]),
    h("span", { class: "fsc-gauge-text" }, h("b", {}, grade.label), grade.tone === "review" ? h("small", {}, "advisor decides") : null));
}

/**
 * Pillar profile: a small radar of the fund's pillar scores (0–100 from the centre, one spoke per weighted pillar),
 * tinted in its quartile colour, with its strongest and weakest pillar named beside it. Hover lists every pillar.
 */
function pillarProfile(r, pillars, weights) {
  const S = 60, C = S / 2, R = 25;
  const n = pillars.length;
  const point = (i, v) => {
    const a = -Math.PI / 2 + (2 * Math.PI * i) / n;
    return [C + R * (v / 100) * Math.cos(a), C + R * (v / 100) * Math.sin(a)];
  };
  const ring = (v) => `M${pillars.map((_, i) => point(i, v).map((x) => x.toFixed(2)).join(",")).join("L")}Z`;
  const scores = pillars.map((p) => r.pillars[p.key] ?? 0);
  const shape = `M${scores.map((v, i) => point(i, v).map((x) => x.toFixed(2)).join(",")).join("L")}Z`;
  const ranked = pillars.map((p) => ({ p, v: r.pillars[p.key] })).filter((x) => x.v !== null).sort((a, b) => b.v - a.v);
  const best = ranked[0], worst = ranked.at(-1);
  const title = pillars.map((p) => `${p.label}: ${r.pillars[p.key] === null ? "—" : Math.round(r.pillars[p.key])} / 100 (weight ${weights[p.key]}%)`).join("\n");
  return h("div", { class: `fsc-profile is-q${r.quartile}`, title },
    h("svg", { viewBox: `0 0 ${S} ${S}`, role: "img", "aria-label": `Pillar profile: strongest ${best?.p.label}, weakest ${worst?.p.label}` },
      h("path", { class: "fsc-radar-grid", d: ring(100) }), h("path", { class: "fsc-radar-grid", d: ring(50) }),
      ...pillars.map((_, i) => { const [x, y] = point(i, 100); return h("path", { class: "fsc-radar-spoke", d: `M${C},${C} L${x.toFixed(2)},${y.toFixed(2)}` }); }),
      h("path", { class: "fsc-radar-shape", d: shape }),
      ...pillars.map((p, i) => { const [x, y] = point(i, scores[i]); return h("circle", { cx: x, cy: y, r: 2.1, style: { fill: `var(--${PILLAR_COLOR[p.key]})` } }); })),
    h("div", { class: "fsc-profile-text" },
      best ? h("span", { class: "is-best" }, h("i", { style: { background: `var(--${PILLAR_COLOR[best.p.key]})` } }), "▲ ", best.p.label, h("b", {}, Math.round(best.v))) : null,
      worst && worst !== best ? h("span", { class: "is-worst" }, h("i", { style: { background: `var(--${PILLAR_COLOR[worst.p.key]})` } }), "▼ ", worst.p.label, h("b", {}, Math.round(worst.v))) : null));
}
const CONDITION_TEXT = {
  minHistoryYears: (v, index) => `At least ${v} year${v === 1 ? "" : "s"} of NAV history (new funds and NFOs are not rated)${!index && v < 3 ? " — risk measured over the last 24 months for every fund" : ""}`,
  maxNavAgeDays: (v) => `Latest NAV no more than ${v} days old`,
  minPeers: (v, index) => `At least ${v} eligible funds ${index ? "tracking the same index" : "in the category"} (and per measure)`,
  minAumCr: (v) => `AUM at least ₹${Number(v).toLocaleString("en-IN")} Cr (scheme level)`,
};

/** Fund Scorecard home — all asset-class sections with their category cards. */
function renderFundScorecardHome(view) {
  const live = liveBand();
  const BASE = ROUTES.FUND_SCORECARD;

  const catCard = (c) => {
    const isLive = SCORECARD_LIVE.has(c.slug) || Boolean(ETF_HOME_LINK[c.slug]);   // ETFs: Equity, Gold, Silver are rated on tracking
    const attrs = { style: { "--accent": `var(--${c.accent})` } };
    const inner = [
      h("span", { class: "fsc-cat-card-icon" }, Icon(c.icon, { size: 20, strokeWidth: 1.9 })),
      h("span", { class: "fsc-cat-card-text" }, h("b", {}, c.name), h("small", {}, ETF_HOME_LINK[c.slug] ? `${c.sub} · rated on tracking` : c.sub)),
    ];
    return isLive
      ? h("a", { ...attrs, class: "fsc-cat-card", href: `${BASE}/${c.slug}` }, ...inner)
      : h("span", { ...attrs, class: "fsc-cat-card is-soon", title: `${c.name} — mapping in progress` }, ...inner,
          h("span", { class: "fsc-cat-card-soon" }, Icon("lock", { size: 11, strokeWidth: 2.4 })));
  };

  const sections = HOME_SECTIONS.map((s) => {
    const heading = h("div", { class: "fsc-home-heading" },
      h("span", { class: "fsc-home-label" }, Icon(s.icon, { size: 15, strokeWidth: 2 }), s.title),
      h("p", {}, s.text));
    if (s.categories === "index") {
      // Index Funds: preview the families as 3 cards on the home page; clicking any → dedicated Index Funds page
      // Index Funds & ETFs (one category): the index families (index funds and ETFs ranked together), Gold & Silver
      // ETFs, and the ETF kinds still being mapped.
      const familyCards = INDEX_GROUPS.map((g) => {
        const tone = g.family === "broad" ? "navy" : g.family === "factor" ? "violet" : g.family === "commodity" ? "amber" : "teal";
        const icon = g.family === "broad" ? "building" : g.family === "factor" ? "sparkle" : g.family === "commodity" ? "sparkle" : "pie";
        const href = g.family === "commodity" ? `${BASE}/${g.items[0].slug}` : `${BASE}/${g.items[0].slug}`;
        return h("a", { class: "fsc-cat-card", href, style: { "--accent": `var(--${tone})` } },
          h("span", { class: "fsc-cat-card-icon" }, Icon(icon, { size: 20, strokeWidth: 1.9 })),
          h("span", { class: "fsc-cat-card-text" }, h("b", {}, g.title),
            h("small", {}, g.family === "commodity" ? "ETFs · rated on tracking" : `${g.items.length} ${g.items.length === 1 ? "index" : "indices"} · index funds + ETFs`)));
      });
      return h("section", { class: "fsc-home-section" }, heading, h("div", { class: "fsc-cat-cards" }, ...familyCards, ...ETF_PENDING.map(catCard)));
    }
    return h("section", { class: "fsc-home-section" }, heading, h("div", { class: "fsc-cat-cards" }, ...s.categories.map(catCard)));
  });

  view.replaceChildren(h("main", { class: "fsc" },
    h("section", { class: "site-band frx-band" },
      live.layer,
      h("div", { class: "site-band-inner live-band-row" },
        h("div", {},
          h("div", { class: "ds-eyebrow" }, "Fund Research"),
          h("h1", {}, "Fund Scorecard"),
          h("p", { class: "frx-band-text" }, "Every fund rated within its SEBI category on returns, risk-adjusted return, benchmark, volatility, downside, consistency and fund quality — normalised, weighted and ranked.")),
        h("div", { class: "live-band-end" }, live.pulse, h("span", { class: "fsc-internal" }, Icon("lock", { size: 14 }), "Internal use only")))),
    live.ticker,
    h("div", { class: "home-container fsc-body" }, ...sections)));
}

const isHybrid = (c) => HYBRID_CATEGORIES.some((h) => h.slug === c?.slug);
const isOther = (c) => OTHER_CATEGORIES.some((o) => o.slug === c?.slug);

export function renderFundScorecardPage(view, slug = null) {
  const fromSlug = slug
    ? (slug === "index-funds" ? INDEX_SCORECARD[0]
      : scorecardCategory(slug, EQUITY_CATEGORIES))
    : null;
  if (!slug) { renderFundScorecardHome(view); return; }
  const defaultCat = fromSlug ?? EQUITY_CATEGORIES[0];
  const state = { category: defaultCat, plan: "Regular", settingsInfo: null, open: new Set(), sector: null };
  const chips = h("div", { class: "fsc-chips" });
  const head = h("div", { class: "fsc-head" });
  const results = h("div", { class: "fsc-results" });
  const side = h("div", { class: "fsc-side" });

  /** One wave through the category boxes, spreading out from the box just clicked. */
  function waveFrom(from) {
    chips.querySelectorAll(".fsc-cat-card").forEach((box, i) => {
      box.style.setProperty("--d", `${Math.abs(i - from) * 80}ms`);
      box.classList.remove("is-wave");
      void box.offsetWidth;   // restarts the animation when a wave is already running
      box.classList.add("is-wave");
      box.addEventListener("animationend", () => box.classList.remove("is-wave"), { once: true });
    });
  }

  // Category selector: the live categories as colour cards. Equity page shows equity; hybrid shows hybrid; index shows index groups.
  function drawChips() {
    const pick = (c) => () => { if (state.category !== c) { state.category = c; state.sector = null; state.open.clear(); drawChips(); load(); } };
    // Index Funds page: show only the index group tabs (no equity chips)
    if (isIndex(state.category)) {
      chips.replaceChildren(
        h("div", { class: "fsc-idx-row", role: "tablist", "aria-label": "Index" },
          INDEX_GROUPS.map((g) => h("section", { class: `fsc-idx-group is-${g.family}`, style: { "--tiles": g.items.length } },
            h("h3", {}, g.label),
            h("div", { class: "fsc-idx-tiles" }, g.items.map((c) => indexTile(c, c === state.category, state.indexCloses?.[c.code]?.series, pick(c))))))));
      return;
    }
    const chipList = isHybrid(state.category) ? HYBRID_CATEGORIES : isOther(state.category) ? OTHER_CATEGORIES : EQUITY_CATEGORIES;
    const liveCats = chipList.filter((c) => SCORECARD_LIVE.has(c.slug));
    const soonCats = chipList.filter((c) => !SCORECARD_LIVE.has(c.slug));
    const card = (c, on, sub, onclick, i) => h("button", { type: "button", role: "tab", class: `fsc-cat-card${on ? " is-on" : ""}`, "aria-selected": String(on),
      style: { "--accent": `var(--${c.accent})` },
      onclick: () => { onclick(); waveFrom(i); } },
      h("span", { class: "fsc-cat-card-icon" }, Icon(c.icon, { size: 20, strokeWidth: 1.9 })),
      h("span", { class: "fsc-cat-card-text" }, h("b", {}, c.name), h("small", {}, sub)),
      on ? h("span", { class: "fsc-cat-card-check" }, Icon("check", { size: 14, strokeWidth: 3 })) : null);
    chips.replaceChildren(...[
      h("div", { class: "fsc-cat-cards", role: "tablist", "aria-label": "Category" },
        liveCats.map((c, i) => card(c, c === state.category, isOther(c) ? "vs own benchmark" : `vs ${c.benchmark.name}`, pick(c), i))),
      soonCats.length ? h("div", { class: "fsc-soon-row" },
        h("span", { class: "fsc-soon-label" }, Icon("refresh", { size: 13, strokeWidth: 2.2 }), "Mapping in progress"),
        soonCats.map((c) => h("button", { type: "button", role: "tab", class: `fsc-soon-pill${c === state.category ? " is-on" : ""}`, "aria-selected": String(c === state.category),
          style: { "--accent": `var(--${c.accent})` }, onclick: pick(c), title: `${c.name} — scorecard coming soon` },
          Icon("lock", { size: 11, strokeWidth: 2.4 }), c.name))) : null,
    ].filter(Boolean));
  }

  // plan switch (built once so its thumb slides)
  const planButtons = PLANS.map((plan) => h("button", { type: "button", class: "frx-plan-btn", "data-plan": plan,
    onclick: () => { if (state.plan !== plan) { state.plan = plan; state.open.clear(); showPlan(); load(); } } },
    Icon(plan === "Direct" ? "bolt" : "user", { size: 15, strokeWidth: 2.2 }), `${plan} plans`));
  const planToggle = h("div", { class: "frx-plan", role: "group", "aria-label": "Plan" }, h("span", { class: "frx-plan-thumb", "aria-hidden": "true" }), ...planButtons);
  function showPlan() {
    planToggle.dataset.plan = state.plan;
    planButtons.forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.plan === state.plan)));
  }
  showPlan();

  let data = null;
  let ticket = 0;
  async function load() {
    const mine = ++ticket;
    data = null;
    drawHead(null);
    if (!isLive(state.category)) { results.replaceChildren(pending(state.category)); side.replaceChildren(); return; }   // no data loaded
    results.replaceChildren(skeleton(state.category));
    side.replaceChildren();
    const [loaded, settingsInfo] = await Promise.all([scorecardData(state.category, state.plan), state.settingsInfo ?? loadScorecardSettings()]);
    if (mine !== ticket) return;
    state.settingsInfo = settingsInfo ?? { canEdit: false, settings: {} };
    if (loaded.error) { results.replaceChildren(h("div", { class: "frx-error" }, Icon("alert", { size: 18 }), ` ${loaded.error}`)); return; }
    data = loaded;
    draw();
  }

  function draw() {
    const settings = state.settingsInfo.settings;
    const index = isIndex(state.category);
    const own = !index && (OWN_INDEX_CATEGORIES.has(state.category.slug) || Boolean(state.category.ownBenchmark));
    // Sectoral / Thematic: sector tabs; a chosen sector is ranked on its own funds only.
    let funds = data.funds;
    const sectorEls = [];
    if (state.category.slug === "sectoral-thematic") {
      const groups = groupBySector(data.funds);
      if (state.sector && !groups.some((g) => g.key === state.sector)) state.sector = null;
      const pickSector = (key) => { state.sector = key; state.open.clear(); draw(); };
      sectorEls.push(sectorTabs(groups, data.funds.length, state.sector, pickSector));
      const group = groups.find((g) => g.key === state.sector);
      if (group) { funds = group.funds; sectorEls.push(sectorComparison(group.funds, group.label)); }
      else sectorEls.push(sectorOverview(groups, pickSector));
    }
    const card = index ? scoreIndexCategory({ funds, asOf: data.asOf })
      : scoreCategory({ funds, benchmark: data.benchmark, asOf: data.asOf, settings });
    const check = index ? null : backtestCategory({ funds, benchmark: data.benchmark, asOf: data.asOf, settings });
    const byCode = new Map(funds.map((f) => [f.code, f]));
    const peers = data.peerStats;
    const gradeOf = (code) => {
      const fund = byCode.get(code);
      const stats = peers?.funds?.[String(code)] ?? null;
      return gradeFund({ scheme: fund.scheme, name: fund.name, stats, group: stats ? peers.groups?.[stats.group] ?? null : null, statsAsOf: peers?.asOf ?? null }).grade;
    };
    // For own-benchmark categories show the benchmark once in the header, not on every row.
    const benchNames = own ? [...new Set(funds.map((f) => f.benchmarkName).filter(Boolean))] : [];
    const commonBench = benchNames.length === 1 ? benchNames[0] : null;
    drawHead(data.asOf, commonBench);
    results.replaceChildren(...sectorEls, ...summary(card), ...(card.categoryReason ? [notice(card.categoryReason)] : [podium(card, gradeOf, byCode), ranked(card, gradeOf, byCode, own)]), notRated(card));
    side.replaceChildren(settingsPanel(card), modelCheck(check, card), method(state.category, data));
  }

  function drawHead(asOf, commonBenchmarkName = null) {
    const c = state.category;
    const own = OWN_INDEX_CATEGORIES.has(c.slug) || Boolean(c.ownBenchmark);
    const idxFamily = INDEX_GROUPS.find((g) => g.family === c.family);
    const eyebrow = isIndex(c) ? `Index Funds & ETFs · ${idxFamily?.title ?? ""}` : isHybrid(c) ? "Hybrid · SEBI category" : isOther(c) ? "Other Funds · SEBI category" : "Equity · SEBI category";
    head.replaceChildren(
      h("div", {},
        h("div", { class: "ds-eyebrow" }, eyebrow),
        h("h2", {}, c.etf ? `${c.name} ETFs — Scorecard` : isIndex(c) ? `${c.name} Index Funds & ETFs — Scorecard` : `${c.name} Funds — Scorecard`),
        h("p", {}, c.etf ? ["Every ETF here tracks ", h("strong", {}, c.index.name), " — rated on how closely its NAV follows it: tracking difference, tracking error, consistency and fund size. ETFs have a single plan."]
          : isIndex(c) ? ["Every index fund and ETF here tracks ", h("strong", {}, c.name), " — ranked together on how closely each follows the index: tracking difference, tracking error, consistency and fund size. ETFs have one plan, so they appear in both plan views."]
          : own && commonBenchmarkName ? ["Each fund is measured against its own benchmark. Most common: ", h("strong", {}, commonBenchmarkName), "."]
          : own ? "Each fund is measured against its own benchmark."
          : ["Benchmark for alpha, beta, capture and excess return: ", h("strong", {}, c.benchmark.name), "."])),
      h("div", { class: "fsc-head-end" }, isLive(c) && !c.etf ? planToggle : null,
        asOf ? h("span", { class: "frx-data-date" }, Icon("calendar", { size: 14, strokeWidth: 2.2 }), "Data as on ", h("strong", {}, formatDate(asOf))) : null));
  }

  // ---------- summary + top three ----------
  function summary(card) {
    const scores = card.rated.map((r) => r.score).sort((a, b) => a - b);
    const median = scores.length ? (scores.length % 2 ? scores[(scores.length - 1) / 2] : (scores[scores.length / 2 - 1] + scores[scores.length / 2]) / 2) : null;
    const tile = (label, value, note, tone, onclick) => h(onclick ? "button" : "div", { type: onclick ? "button" : null, class: `fsc-tile${tone ? ` is-${tone}` : ""}${onclick ? " is-link" : ""}`, onclick },
      h("span", {}, label), h("b", {}, value), note ? h("small", {}, note) : null);
    // Funds rated / Not rated take you down to their list; the Not rated list opens on arrival.
    const showList = (selector) => () => {
      const list = results.querySelector(selector);
      if (!list) return;
      if (list.tagName === "DETAILS") list.open = true;
      list.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" });
    };
    return [h("div", { class: "fsc-tiles" },
      tile("Funds rated", String(card.rated.length), `of ${card.rated.length + card.notRated.length} in the category`, "blue", card.rated.length && !card.categoryReason ? showList(".fsc-ranked") : null),
      tile("Not rated", String(card.notRated.length), "new, stale, small or incomplete data", "amber", card.notRated.length ? showList(".fsc-notrated") : null),
      tile("Top score", card.rated[0] ? card.rated[0].score.toFixed(1) : DASH, card.rated[0]?.name ?? "", "green"),
      tile("Median score", median === null ? DASH : median.toFixed(1), "50 = middle of the category", "violet"))];
  }

  // The popup behind a top-three card: past quarters are scored with the same settings, as the Model check does.
  function openFund(r, card, grade, byCode) {
    const fund = byCode.get(r.code);
    const index = isIndex(state.category), { settings } = state.settingsInfo;
    const scored = new Map();   // each past quarter is scored once, however many funds are compared
    const score = (asOf) => {
      const peerFunds = [...byCode.values()];   // the funds on screen (one sector, when a sector is chosen)
      if (!scored.has(asOf)) scored.set(asOf, index ? scoreIndexCategory({ funds: peerFunds, asOf })
        : scoreCategory({ funds: peerFunds, benchmark: data.benchmark, asOf, settings, ignoreAum: true }));
      return scored.get(asOf);
    };
    const peers = card.rated.slice(0, 3).filter((x) => x.code !== r.code).map((x) => ({ code: x.code, name: x.name, series: byCode.get(x.code).series }));
    openFundDialog({ fund, rated: r, card, grade, peers, benchmark: fund.benchmarkSeries ?? data.benchmark,
      benchmarkName: fund.benchmarkName ?? state.category.index?.name ?? state.category.benchmark.name,
      quarters: (code) => quarterlyQuartiles({ score, code, asOf: data.asOf }) });
  }

  function podium(card, gradeOf, byCode) {
    const medals = ["gold", "silver", "bronze"];
    return h("section", { class: "fsc-podium", "aria-label": "Top three" }, card.rated.slice(0, 3).map((r, i) => {
      const strongest = [...card.pillars].filter((p) => card.weights[p.key] > 0 && r.pillars[p.key] !== null)
        .sort((a, b) => r.pillars[b.key] - r.pillars[a.key]).slice(0, 3);
      const grade = GRADE[gradeOf(r.code)] ?? GRADE.REVIEW;
      const aum = r.measures.aum?.value;
      const open = () => openFund(r, card, grade, byCode);
      return h("article", { class: `fsc-medal is-${medals[i]}`, role: "button", tabindex: "0", "aria-label": `${r.name}: open full analysis`, onclick: open,
        onkeydown: (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); open(); } } },
        h("header", { class: "fsc-medal-top" },
          h("div", { class: "fsc-medal-title" }, h("span", { class: "fsc-medal-rank" }, `Rank ${r.rank}`, isEtfScheme(byCode.get(r.code)?.scheme) ? h("span", { class: "fsc-etf-tag is-dark" }, "ETF") : null), h("h3", {}, r.name)),
          h("div", { class: "fsc-medal-score" }, h("b", {}, r.score.toFixed(1)), h("span", {}, "out of 100"))),
        h("dl", { class: "fsc-medal-facts" },
          h("div", {}, h("dt", {}, "Quartile"), h("dd", {}, quartilePill(r.quartile))),
          h("div", {}, h("dt", {}, "Prosperr grade"), h("dd", { class: `is-${grade.tone}` }, grade.label)),
          h("div", {}, h("dt", {}, "AUM"), h("dd", {}, aum === null || aum === undefined ? DASH : `₹${Math.round(aum).toLocaleString("en-IN")} Cr`))),
        h("div", { class: "fsc-medal-body" },
          h("h4", {}, "Strongest pillars"),
          h("ul", {}, strongest.map((p) => {
            const v = Math.round(r.pillars[p.key]);
            return h("li", {}, h("span", {}, p.label), h("span", { class: "fsc-medal-bar", "aria-hidden": "true" }, h("i", { style: { width: `${v}%` } })), h("b", {}, String(v)));
          }))),
        h("footer", { class: "fsc-medal-foot" }, "View full analysis", Icon("arrowRight", { size: 14, strokeWidth: 2.4 })));
    }));
  }

  // ---------- ranked list ----------
  function ranked(card, gradeOf, byCode, ownBench = false) {
    const pillars = card.pillars.filter((p) => card.weights[p.key] > 0);
    const body = h("tbody");
    for (const r of card.rated) {
      const gradeKey = gradeOf(r.code);
      const grade = GRADE[gradeKey] ?? GRADE.REVIEW;
      const disagree = (r.quartile === 1 && gradeKey === "WEAK") || (r.quartile === 4 && gradeKey === "STRONG");
      const open = state.open.has(r.code);
      const row = h("tr", { class: `fsc-row${open ? " is-open" : ""}`, tabindex: "0", "aria-expanded": String(open) },
        h("td", { class: "fsc-rank" }, String(r.rank)),
        h("th", { scope: "row", class: "fsc-name" }, r.name, isEtfScheme(byCode.get(r.code)?.scheme) ? h("span", { class: "fsc-etf-tag" }, "ETF") : null, !ownBench && byCode.get(r.code)?.benchmarkName ? h("small", {}, `vs ${byCode.get(r.code).benchmarkName}`) : null),
        h("td", {}, h("div", { class: "fsc-score" }, h("b", {}, r.score.toFixed(1)), h("span", { class: `fsc-bar is-q${r.quartile}` }, h("i", { style: { width: `${r.score}%` } })))),
        h("td", {}, quartilePill(r.quartile)),
        h("td", {}, pillarProfile(r, pillars, card.weights)),
        h("td", {}, gradeGauge(grade), disagree ? h("span", { class: "fsc-flag", title: "The score and the Recommendation Logic disagree strongly — review this fund" }, Icon("alert", { size: 13 })) : null),
        h("td", { class: "fsc-num" }, r.measures.aum.value === null ? DASH : `₹${Math.round(r.measures.aum.value).toLocaleString("en-IN")}`),
        h("td", { class: "fsc-caret" }, Icon("arrowRight", { size: 14 })));
      const toggle = () => { open ? state.open.delete(r.code) : state.open.add(r.code); draw(); };
      row.addEventListener("click", toggle);
      row.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); toggle(); } });
      body.append(row);
      if (open) body.append(h("tr", { class: "fsc-detail" }, h("td", { colspan: 8 }, detail(r, card, disagree))));
    }
    return h("section", { class: "fsc-card fsc-ranked" },
      h("div", { class: "fsc-card-head" }, h("h3", {}, "Ranked list"), h("p", {}, "Click a fund to see every measure — its value and where it stands in the category (percentile).")),
      h("div", { class: "fsc-legend" }, pillars.map((p) => h("span", {}, h("i", { style: { background: `var(--${PILLAR_COLOR[p.key]})` } }), `${p.label} ${card.weights[p.key]}%`))),
      h("div", { class: "fsc-table-wrap" }, h("table", { class: "fsc-table" },
        h("thead", {}, h("tr", {}, ["Rank", "Fund name", "Score", "Quartile", "Pillar profile", "Prosperr grade", "AUM (₹ Cr)", ""].map((t) => h("th", { scope: "col" }, t)))),
        body)));
  }

  function detail(r, card, disagree) {
    return h("div", { class: "fsc-detail-in" },
      disagree ? h("p", { class: "fsc-warn" }, Icon("alert", { size: 14 }), " The score and the Recommendation Logic point in opposite directions — check this fund before acting on either.") : null,
      h("div", { class: "fsc-detail-grid" }, card.pillars.filter((p) => card.weights[p.key] > 0).map((p) => {
        const def = card.pillars.find((x) => x.key === p.key);
        return h("div", { class: "fsc-pillar", style: { "--accent": `var(--${PILLAR_COLOR[p.key]})` } },
          h("div", { class: "fsc-pillar-head" }, h("strong", {}, p.label), h("span", {}, `${r.pillars[p.key] === null ? "—" : Math.round(r.pillars[p.key])} / 100 · weight ${card.weights[p.key]}%`)),
          def.measures.map((m) => {
            const cell = r.measures[m.key] ?? { value: null, pct: null };
            return h("div", { class: `fsc-measure${m.used ? "" : " is-off"}` },
              h("span", {}, m.label, m.better === "lower" ? h("em", {}, " · lower is better") : null),
              h("b", {}, formatMeasure(m, cell.value, r)),
              h("span", { class: "fsc-pct" }, cell.pct === null ? (m.used ? "n/a" : "not used") : h("i", { style: { width: `${cell.pct}%` } })),
              h("small", {}, cell.pct === null ? "" : `${Math.round(cell.pct)}`));
          }));
      })),
      r.measures.trackingError?.value != null ? h("p", { class: "fsc-note" }, `Tracking error vs the index: ${(r.measures.trackingError.value * 100).toFixed(2)}% a year (used in the information ratio).`) : null,
      r.notes.length ? h("ul", { class: "fsc-notes" }, r.notes.map((n) => h("li", {}, n))) : null);
  }

  function notRated(card) {
    if (!card.notRated.length) return h("div");
    const sorted = [...card.notRated].sort((a, b) => a.name.localeCompare(b.name, "en", { sensitivity: "base" }));
    return h("details", { class: "fsc-card fsc-notrated" },
      h("summary", {}, h("h3", {}, `Not rated (${card.notRated.length})`), h("span", {}, "Not scored and not recommended — the reason is shown for each fund")),
      h("ul", {}, sorted.map((n) => h("li", {}, h("strong", {}, n.name), h("span", {}, n.reason)))));
  }

  // ---------- weights & conditions ----------
  function settingsPanel(card) {
    const index = card.kind === "index";
    const canEdit = state.settingsInfo.canEdit && !index;
    return h("section", { class: "fsc-card fsc-settings" },
      h("div", { class: "fsc-card-head" }, h("h3", {}, "Weights & conditions"),
        canEdit ? h("button", { type: "button", class: "fsc-edit", onclick: openEditor }, Icon("lock", { size: 14 }), "Edit") : h("span", { class: "fsc-lock" }, Icon("lock", { size: 13 }), index ? " Index-fund method" : " Set by the owner")),
      h("p", { class: "fsc-sub" }, index ? "Fixed method for index funds (calculation engine)" : card.custom ? `Owner's settings${state.settingsInfo.settings?.updatedAt ? ` · updated ${formatDate(state.settingsInfo.settings.updatedAt.slice(0, 10))}` : ""}` : "Default settings"),
      h("div", { class: "fsc-weights" }, card.pillars.map((p) => h("div", { class: "fsc-weight" },
        h("span", {}, h("i", { style: { background: `var(--${PILLAR_COLOR[p.key]})` } }), p.label),
        h("span", { class: "fsc-weight-bar" }, h("i", { style: { width: `${card.weights[p.key]}%`, background: `var(--${PILLAR_COLOR[p.key]})` } })),
        h("b", {}, `${card.weights[p.key]}%`)))),
      h("h4", {}, "A fund is rated only when"),
      h("ul", { class: "fsc-conds" }, Object.entries(card.conditions).map(([k, v]) => h("li", {}, Icon("checkCircle", { size: 14 }), CONDITION_TEXT[k](v, index)))),
      h("p", { class: "fsc-sub" }, `and its NAV history has no break (a one-day move above 25%) in the last ${index ? "year" : "6 years"}.`));
  }

  // Edit: the password first (checked by the server), then the settings; the password stays only in this call.
  function openEditor() {
    openPasswordDialog({
      passwordSet: Boolean(state.settingsInfo.passwordSet),
      onUnlocked: (password) => (state.settingsInfo = { ...state.settingsInfo, passwordSet: true }, openSettingsDialog({
        settings: resolveSettings(state.settingsInfo.settings), defaults: SCORECARD, pillars: SCORECARD_PILLARS, colors: PILLAR_COLOR, password,
        onSaved: (saved) => { state.settingsInfo = { ...state.settingsInfo, settings: saved }; draw(); },
      })),
    });
  }

  // ---------- model check ----------
  function modelCheck(check, card) {
    if (card.kind === "index") return h("section", { class: "fsc-card fsc-check" }, h("h3", {}, "Model check"), h("p", { class: "fsc-sub" }, "Not needed for index funds: every fund tracks the same index, so the score measures tracking quality directly — there is no stock-picking edge to test."));
    if (!check) return h("section", { class: "fsc-card fsc-check" }, h("h3", {}, "Model check"), h("p", { class: "fsc-sub" }, "Not enough funds with history three years back to test the method in this category."));
    const pct = (x) => (x === null ? DASH : `${x >= 0 ? "+" : "−"}${Math.abs(x * 100).toFixed(2)}%`);
    const verdict = check.edge;
    return h("section", { class: "fsc-card fsc-check" },
      h("div", { class: "fsc-card-head" }, h("h3", {}, "Model check"), h("span", { class: `fsc-verdict${verdict ? " is-ok" : " is-bad"}`, title: "Clear edge: the top quartile beat the category by at least 0.5% a year and the bottom quartile by at least 1% a year" }, verdict ? "Clear edge — top quartile led" : "No clear edge")),
      h("p", { class: "fsc-sub" }, `Funds rated by this method as on ${formatDate(check.from)} (AUM condition and Quality left out — AUM then is not known), and their return since (p.a.).`),
      h("table", { class: "fsc-check-table" },
        h("thead", {}, h("tr", {}, ["Quartile then", "Funds", "Return since", "Beat median"].map((t) => h("th", {}, t)))),
        h("tbody", {}, check.quartiles.map((q) => h("tr", {}, h("td", {}, quartilePill(q.quartile)), h("td", {}, String(q.funds)), h("td", {}, pct(q.avgReturn)), h("td", {}, q.funds ? `${q.beatMedian} of ${q.funds}` : DASH)))),
        h("tfoot", {}, h("tr", {}, h("td", {}, "Category"), h("td", {}, String(check.funds)), h("td", {}, pct(check.categoryAvg)), h("td", {}, `median ${pct(check.median)}`)))),
      h("p", { class: "fsc-note" }, "Funds closed or merged since then are not in today's list, so the test covers surviving funds only."));
  }

  function method(category, d) {
    if (isIndex(category)) {
      return h("details", { class: "fsc-card fsc-method" },
        h("summary", {}, h("h3", {}, "How the score is calculated")),
        h("ol", {},
          h("li", {}, category.etf
            ? `Only ETFs whose verified benchmark is ${category.index.name} are compared, and only those that meet every condition are rated; the rest are listed as Not rated with the reason.`
            : `Index funds whose verified benchmark is ${category.name} and the ETFs tracking it (matched by the index in the scheme name) are ranked together, and only those that meet every condition are rated; the rest are listed as Not rated with the reason.`),
          h("li", {}, "Tracking difference: the fund's return minus the index's over 1 year and 3 years (p.a.) at the fund's latest NAV — closer to zero is better."),
          h("li", {}, "Tracking error: how far the fund's daily returns stray from the index's, over 1 and 3 years (annualised) — lower is better."),
          h("li", {}, "Tracking consistency: how steady the rolling 1-year tracking difference has been over the last 12 month-ends; fund quality: AUM."),
          h("li", {}, "Each measure becomes a percentile among the rated funds; a pillar is the average of its measures and the score the weighted average of the pillars. Ranks and quartiles by the E9 rule."),
          h("li", {}, "The Prosperr grade beside each fund comes from the Recommendation Logic, which also judges index funds on how closely they track their index.")),
        h("p", { class: "fsc-note" }, `Fund details (AUM) from PulseDB${d.metadataAsOf ? `, updated ${formatDate(d.metadataAsOf.slice(0, 10))}` : ""}; NAVs from AMFI; index closes from PulseDB. For internal research — not for client distribution.`));
    }
    return h("details", { class: "fsc-card fsc-method" },
      h("summary", {}, h("h3", {}, "How the score is calculated")),
      h("ol", {},
        h("li", {}, "Only funds that meet every condition are rated; the rest are listed as Not rated with the reason — never scored and never recommended."),
        h("li", {}, "Each measure is computed by the calculation engine at the fund's latest NAV: returns (E2), risk on the last 36 monthly returns (E12), drawdown on daily NAVs, calendar years (E3) and quartiles (E9)."),
        h("li", {}, "Every measure is normalised within the category: the fund's percentile among the rated funds (0 = weakest, 100 = strongest; for “lower is better” measures the order is reversed). A measure is used only when at least the minimum number of funds have it."),
        h("li", {}, "A pillar is the average of its measures; the score is the weighted average of the pillars. Funds are ranked by score and placed in quartiles by the E9 rule."),
        h("li", {}, "The Prosperr grade beside each fund comes from the Recommendation Logic (Invest / Hold / Sell engine) on the same daily data; a strong disagreement is flagged.")),
      h("p", { class: "fsc-note" }, `Fund details (AUM) from PulseDB${d.metadataAsOf ? `, updated ${formatDate(d.metadataAsOf.slice(0, 10))}` : ""}; NAVs from AMFI; index closes from PulseDB. ${OWN_INDEX_CATEGORIES.has(category.slug) ? "" : `Benchmark: ${category.benchmark.name}.`} For internal research — not for client distribution.`));
  }

  drawChips();
  load();
  indexCloses().then((closes) => { state.indexCloses = closes; if (isIndex(state.category)) drawChips(); });
  const live = liveBand();
  view.replaceChildren(h("main", { class: "fsc" },
    h("section", { class: "site-band frx-band" },
      live.layer,
      h("div", { class: "site-band-inner live-band-row" },
        h("div", {},
          h("div", { class: "ds-eyebrow" }, "Fund Research"),
          h("h1", {}, "Fund Scorecard"),
          h("p", { class: "frx-band-text" }, "Every fund rated within its SEBI category on returns, risk-adjusted return, benchmark, volatility, downside, consistency and fund quality — normalised, weighted and ranked.")),
        h("div", { class: "live-band-end" }, live.pulse, h("span", { class: "fsc-internal" }, Icon("lock", { size: 14 }), "Internal use only")))),
    live.ticker,
    h("div", { class: "home-container fsc-body" }, chips, head, h("div", { class: "fsc-layout" }, results, side))));
}

// ---------- small pieces ----------
/** One index as a small market tile: name, its last 30 days and its latest move (▲ / ▼ and sign, never colour alone). */
function indexTile(c, on, series, onclick) {
  const move = series ? lastMove(series) : null;
  const up = move ? move.change >= 0 : true;
  const { values } = series ? recentPoints(series, 30) : { values: [] };
  const min = Math.min(...values), span = Math.max(...values) - min || 1;
  const path = values.map((v, i) => `${i ? "L" : "M"}${((i / (values.length - 1)) * 100).toFixed(1)},${(22 - ((v - min) / span) * 20).toFixed(1)}`).join("");
  return h("button", { type: "button", role: "tab", class: `fsc-idx${on ? " is-on" : ""}${up ? " is-up" : " is-down"}`, "aria-selected": String(on), onclick },
    h("b", {}, c.name),
    values.length > 1 ? h("svg", { viewBox: "0 0 100 24", preserveAspectRatio: "none", "aria-hidden": "true" }, h("path", { d: path })) : h("span", { class: "fsc-idx-gap" }),
    h("small", {}, move ? `${up ? "▲ +" : "▼ −"}${Math.abs(move.change * 100).toFixed(2)}%` : " "));
}

/** A category rated by the engine but not switched on yet: no figures shown, nothing loaded. */
function pending(category) {
  return h("section", { class: "fsc-pending", style: { "--accent": `var(--${category.accent})` } },
    h("span", { class: "fsc-pending-icon" }, Icon(category.icon, { size: 30, strokeWidth: 1.6 })),
    h("span", { class: "fsc-pending-badge" }, Icon("refresh", { size: 13 }), "Mapping pending"),
    h("h3", {}, `${category.name} — scorecard coming soon`),
    h("p", {}, "This category's funds and benchmark are being mapped and verified. Its ratings will appear here once the mapping is complete."),
    h("div", { class: "fsc-pending-live" }, h("span", {}, "Available now:"), ...EQUITY_CATEGORIES.filter((c) => SCORECARD_LIVE.has(c.slug)).map((c) => h("b", {}, c.name))));
}

function notice(text) {
  return h("div", { class: "fsc-notice" }, Icon("info", { size: 18 }), h("span", {}, text));
}

function skeleton(category) {
  const bar = (w) => h("span", { class: "frx-sk", style: { width: w } });
  return h("div", { class: "fsc-card frx-skeleton", "aria-busy": "true" },
    h("p", { class: "fsc-sub" }, `Rating ${category.name} funds — loading 12 years of NAVs and computing every measure…`),
    Array.from({ length: 7 }, (_, i) => h("div", { class: "frx-sk-row" }, bar(`${34 + ((i * 9) % 20)}%`), bar("10%"), bar("8%"), bar("14%"))));
}
