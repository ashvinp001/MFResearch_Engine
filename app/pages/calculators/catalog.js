/**
 * The Calculators page's 21 calculators (owner, 2026-12-15), as the owner's calculator workbook defines them: what each
 * asks for (in plain words), its maths (calculation-engine/calculators) and how its answer is shown. Each calculator has
 * its own presentation — growth curves, waterfalls, ladders, timelines, gauges — chosen for the question it answers.
 *
 *   CALCULATORS[k] = { slug, name, group, art, question, intro, inputs, defaults, compute(v), view(r, v), steps, formula, related }
 *   view → { hero: { label, value, sub? }, story, kpis: [{ label, value, sub?, tone? }], panels: [{ title, sub?, body, wide? }], table? }
 */

import { h } from "../../../design-system/components/dom.js";
import * as E from "../../../calculation-engine/calculators/calculators.js";
import { barChart, donut, gauge, hBars, legend, lineChart, splitBar } from "./charts.js";
import { axisMoney, compact, money, pct, words, yrs } from "./inputs.js";

const C = {
  invest: "var(--steel)", gain: "var(--green)", real: "var(--amber)", interest: "var(--red)", principal: "var(--navy)",
  tax: "var(--amber)", prepay: "var(--teal)", alt: "var(--violet)", muted: "var(--grey)", none: "transparent",
};

export const GROUPS = [
  { id: "grow", name: "Grow your wealth", text: "Mutual fund SIPs, lump sums, withdrawals and the true return on your money.", accent: "green" },
  { id: "schemes", name: "Deposits & government schemes", text: "Fixed deposits, recurring deposits and the government-backed savings schemes.", accent: "blue" },
  { id: "plan", name: "Plan your goals", text: "A child's education, a home, retirement or early freedom — what it takes to get there.", accent: "violet" },
  { id: "loans", name: "Loans & EMIs", text: "What a loan really costs, how to repay it faster, and how much you can borrow.", accent: "amber" },
];

// ─── shared bits ────────────────────────────────────────────────────────────────────────────

const money$ = (v) => money(v);
const tipMoney = (v) => money(v);
const fmtAxis = (v, tip) => (tip ? tipMoney(v) : axisMoney(v));
// Years are shown as calendar years, starting this year (owner, 2026-12-15): year 1 = this year.
export const Y0 = new Date().getFullYear();
const cal = (n) => Y0 + n - 1;
const yearX = (rows) => rows.map((r) => String(cal(r.year)));
const yearTip = (k) => `${cal(k + 1)} · year ${k + 1}`;
const yearCell = (y) => `${cal(y.year)}`;
const ageYear = (age, nowAge) => Y0 + (age - nowAge);
const multiple = (a, b) => (b > 0 ? `${(a / b).toFixed(2)}×` : "—");

function table(columns, rows) {
  return {
    columns,
    rows,
    node: () => h("div", { class: "cx-table-wrap" }, h("table", { class: "cx-table" },
      h("thead", {}, h("tr", {}, columns.map((c) => h("th", { class: c.num ? "is-num" : "" }, c.label)))),
      h("tbody", {}, rows.map((row) => h("tr", { class: row.__class ?? "" }, columns.map((c) => h("td", { class: c.num ? "is-num" : "" }, c.value(row)))))))),
  };
}

const note = (text, tone = "info") => h("p", { class: `cx-note is-${tone}` }, text);
const optionCard = (title, value, text, tone) => h("div", { class: `cx-option${tone ? ` is-${tone}` : ""}` }, h("small", {}, title), h("b", {}, value), h("span", {}, text));

// Input shorthands.
const moneyIn = (key, label, hint, min, max) => ({ key, label, hint, kind: "money", min, max });
const pctIn = (key, label, hint, min, max, step = 0.1) => ({ key, label, hint, kind: "pct", min, max, step });
const yearsIn = (key, label, hint, min, max, step = 1, note = (v) => `${Y0} – ${Y0 + v - 1}`) => ({ key, label, hint, kind: "years", min, max, step, note });
const endsIn = (word) => (v) => `${word} ${Y0 + v}`;
const agesNote = (word) => (v, all) => (Number.isFinite(all.age) && v >= all.age ? `${word} ${Y0 + v - all.age}` : "");
const ageIn = (key, label, hint, min, max, note) => ({ key, label, hint, kind: "age", min, max, step: 1, note });
const RETURN_HINT = "A yearly return you expect. Equity funds have averaged about 10–14% over long periods; it is never guaranteed.";
const INFLATION_HINT = "How fast prices rise. India has averaged about 5–6% a year. Used to show the value in today's money.";
const STEP_HINT = "How much you raise the amount every year, e.g. with a salary hike. 0 keeps it the same.";
const TAX_SLABS = [0, 0.05, 0.1, 0.15, 0.2, 0.25, 0.3].map((v) => ({ value: v, label: `${Math.round(v * 100)}%` }));
const COMPOUNDING = [{ value: 1, label: "Yearly" }, { value: 2, label: "Half-yearly" }, { value: 4, label: "Quarterly" }, { value: 12, label: "Monthly" }];

// ─── custom editors (lists of rows) ─────────────────────────────────────────────────────────

function rowsEditor({ value, onChange, columns, blank, addLabel, max = 12, minRows = 1 }) {
  const rows = value.map((r) => ({ ...r }));
  const box = h("div", { class: "cx-rows" });
  const draw = () => {
    box.replaceChildren(
      h("div", { class: "cx-rows-head", style: { "--cols": columns.map((c) => c.width ?? "1fr").join(" ") } }, columns.map((c) => h("span", {}, c.label)), h("span", {})),
      ...rows.map((row, k) => h("div", { class: "cx-rows-row", style: { "--cols": columns.map((c) => c.width ?? "1fr").join(" ") } },
        columns.map((c) => c.input(row[c.key], (v) => { row[c.key] = v; onChange(rows.map((r) => ({ ...r }))); }, row, () => { onChange(rows.map((r) => ({ ...r }))); draw(); })),
        h("button", { type: "button", class: "cx-row-del", "aria-label": "Remove this row", disabled: rows.length <= minRows,
          onclick: () => { rows.splice(k, 1); onChange(rows.map((r) => ({ ...r }))); draw(); } }, "×"))),
      rows.length < max ? h("button", { type: "button", class: "cx-row-add", onclick: () => { rows.push(blank()); onChange(rows.map((r) => ({ ...r }))); draw(); } }, `+ ${addLabel}`) : null);
  };
  draw();
  return box;
}

const numCell = (placeholder, { allowNegative = false } = {}) => (v, set) => {
  const input = h("input", { class: "cx-cell", type: "text", inputmode: "decimal", placeholder, value: v === null || v === undefined || v === "" ? "" : new Intl.NumberFormat("en-IN").format(v) });
  input.addEventListener("input", () => {
    const n = Number(input.value.replace(/[,₹\s]/g, ""));
    const ok = input.value.trim() === "" || (Number.isFinite(n) && (allowNegative || n >= 0));
    input.classList.toggle("is-bad", !ok);
    if (ok) set(input.value.trim() === "" ? null : n);
  });
  input.addEventListener("blur", () => { const n = Number(input.value.replace(/[,₹\s]/g, "")); if (input.value.trim() && Number.isFinite(n)) input.value = new Intl.NumberFormat("en-IN").format(n); });
  return input;
};
const textCell = (placeholder) => (v, set) => { const i = h("input", { class: "cx-cell", type: "text", maxlength: 40, placeholder, value: v ?? "" }); i.addEventListener("input", () => set(i.value)); return i; };
const dateCell = () => (v, set) => { const i = h("input", { class: "cx-cell", type: "date", value: v ?? "" }); i.addEventListener("change", () => set(i.value)); return i; };

// ─── the calculators ────────────────────────────────────────────────────────────────────────

const sipCalc = {
  slug: "sip", name: "SIP Calculator", short: "SIP", group: "grow", art: "steps",
  question: "What will my monthly investments grow into?",
  intro: "Invest monthly and raise it a little every year (a step-up SIP). See the corpus you build and what it's truly worth after inflation.",
  inputs: [
    moneyIn("monthly", "Monthly investment", "The amount you'll invest every month.", 500, 1_000_000),
    pctIn("rate", "Expected return (per year)", RETURN_HINT, 1, 30),
    yearsIn("years", "Investment period", "How many years you'll keep investing.", 1, 40),
    pctIn("stepUp", "Annual step-up", STEP_HINT, 0, 50, 1),
    pctIn("inflation", "Inflation", INFLATION_HINT, 0, 15),
  ],
  defaults: { monthly: 25_000, rate: 0.12, years: 15, stepUp: 0.1, inflation: 0.06 },
  compute: (v) => E.sip(v),
  view: (r, v) => ({
    hero: { label: v.stepUp > 0 ? "Your step-up SIP could grow to" : "Your SIP could grow to", value: compact(r.value), sub: `in ${v.years} years` },
    story: `Investing ${money$(v.monthly)} a month${v.stepUp > 0 ? `, raised ${pct(v.stepUp, 0)} every year,` : ""} for ${v.years} years at ${pct(v.rate, 1)} could grow to ${words(r.value)}. You put in ${words(r.invested)} — the other ${words(r.gain)} is growth. In today's money that is about ${words(r.real)}.`,
    kpis: [
      { label: "You invest", value: compact(r.invested), sub: money$(r.invested) },
      { label: "Your money earns", value: compact(r.gain), sub: "estimated growth", tone: "pos" },
      { label: "In today's money", value: compact(r.real), sub: `after ${pct(v.inflation, 1)} inflation`, tone: "warn" },
      { minor: true, label: "Money multiplied", value: multiple(r.value, r.invested), sub: "value ÷ invested" },
    ],
    panels: [
      { title: "How your money grows", sub: "Your contributions and the growth on top, year by year. Hover to read any year.", wide: true,
        body: [lineChart({ x: yearX(r.yearly), tipTitle: yearTip, format: fmtAxis, ariaLabel: "SIP growth by year", series: [
          { label: "You invested", color: C.invest, values: r.yearly.map((y) => y.invested), fill: true, stack: "a" },
          { label: "Growth", color: C.gain, values: r.yearly.map((y) => y.value - y.invested), fill: true, stack: "a" },
          v.stepUp > 0 ? { label: "Same SIP, no step-up", color: C.alt, values: r.yearly.map((y) => y.levelValue), dashed: true } : null,
          { label: "In today's money", color: C.real, values: r.yearly.map((y) => y.real), dashed: true },
        ].filter(Boolean) }),
        legend([{ label: "You invested", color: C.invest }, { label: "Growth", color: C.gain }, v.stepUp > 0 ? { label: "Same SIP, no step-up", color: C.alt, dashed: true } : null, { label: "In today's money", color: C.real, dashed: true }])] },
      { title: "Your money vs growth", sub: "What the final amount is made of.",
        body: donut({ items: [{ label: "You invested", value: r.invested, color: C.invest }, { label: "Growth", value: r.gain, color: C.gain }], centerValue: compact(r.value), centerLabel: "final value", format: compact }) },
      { title: "Step-up vs same SIP", sub: "What raising your SIP every year adds.",
        body: [hBars({ format: compact, rows: [
          { label: "Same SIP — invested", value: r.levelInvested, color: C.invest },
          { label: "Same SIP — final value", value: r.levelValue, color: C.alt },
          { label: "Step-up — invested", value: r.invested, color: C.invest },
          { label: "Step-up — final value", value: r.value, color: C.gain, strong: true },
        ] }), v.stepUp > 0 ? note(`Raising your SIP by ${pct(v.stepUp, 0)} a year adds ${compact(r.value - r.levelValue)} to the final value.`, "pos") : note("Add a yearly step-up to see how much more it builds.")] },
    ],
    table: table([
      { label: "Year", value: yearCell }, { label: "Monthly SIP", value: (y) => money$(y.monthly), num: true },
      { label: "Invested so far", value: (y) => money$(y.invested), num: true }, { label: "Value", value: (y) => money$(y.value), num: true },
      { label: "In today's money", value: (y) => money$(y.real), num: true },
    ], r.yearly),
  }),
  steps: [
    "Turn the yearly return into a monthly rate: i = return ÷ 12 (12% becomes 1% a month).",
    "Count the months you invest: n = years × 12.",
    "Every monthly amount keeps earning until the end; adding them up gives the level-SIP value. The ×(1+i) is because you invest at the start of each month.",
    "Step-up SIP: each year the monthly amount rises by the step-up %. Each year's 12 instalments are grown to that year-end, then compounded for the remaining years, and summed.",
    "Real value: divide the final corpus by (1+inflation)^years to see it in today's money.",
  ],
  formula: "FV = P × [((1+i)ⁿ − 1) ÷ i] × (1+i)",
  related: ["lumpsum", "goal", "swp"],
};

const lumpCalc = {
  slug: "lumpsum", name: "Lump Sum Calculator", short: "Lump Sum", group: "grow", art: "curve",
  question: "What will a one-time investment grow into?",
  intro: "Invest once and let it compound. Choose how often it compounds, and see the inflation-adjusted value next to the headline number.",
  inputs: [
    moneyIn("amount", "Investment amount", "The amount you invest once, today.", 1_000, 100_000_000),
    pctIn("rate", "Expected return (per year)", RETURN_HINT, 1, 30),
    yearsIn("years", "Period", "How long you stay invested.", 1, 40, 1, endsIn("Till")),
    { key: "perYear", label: "How often it compounds", hint: "Mutual funds grow every day — 'Yearly' is the usual way to compare. Deposits often compound quarterly.", kind: "segment", options: COMPOUNDING },
    pctIn("inflation", "Inflation", INFLATION_HINT, 0, 15),
  ],
  defaults: { amount: 100_000, rate: 0.12, years: 10, perYear: 1, inflation: 0.06 },
  compute: (v) => ({ ...E.lumpSum(v), freq: COMPOUNDING.map((o) => ({ ...o, value: E.lumpSum({ ...v, perYear: o.value }).value, on: o.value === v.perYear })) }),
  view: (r, v) => ({
    hero: { label: "Your investment could grow to", value: compact(r.value), sub: `in ${v.years} years` },
    story: `${money$(v.amount)} invested today at ${pct(v.rate, 1)} a year could become ${words(r.value)} in ${v.years} years — ${multiple(r.value, v.amount)} your money. Prices rise too, so in today's money it would buy what ${words(r.real)} buys now.`,
    kpis: [
      { label: "Your money earns", value: compact(r.gain), sub: "estimated growth", tone: "pos" },
      { label: "True yearly growth", value: pct(r.effective), sub: "effective annual yield" },
      { label: "In today's money", value: compact(r.real), sub: `after ${pct(v.inflation, 1)} inflation`, tone: "warn" },
      { minor: true, label: "Money multiplied", value: multiple(r.value, v.amount) },
    ],
    panels: [
      { title: "The power of compounding", sub: "Growth speeds up the longer you stay — the curve bends upward.", wide: true,
        body: [lineChart({ x: ["Today", ...yearX(r.yearly)], tipTitle: (k) => (k ? `End of ${cal(k)} · year ${k}` : "Today"), format: fmtAxis, ariaLabel: "Lump sum growth", series: [
          { label: "Value", color: C.gain, values: [v.amount, ...r.yearly.map((y) => y.value)], fill: true },
          { label: "In today's money", color: C.real, values: [v.amount, ...r.yearly.map((y) => y.real)], dashed: true },
          { label: "Your money", color: C.invest, values: [v.amount, ...r.yearly.map(() => v.amount)], dashed: true },
        ] }), legend([{ label: "Value", color: C.gain }, { label: "In today's money", color: C.real, dashed: true }, { label: "Your money", color: C.invest, dashed: true }])] },
      { title: "Does compounding frequency matter?", sub: "The same yearly rate, added at different intervals.",
        body: [hBars({ format: compact, max: Math.max(...r.freq.map((f) => f.value)), rows: r.freq.map((f) => ({ label: f.label, value: f.value, color: f.on ? C.gain : C.muted, strong: f.on })) }),
          note(`Monthly instead of yearly adds ${compact(r.freq[3].value - r.freq[0].value)} here.`)] },
      { title: "What the final amount is made of", body: donut({ items: [{ label: "Your money", value: v.amount, color: C.invest }, { label: "Growth", value: r.gain, color: C.gain }], centerValue: compact(r.value), centerLabel: "final value", format: compact }) },
    ],
    table: table([{ label: "Year", value: yearCell }, { label: "Value", value: (y) => money$(y.value), num: true }, { label: "Growth so far", value: (y) => money$(y.value - v.amount), num: true }, { label: "In today's money", value: (y) => money$(y.real), num: true }], r.yearly),
  }),
  steps: [
    "Choose how often interest is added: n times a year (1 yearly, 4 quarterly, 12 monthly).",
    "Each period the money grows by rate ÷ n.",
    "Future value = amount × (1 + rate÷n) raised to (n × years).",
    "Effective yield = (1 + rate÷n)^n − 1 — the true yearly growth after compounding.",
    "Real value = future value ÷ (1+inflation)^years.",
  ],
  formula: "FV = P × (1 + r÷n)^(n×t)",
  related: ["sip", "cagr", "rule72"],
};

const swpCalc = {
  slug: "swp", name: "SWP Calculator", short: "SWP", group: "grow", art: "fall",
  question: "How much income can my savings pay me, and for how long?",
  intro: "Draw a monthly income and raise it each year to beat inflation. See the balance left, how long a level withdrawal lasts, and its real worth.",
  inputs: [
    moneyIn("corpus", "Total investment", "The amount you invest at the start.", 10_000, 500_000_000),
    moneyIn("monthly", "Monthly withdrawal", "The income you take out every month.", 500, 10_000_000),
    pctIn("rate", "Expected return (per year)", "What the remaining money earns. Hybrid and debt funds often aim for 7–10%.", 1, 20),
    yearsIn("years", "Period", "How many years you'll draw the income.", 1, 40),
    pctIn("stepUp", "Annual increase in withdrawal", "Raise the income each year to keep up with rising prices. 0 keeps it the same.", 0, 20, 1),
    pctIn("inflation", "Inflation", INFLATION_HINT, 0, 15),
  ],
  defaults: { corpus: 5_000_000, monthly: 30_000, rate: 0.1, years: 10, stepUp: 0.05, inflation: 0.06 },
  compute: (v) => E.swp(v),
  view: (r, v) => {
    const out = r.runsOutYear !== null;
    return {
      hero: out ? { label: "Your money runs out in", value: `${cal(r.runsOutYear)}`, sub: `year ${r.runsOutYear} — lower the withdrawal or its yearly increase`, tone: "neg" }
        : { label: `Balance left after ${v.years} years`, value: compact(r.balance), sub: `after drawing ${compact(r.withdrawn)}` },
      story: out
        ? `Drawing ${money$(v.monthly)} a month${v.stepUp > 0 ? `, raised ${pct(v.stepUp, 0)} a year,` : ""} from ${words(v.corpus)} empties the account in ${cal(r.runsOutYear)} (year ${r.runsOutYear}). A smaller withdrawal or a slower increase makes it last.`
        : `From ${words(v.corpus)} you can draw ${money$(v.monthly)} a month${v.stepUp > 0 ? `, rising ${pct(v.stepUp, 0)} a year,` : ""} for ${v.years} years — ${words(r.withdrawn)} in all — and still have ${words(r.balance)} left (${words(r.real)} in today's money).`,
      kpis: [
        { label: "Total income drawn", value: compact(r.withdrawn), sub: `over ${v.years} years` },
        { label: "A level withdrawal lasts", value: Number.isFinite(r.lastsYears) ? yrs(r.lastsYears) : "For ever", sub: Number.isFinite(r.lastsYears) ? "without yearly increases" : "the returns cover it", tone: Number.isFinite(r.lastsYears) ? "warn" : "pos" },
        { label: "Balance in today's money", value: out ? "₹0" : compact(r.real), tone: "warn" },
        { minor: true, label: "Final month's income", value: money$(r.yearly.at(-1)?.monthly ?? v.monthly), sub: `year ${v.years}` },
      ],
      panels: [
        { title: "Income out, balance left", sub: "Bars: the income you draw each year. Line: what stays invested.", wide: true,
          body: [barChart({ x: yearX(r.yearly), tipTitle: yearTip, format: fmtAxis, ariaLabel: "Withdrawals and balance",
            series: [{ label: "Income drawn", color: C.real, values: r.yearly.map((y) => y.withdrawn) }],
            line: { label: "Balance left", color: C.principal, values: r.yearly.map((y) => y.balance) } }),
          legend([{ label: "Income drawn in the year", color: C.real }, { label: "Balance left", color: C.principal, line: true }])] },
        { title: "Is it sustainable?", sub: "Balance left compared with what you started with.",
          body: [gauge({ ratio: out ? 0 : r.balance / v.corpus, value: out ? "0%" : `${Math.round((r.balance / v.corpus) * 100)}%`, label: "of your starting amount remains", tone: out ? C.interest : r.balance >= v.corpus ? C.gain : C.real }),
            note(out ? "The withdrawals are larger than the money can support." : r.balance >= v.corpus ? "Your returns more than pay for the income — the money keeps growing." : "The income is eating slowly into your capital.", out ? "neg" : r.balance >= v.corpus ? "pos" : "warn")] },
      ],
      table: table([{ label: "Year", value: yearCell }, { label: "Monthly income", value: (y) => money$(y.monthly), num: true }, { label: "Drawn in year", value: (y) => money$(y.withdrawn), num: true }, { label: "Balance left", value: (y) => money$(y.balance), num: true }, { label: "In today's money", value: (y) => money$(y.real), num: true }], r.yearly),
    };
  },
  steps: [
    "Monthly rate i = return ÷ 12; months n = years × 12.",
    "Each month the balance first earns return, then the withdrawal is taken out.",
    "Balance left = investment × (1+i)ⁿ − the withdrawals grown at the return rate.",
    "Step-up: the withdrawal rises by the step-up % every year.",
    "'Lasts' (level withdrawal): if the monthly withdrawal is below what the corpus earns in a month, it never runs out; otherwise the formula gives the months to zero.",
    "Real value = balance ÷ (1+inflation)^years.",
  ],
  formula: "Balance = A × (1+i)ⁿ − W × [((1+i)ⁿ − 1) ÷ i]",
  related: ["retirement", "lumpsum", "fire"],
};

const cagrCalc = {
  slug: "cagr", name: "CAGR Calculator", short: "CAGR", group: "grow", art: "line",
  question: "What was the true yearly growth of an investment?",
  intro: "The true yearly growth rate of an investment — then project it forward, and compare several investments side by side on the same yardstick.",
  inputs: [
    moneyIn("initial", "Starting value", "What the investment was worth at the start.", 1, 1_000_000_000),
    moneyIn("final", "Final value", "What it is worth now (or at the end).", 1, 10_000_000_000),
    yearsIn("years", "Duration", "Years between the two values.", 1, 50, 1, (v) => `${Y0 - v} → ${Y0}`),
    yearsIn("projectYears", "Project forward", "See where it could be if it keeps growing at the same rate.", 0, 30, 1, (v) => (v ? `To ${Y0 + v}` : "")),
    { key: "compare", label: "Compare investments", hint: "Add others to rank them by their yearly growth.", kind: "custom",
      render: (value, set) => rowsEditor({ value, onChange: set, addLabel: "Add an investment", max: 8, minRows: 0, blank: () => ({ name: "", begin: null, end: null, years: 5 }),
        columns: [{ key: "name", label: "Name", width: "1.3fr", input: textCell("e.g. Fund A") }, { key: "begin", label: "Start ₹", input: numCell("1,00,000") }, { key: "end", label: "End ₹", input: numCell("2,00,000") }, { key: "years", label: "Yrs", width: ".55fr", input: numCell("5") }] }) },
  ],
  defaults: { initial: 100_000, final: 200_000, years: 5, projectYears: 5, compare: [
    { name: "Investment A", begin: 100_000, end: 200_000, years: 5 }, { name: "Investment B", begin: 50_000, end: 125_000, years: 5 },
    { name: "Investment C", begin: 200_000, end: 260_000, years: 5 }, { name: "Investment D", begin: 100_000, end: 180_000, years: 5 }] },
  compute: (v) => E.cagr(v),
  view: (r, v) => ({
    hero: { label: "Yearly growth (CAGR)", value: pct(r.cagr), sub: `over ${v.years} years` },
    story: `Going from ${words(v.initial)} to ${words(v.final)} in ${v.years} years is the same as growing a steady ${pct(r.cagr)} every year. ${v.projectYears ? `At that pace it would reach ${words(r.projected)} in another ${v.projectYears} years.` : ""}`,
    kpis: [
      { label: "Total (absolute) return", value: pct(r.absolute), sub: "ignores how long it took" },
      { label: "Money multiplied", value: multiple(v.final, v.initial) },
      { label: `Projected in ${v.projectYears} more yrs`, value: compact(r.projected), sub: "at the same CAGR", tone: "pos" },
    ],
    panels: [
      { title: "The smooth path to your final value", sub: "CAGR draws one steady curve through the start and end — dashed: the projection.", wide: true,
        body: [lineChart({ x: r.path.map((p) => String(Y0 - v.years + p.year)), tipTitle: (k) => `${Y0 - v.years + r.path[k].year}${r.path[k].year === v.years ? " · today" : r.path[k].year > v.years ? " · projected" : ""}`, format: fmtAxis, ariaLabel: "CAGR path",
          markers: v.projectYears ? [{ at: v.years, label: "Today" }] : [],
          series: [
            { label: "Actual (smoothed)", color: C.gain, values: r.path.map((p) => (p.phase === "past" ? p.value : null)), fill: true },
            { label: "Projected", color: C.alt, values: r.path.map((p, k) => (p.phase === "future" || k === v.years ? p.value : null)), dashed: true },
          ] }), legend([{ label: "Actual (smoothed)", color: C.gain }, { label: "Projected", color: C.alt, dashed: true }])] },
      { title: "Compare investments", sub: "Ranked by CAGR — the fair way to compare different amounts and periods.", wide: true,
        body: r.ranked.length ? hBars({ format: pct, rows: r.ranked.map((row, k) => ({ label: `${k + 1}. ${row.name || `Investment ${row.key + 1}`}`, sub: `${compact(row.begin)} → ${compact(row.end)} in ${row.years} yrs · ${pct(row.absolute, 0)} total`, value: row.cagr, color: k === 0 ? C.gain : C.invest, strong: k === 0 })) })
          : note("Add investments on the left to compare them.") },
    ],
  }),
  steps: [
    "Divide the final value by the initial value to get the growth multiple.",
    "Take the (1 ÷ years) root so the growth is spread evenly across the years.",
    "Subtract 1 to get the yearly rate: CAGR = (Final ÷ Initial)^(1÷years) − 1.",
    "Absolute return = Final ÷ Initial − 1 (ignores how long it took).",
    "Project forward: Final × (1 + CAGR) raised to the future years.",
  ],
  formula: "CAGR = (Final ÷ Initial)^(1÷years) − 1",
  related: ["xirr", "lumpsum", "rule72"],
};

const xirrCalc = {
  slug: "xirr", name: "XIRR Calculator", short: "XIRR", group: "grow", art: "flows",
  question: "What is my real return when money went in and out on different dates?",
  intro: "The real return when money moves in and out on different dates. Test it against a hurdle rate to see if the investment actually cleared your bar.",
  inputs: [
    { key: "flows", label: "Your cash flows", hint: "Money you put in is negative (−), money you got back or the value today is positive (+).", kind: "custom",
      render: (value, set) => rowsEditor({ value, onChange: set, addLabel: "Add a cash flow", max: 40, minRows: 2, blank: () => ({ date: "", amount: null }),
        columns: [{ key: "date", label: "Date", width: "1.15fr", input: dateCell() }, { key: "amount", label: "Amount ₹ (− in / + out)", width: "1.2fr", input: numCell("-50,000", { allowNegative: true }) }] }) },
    pctIn("hurdle", "Your hurdle rate", "The return you wanted to beat — e.g. an FD rate or a benchmark.", 0, 30),
  ],
  defaults: { hurdle: 0.1, flows: [
    { date: "2021-04-01", amount: -100_000 }, { date: "2021-10-01", amount: -50_000 }, { date: "2022-06-01", amount: -50_000 },
    { date: "2023-04-01", amount: -25_000 }, { date: "2024-04-01", amount: -25_000 }, { date: "2025-04-01", amount: 350_000 }] },
  compute: (v) => E.xirrCalc(v),
  view: (r, v) => {
    const ok = r.xirr !== null;
    const beat = ok && r.hurdleNpv >= 0;
    const date = (iso) => new Date(`${iso}T00:00:00`).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
    return {
      hero: ok ? { label: "Your real yearly return (XIRR)", value: pct(r.xirr), sub: beat ? `beats your ${pct(v.hurdle, 1)} hurdle` : `below your ${pct(v.hurdle, 1)} hurdle`, tone: beat ? "pos" : "neg" }
        : { label: "XIRR", value: "—", sub: "add at least one money-in (−) and one money-out (+) flow" },
      story: ok ? `You put in ${words(r.invested)} and got back ${words(r.received)}. Allowing for when each amount moved, that is a ${pct(r.xirr)} yearly return — ${beat ? `ahead of your ${pct(v.hurdle, 1)} bar, adding ${words(r.hurdleNpv)} in value at the first date` : `short of your ${pct(v.hurdle, 1)} bar by ${words(-r.hurdleNpv)} in value at the first date`}.` : "Enter the dates and amounts of your investments and of what you received back (or the value today).",
      kpis: [
        { label: "Total invested", value: compact(r.invested) },
        { label: "Total received", value: compact(r.received) },
        { label: "Net gain", value: compact(r.net), tone: r.net >= 0 ? "pos" : "neg" },
        { minor: true, label: "Absolute return", value: pct(r.absolute), sub: "ignores timing" },
      ],
      panels: [
        { title: "Your money, in and out", sub: "Below the line: money invested. Above: money received.", wide: true,
          body: [barChart({ x: r.flows.map((f) => f.date.slice(0, 7)), tipTitle: (k) => date(r.flows[k].date), format: fmtAxis, ariaLabel: "Cash flows",
            series: [{ label: "Invested", color: C.interest, values: r.flows.map((f) => (f.amount < 0 ? f.amount : 0)) }, { label: "Received", color: C.gain, values: r.flows.map((f) => (f.amount > 0 ? f.amount : 0)) }] }),
          legend([{ label: "Invested (−)", color: C.interest }, { label: "Received (+)", color: C.gain }])] },
        { title: "Did it clear your hurdle?", sub: `XIRR against your ${pct(v.hurdle, 1)} bar.`,
          body: ok ? [gauge({ ratio: Math.max(0, Math.min(1, r.xirr / Math.max(v.hurdle * 2, 0.01))), value: pct(r.xirr, 1), label: `the middle of the arc is your ${pct(v.hurdle, 1)} hurdle`, tone: beat ? C.gain : C.interest }),
            note(beat ? `Value added vs hurdle: ${money$(r.hurdleNpv)} (today's value at the first date).` : `Shortfall vs hurdle: ${money$(-r.hurdleNpv)} (value at the first date).`, beat ? "pos" : "neg")] : note("Not enough cash flows yet.") },
      ],
    };
  },
  steps: [
    "List every cash flow with its date — money invested is negative, money received is positive.",
    "XIRR finds the one yearly rate at which all those dated flows discount back to net zero today.",
    "That rate is your true annualised return, accounting for the exact timing of each flow.",
    "Hurdle test: discount the same flows at your hurdle rate — a positive figure means the investment beat the hurdle, negative means it fell short.",
  ],
  formula: "Rate where Σ cashflow ÷ (1+rate)^(days÷365) = 0",
  related: ["cagr", "sip", "lumpsum"],
};

const rule72Calc = {
  slug: "rule72", name: "Rule of 72", short: "Rule of 72", group: "grow", art: "ladder",
  question: "How long will my money take to double, triple or quadruple?",
  intro: "Quick mental maths for how long money takes to grow. 72 doubles it, 114 triples it, 144 quadruples it — shown next to the exact figures.",
  inputs: [
    pctIn("rate", "Expected return (per year)", "Try an FD rate (≈7%) and an equity fund return (≈12%) to see the difference.", 1, 40),
    moneyIn("amount", "Starting amount (optional)", "Makes the ladder concrete in rupees.", 1_000, 100_000_000),
  ],
  defaults: { rate: 0.08, amount: 100_000 },
  compute: (v) => ({ ...E.ruleOf72(v), years: Math.min(60, Math.max(5, Math.ceil(Math.log(4.4) / Math.log(1 + v.rate)))) }),
  view: (r, v) => {
    const xs = Array.from({ length: r.years + 1 }, (_, y) => y);
    const near = E.RULE_TABLE_RATES.reduce((a, b) => (Math.abs(b - v.rate) < Math.abs(a - v.rate) ? b : a));
    const tile = (times, rule, exact, ruleName) => h("div", { class: "cx-ladder-step" },
      h("span", { class: "cx-ladder-x" }, `${times}×`), h("b", {}, `${exact.toFixed(1)} yrs`),
      h("small", {}, `${ruleName}: ${rule.toFixed(1)} yrs`), h("em", {}, compact(v.amount * times)));
    return {
      hero: { label: "Your money doubles in about", value: `${r.doubleExact.toFixed(1)} years`, sub: `Rule of 72 says ${r.double.toFixed(1)}` },
      story: `At ${pct(v.rate, 1)} a year, ${words(v.amount)} becomes ${words(v.amount * 2)} in about ${r.doubleExact.toFixed(1)} years, ${words(v.amount * 3)} in ${r.tripleExact.toFixed(1)} years and ${words(v.amount * 4)} in ${r.quadrupleExact.toFixed(1)} years.`,
      kpis: [],
      panels: [
        { title: "The doubling ladder", sub: "Each step up takes the same number of years.", wide: true,
          body: [h("div", { class: "cx-ladder" }, tile(2, r.double, r.doubleExact, "Rule of 72"), tile(3, r.triple, r.tripleExact, "Rule of 114"), tile(4, r.quadruple, r.quadrupleExact, "Rule of 144")),
            lineChart({ x: xs.map((y) => String(Y0 + y)), tipTitle: (k) => (k ? `${Y0 + k} · after ${k} yr${k === 1 ? "" : "s"}` : `${Y0} · today`), format: fmtAxis, height: 230, ariaLabel: "Money over time",
              markers: [{ at: Math.min(r.doubleExact, r.years), label: "2×" }, { at: Math.min(r.tripleExact, r.years), label: "3×" }, { at: Math.min(r.quadrupleExact, r.years), label: "4×" }],
              series: [{ label: "Value", color: C.gain, values: xs.map((y) => v.amount * (1 + v.rate) ** y), fill: true }] })] },
        { title: "Quick reference", sub: "Years to grow at common rates — your nearest rate is highlighted.", wide: true,
          body: table([{ label: "Return", value: (x) => pct(x.rate, 0) }, { label: "Double (72)", value: (x) => x.double.toFixed(1), num: true }, { label: "Double (exact)", value: (x) => x.doubleExact.toFixed(1), num: true }, { label: "Triple (114)", value: (x) => x.triple.toFixed(1), num: true }, { label: "Quadruple (144)", value: (x) => x.quadruple.toFixed(1), num: true }],
            r.table.map((x) => ({ ...x, __class: x.rate === near ? "is-hl" : "" }))).node() },
      ],
    };
  },
  steps: ["Years to double ≈ 72 ÷ return %.", "Years to triple ≈ 114 ÷ return %.", "Years to quadruple ≈ 144 ÷ return %.", "These are quick approximations; the exact figure uses ln(2) ÷ ln(1+rate), shown alongside."],
  formula: "Years to double ≈ 72 ÷ rate(%)",
  related: ["lumpsum", "cagr", "fd"],
};

// ─── deposits & schemes ─────────────────────────────────────────────────────────────────────

const fdCalc = {
  slug: "fd", name: "Fixed Deposit (FD)", short: "FD", group: "schemes", art: "waterfall",
  question: "What will my FD give me — after tax and inflation?",
  intro: "An FD's headline rate isn't what you keep. See maturity, the effective yield, your post-tax return and what it's worth after inflation.",
  inputs: [
    moneyIn("amount", "Deposit amount", "The amount you put in the FD.", 1_000, 500_000_000),
    pctIn("rate", "Interest rate (per year)", "The bank's FD rate — usually 6–8% for 1–5 years.", 1, 15, 0.05),
    yearsIn("years", "Tenure", "How long the deposit runs.", 1, 20, 1, endsIn("Matures")),
    { key: "perYear", label: "Interest added", hint: "Most banks add FD interest every quarter.", kind: "segment", options: COMPOUNDING },
    { key: "taxSlab", label: "Your income-tax slab", hint: "FD interest is added to your income and taxed at your slab.", kind: "segment", options: TAX_SLABS },
    pctIn("inflation", "Inflation", INFLATION_HINT, 0, 15),
  ],
  defaults: { amount: 1_000_000, rate: 0.07, years: 5, perYear: 4, taxSlab: 0.3, inflation: 0.06 },
  compute: (v) => E.fd(v),
  view: (r, v) => {
    const lost = r.postTax - r.realPostTax;
    const steps = [
      { label: "Deposit", value: v.amount, base: 0, color: C.invest },
      { label: "+ Interest", value: r.interest, base: v.amount, color: C.gain },
      { label: "− Tax", value: -r.tax, base: r.maturity, color: C.tax },
      { label: "= After tax", value: r.postTax, base: 0, color: C.principal },
      { label: "− Inflation", value: -lost, base: r.postTax, color: C.muted },
      { label: "= Real value", value: r.realPostTax, base: 0, color: r.realPostTax >= v.amount ? C.gain : C.interest },
    ];
    return {
      hero: { label: "Your FD matures at", value: compact(r.maturity), sub: `you keep ${compact(r.postTax)} after tax` },
      story: `${words(v.amount)} at ${pct(v.rate, 2)} for ${v.years} years grows to ${words(r.maturity)}. After ${pct(v.taxSlab, 0)} tax on the interest you keep ${words(r.postTax)} — a ${pct(r.postTaxYield)} yearly return. ${r.postTaxYield < v.inflation ? `That is below ${pct(v.inflation, 1)} inflation, so in today's money it is worth ${words(r.realPostTax)} — less than you put in.` : `After ${pct(v.inflation, 1)} inflation it is worth ${words(r.realPostTax)} in today's money.`}`,
      kpis: [
        { label: "Interest earned", value: compact(r.interest), tone: "pos" },
        { minor: true, label: "Effective yield", value: pct(r.effective), sub: "with compounding" },
        { label: "Post-tax yield", value: pct(r.postTaxYield), sub: "what you really earn", tone: r.postTaxYield < v.inflation ? "neg" : "pos" },
        { label: "Tax on interest", value: compact(r.tax), tone: "warn" },
      ],
      panels: [
        { title: "What you really keep", sub: "From the deposit to its real value — step by step.", wide: true,
          body: [barChart({ x: steps.map((s) => s.label), tipTitle: (k) => steps[k].label.replace(/^[+−=] /, ""), format: fmtAxis, height: 260, ariaLabel: "FD waterfall",
            series: [
              { label: "base", color: C.none, noTip: true, values: steps.map((s) => (s.value < 0 ? s.base + s.value : s.base)) },
              ...steps.map((s, k) => ({ label: s.label.replace(/^[+−=] /, ""), color: s.color, values: steps.map((_, j) => (j === k ? Math.abs(s.value) : 0)) })),
            ] })] },
        { title: "Balance year by year", sub: "Interest earns interest — each year's slice is a bit bigger.",
          body: barChart({ x: yearX(r.yearly), tipTitle: yearTip, format: fmtAxis, height: 230, ariaLabel: "FD balance",
            series: [{ label: "Deposit", color: C.invest, values: r.yearly.map(() => v.amount) }, { label: "Interest so far", color: C.gain, values: r.yearly.map((y) => y.closing - v.amount) }] }) },
        { title: "Prefer a regular income?", sub: "A non-cumulative FD pays the interest out instead.",
          body: h("div", { class: "cx-options" }, optionCard("Every quarter", money$(r.quarterlyPayout), "paid to your bank account"), optionCard("Every year", money$(r.annualIncome), "total interest income")) },
      ],
      table: table([{ label: "Year", value: yearCell }, { label: "Opening", value: (y) => money$(y.opening), num: true }, { label: "Interest", value: (y) => money$(y.interest), num: true }, { label: "Closing", value: (y) => money$(y.closing), num: true }], r.yearly),
    };
  },
  steps: [
    "FD interest is usually added every quarter, so n = 4 and the quarterly rate = rate ÷ 4.",
    "Maturity = deposit × (1 + rate÷n) raised to (n × years).",
    "Interest earned = maturity − deposit.",
    "Interest is taxable: post-tax maturity = deposit + interest × (1 − tax slab).",
    "Real value = post-tax maturity ÷ (1+inflation)^years.",
    "Non-cumulative instead pays interest out: quarterly payout = deposit × rate ÷ 4.",
  ],
  formula: "Maturity = P × (1 + r÷n)^(n×t)",
  related: ["rd", "lumpsum", "ppf"],
};

const rdCalc = {
  slug: "rd", name: "Recurring Deposit (RD)", short: "RD", group: "schemes", art: "bars",
  question: "What will my monthly bank deposit add up to?",
  intro: "Save a fixed amount every month in a bank RD. Interest is compounded quarterly, so the maturity is a little more than simple interest would give.",
  inputs: [
    moneyIn("monthly", "Monthly deposit", "The amount you deposit every month.", 100, 1_000_000),
    pctIn("rate", "Interest rate (per year)", "The bank's RD rate — usually close to its FD rate.", 1, 15, 0.05),
    yearsIn("years", "Tenure", "How long you keep depositing.", 1, 10, 1, endsIn("Matures")),
  ],
  defaults: { monthly: 5_000, rate: 0.068, years: 5 },
  compute: (v) => E.rd(v),
  view: (r, v) => ({
    hero: { label: "Your RD matures at", value: compact(r.maturity), sub: `after ${v.years * 12} deposits` },
    story: `Depositing ${money$(v.monthly)} every month for ${v.years} years puts in ${words(r.deposited)}. With ${pct(v.rate, 2)} interest added each quarter, you receive ${words(r.maturity)} — ${words(r.interest)} of it is interest.`,
    kpis: [{ label: "You deposit", value: compact(r.deposited) }, { label: "Interest earned", value: compact(r.interest), tone: "pos" }, { label: "Interest as % of deposits", value: pct(r.interest / r.deposited, 1) }],
    panels: [
      { title: "Your deposits and the interest on top", sub: "Year by year.", wide: true,
        body: [barChart({ x: yearX(r.yearly), tipTitle: yearTip, format: fmtAxis, ariaLabel: "RD growth",
          series: [{ label: "Deposited", color: C.invest, values: r.yearly.map((y) => y.deposited) }, { label: "Interest", color: C.gain, values: r.yearly.map((y) => y.value - y.deposited) }] }),
        legend([{ label: "Deposited", color: C.invest }, { label: "Interest", color: C.gain }])] },
      { title: "What the maturity is made of", body: donut({ items: [{ label: "Deposited", value: r.deposited, color: C.invest }, { label: "Interest", value: r.interest, color: C.gain }], centerValue: compact(r.maturity), centerLabel: "maturity", format: compact }) },
    ],
    table: table([{ label: "Year", value: yearCell }, { label: "Deposited so far", value: (y) => money$(y.deposited), num: true }, { label: "Value", value: (y) => money$(y.value), num: true }, { label: "Interest so far", value: (y) => money$(y.value - y.deposited), num: true }], r.yearly),
  }),
  steps: [
    "Banks compound RD interest every quarter, so the quarterly rate = yearly rate ÷ 4.",
    "Each monthly deposit earns interest for the number of quarters left until maturity.",
    "Adding every deposit's matured value gives the total — the formula below is the shortcut for that sum.",
    "Interest earned = maturity − total deposited.",
  ],
  formula: "Maturity = R × [(1+i)^(n÷3) − 1] ÷ [1 − (1+i)^(−1÷3)], i = rate÷4, n = months",
  related: ["fd", "sip", "ppf"],
};

const ppfCalc = {
  slug: "ppf", name: "PPF Calculator", short: "PPF", group: "schemes", art: "bars",
  question: "What will my Public Provident Fund be worth at maturity?",
  intro: "A government-backed, tax-free savings scheme with a 15-year lock-in. You deposit once a year and interest compounds annually.",
  inputs: [
    moneyIn("yearly", "Yearly deposit", "Up to ₹1,50,000 a year (the PPF limit). Deposit by 5 April to earn the full year's interest.", 500, 150_000),
    pctIn("rate", "Interest rate (per year)", "Set by the government every quarter — 7.1% for some years now.", 1, 12, 0.05),
    yearsIn("years", "Tenure", "15 years, extendable in blocks of 5.", 15, 50, 5, endsIn("Matures")),
  ],
  defaults: { yearly: 150_000, rate: 0.071, years: 15 },
  compute: (v) => E.ppf(v),
  view: (r, v) => ({
    hero: { label: "Your PPF matures at", value: compact(r.maturity), sub: "fully tax-free" },
    story: `Depositing ${money$(v.yearly)} every year for ${v.years} years puts in ${words(r.deposited)}. At ${pct(v.rate, 2)} it grows to ${words(r.maturity)} — and the ${words(r.interest)} of interest is completely tax-free.`,
    kpis: [{ label: "You deposit", value: compact(r.deposited) }, { label: "Tax-free interest", value: compact(r.interest), tone: "pos" }, { label: "Money multiplied", value: multiple(r.maturity, r.deposited) }],
    panels: [
      { title: "Your PPF balance, year by year", sub: "In the later years the interest grows bigger than your deposits.", wide: true,
        body: [barChart({ x: yearX(r.yearly), tipTitle: yearTip, format: fmtAxis, ariaLabel: "PPF balance",
          series: [{ label: "Deposited", color: C.invest, values: r.yearly.map((y) => y.deposited) }, { label: "Interest", color: C.gain, values: r.yearly.map((y) => y.balance - y.deposited) }] }),
        legend([{ label: "Deposited", color: C.invest }, { label: "Interest (tax-free)", color: C.gain }])] },
      { title: "What the maturity is made of", body: [donut({ items: [{ label: "Deposited", value: r.deposited, color: C.invest }, { label: "Tax-free interest", value: r.interest, color: C.gain }], centerValue: compact(r.maturity), centerLabel: "maturity", format: compact }),
        note("PPF is EEE: your deposit qualifies under Section 80C (old regime), and the interest and maturity are tax-free.", "pos")] },
    ],
    table: table([{ label: "Year", value: yearCell }, { label: "Deposit", value: (y) => money$(y.deposit), num: true }, { label: "Interest", value: (y) => money$(y.interest), num: true }, { label: "Balance", value: (y) => money$(y.balance), num: true }], r.yearly),
  }),
  steps: [
    "You deposit the same amount once a year; interest is added once a year.",
    "Each year's deposit keeps earning until the end, so early deposits grow the most.",
    "Maturity adds up all 15 (or more) deposits with their compound interest. The ×(1+rate) assumes you deposit at the start of the year (by 5th April).",
    "Interest earned = maturity − total deposited, and it is fully tax-free.",
    "Note: the yearly deposit limit is ₹1,50,000.",
  ],
  formula: "Maturity = P × [((1+r)ⁿ − 1) ÷ r] × (1+r)",
  related: ["ssy", "epf", "fd"],
};

const epfCalc = {
  slug: "epf", name: "EPF Calculator", short: "EPF", group: "schemes", art: "area",
  question: "How big will my provident fund be when I retire?",
  intro: "Every month you and your employer put a slice of your basic salary into EPF. With yearly raises and compounding, it becomes a large retirement corpus.",
  inputs: [
    moneyIn("basic", "Monthly Basic + DA", "Your basic salary plus dearness allowance (see your payslip).", 1_000, 2_000_000),
    pctIn("yourPct", "Your contribution", "Usually 12% of Basic + DA.", 0, 30, 0.5),
    pctIn("employerPct", "Employer's EPF share", "Of the employer's 12%, 3.67% goes to EPF (8.33% goes to the pension scheme, EPS).", 0, 12, 0.01),
    pctIn("salaryGrowth", "Yearly salary growth", "Your average yearly raise.", 0, 20, 0.5),
    pctIn("rate", "EPF interest rate", "Declared every year — 8.25% recently.", 1, 12, 0.05),
    moneyIn("balance", "Current EPF balance", "What is in your EPF today (see your passbook). 0 if you are just starting.", 0, 100_000_000),
    yearsIn("years", "Years to retirement", "Years left until you retire.", 1, 40, 1, endsIn("Retire in")),
  ],
  defaults: { basic: 50_000, yourPct: 0.12, employerPct: 0.0367, salaryGrowth: 0.05, rate: 0.0825, balance: 200_000, years: 25 },
  compute: (v) => E.epf(v),
  view: (r, v) => ({
    hero: { label: "Your EPF at retirement", value: compact(r.corpus), sub: `in ${v.years} years` },
    story: `You and your employer put in ${money$(r.monthlyContribution)} a month now, rising with your salary. Over ${v.years} years that is ${words(r.yourTotal + r.employerTotal)} of contributions; with ${pct(v.rate, 2)} interest your EPF could reach ${words(r.corpus)}.`,
    kpis: [
      { label: "Monthly contribution now", value: money$(r.monthlyContribution), sub: "you + employer" },
      { label: "Your contributions", value: compact(r.yourTotal) },
      { minor: true, label: "Employer's contributions", value: compact(r.employerTotal) },
      { label: "Interest earned", value: compact(r.interest), tone: "pos" },
    ],
    panels: [
      { title: "Your EPF balance as you work", sub: "Contributions rise with your salary; interest compounds every month.", wide: true,
        body: [lineChart({ x: ["Now", ...yearX(r.yearly)], tipTitle: (k) => (k ? `End of ${cal(k)} · year ${k}` : "Now"), format: fmtAxis, ariaLabel: "EPF balance", series: [
          { label: "Contributions + opening balance", color: C.invest, values: [v.balance, ...r.yearly.map((y) => v.balance + y.you + y.employer)], fill: true, stack: "a" },
          { label: "Interest", color: C.gain, values: [0, ...r.yearly.map((y) => y.balance - v.balance - y.you - y.employer)], fill: true, stack: "a" },
        ] }), legend([{ label: "Contributions + opening balance", color: C.invest }, { label: "Interest", color: C.gain }])] },
      { title: "Where the corpus comes from", body: donut({ format: compact, centerValue: compact(r.corpus), centerLabel: "at retirement", items: [
        { label: "Your share", value: r.yourTotal, color: C.principal }, { label: "Employer's share", value: r.employerTotal, color: C.invest },
        { label: "Today's balance", value: v.balance, color: C.alt }, { label: "Interest", value: r.interest, color: C.gain }] }) },
    ],
    table: table([{ label: "Year", value: yearCell }, { label: "Contribution in year", value: (y) => money$(y.contribution), num: true }, { label: "Balance", value: (y) => money$(y.balance), num: true }], r.yearly),
  }),
  steps: [
    "Each month you add your % of Basic+DA and your employer adds its EPF %.",
    "Your salary (and so your contribution) rises by the growth % every year.",
    "Everything earns the EPF interest rate, compounded monthly.",
    "Corpus = your current balance grown forward + all future contributions grown forward.",
  ],
  formula: "Corpus = Balance × R^Y + A12 × C × R^(Y−1) × S",
  related: ["nps", "retirement", "ppf"],
};

const npsCalc = {
  slug: "nps", name: "NPS Calculator", short: "NPS", group: "schemes", art: "split",
  question: "What pension and lump sum will NPS give me?",
  intro: "Invest monthly till 60. At retirement part of the corpus is taken as a tax-free lump sum and the rest buys a pension for life.",
  inputs: [
    ageIn("age", "Your age now", "Your current age.", 18, 70),
    ageIn("retireAge", "Retirement age", "NPS normally matures at 60.", 40, 75, agesNote("In")),
    moneyIn("monthly", "Monthly contribution", "The amount you put into NPS each month.", 500, 1_000_000),
    pctIn("rate", "Expected return (per year)", "NPS equity-heavy mixes have given about 9–12% over long periods; not guaranteed.", 1, 15),
    pctIn("stepUp", "Annual step-up", STEP_HINT, 0, 30, 1),
    pctIn("annuityShare", "Share used for pension (annuity)", "At least 40% of the corpus must buy an annuity; up to 60% can be taken out tax-free.", 40, 100, 5),
    pctIn("annuityRate", "Annuity (pension) rate", "What insurers pay on the annuity amount — about 6–7% a year now.", 3, 10),
  ],
  defaults: { age: 30, retireAge: 60, monthly: 10_000, rate: 0.1, stepUp: 0.1, annuityShare: 0.4, annuityRate: 0.06 },
  compute: (v) => E.nps(v),
  view: (r, v) => ({
    hero: { label: "Your monthly pension", value: money$(r.pension), sub: `for life, from age ${v.retireAge}` },
    story: r.years ? `Investing ${money$(v.monthly)} a month${v.stepUp > 0 ? `, raised ${pct(v.stepUp, 0)} a year,` : ""} from age ${v.age} to ${v.retireAge} could build ${words(r.corpus)}. You take ${words(r.lumpSum)} as a tax-free lump sum; the other ${words(r.annuity)} buys a pension of ${money$(r.pension)} a month.` : "Your retirement age must be after your current age.",
    kpis: [
      { label: "Corpus at retirement", value: compact(r.corpus), tone: "pos" },
      { label: "Lump sum (tax-free)", value: compact(r.lumpSum) },
      { label: "Buys your pension", value: compact(r.annuity) },
      { minor: true, label: "You invest in all", value: compact(r.invested) },
    ],
    panels: [
      { title: "Your NPS corpus, year by year", sub: "What you put in and what it grows to.", wide: true,
        body: [lineChart({ x: r.yearly.map((y) => String(cal(y.year))), tipTitle: (k) => `${cal(r.yearly[k].year)} · age ${r.yearly[k].age}`, format: fmtAxis, ariaLabel: "NPS corpus", series: [
          { label: "You invested", color: C.invest, values: r.yearly.map((y) => y.invested), fill: true, stack: "a" },
          { label: "Growth", color: C.gain, values: r.yearly.map((y) => y.value - y.invested), fill: true, stack: "a" },
        ] }), legend([{ label: "You invested", color: C.invest }, { label: "Growth", color: C.gain }])] },
      { title: "What happens at retirement", sub: "How the corpus is split.",
        body: [splitBar({ format: compact, items: [{ label: "Lump sum (tax-free)", value: r.lumpSum, color: C.gain }, { label: "Buys a pension", value: r.annuity, color: C.alt }] }),
          h("div", { class: "cx-options" }, optionCard("Every month, for life", money$(r.pension), "pension from the annuity"), optionCard("Every year", money$(r.pension * 12), "pension income"))] },
    ],
    table: table([{ label: "Year", value: yearCell }, { label: "Age", value: (y) => y.age }, { label: "Invested so far", value: (y) => money$(y.invested), num: true }, { label: "Corpus", value: (y) => money$(y.value), num: true }], r.yearly),
  }),
  steps: [
    "Years to invest = retirement age − current age.",
    "Monthly contributions (rising by the step-up each year) compound at the expected return.",
    "At retirement, the annuity share buys a pension; the rest is a lump sum.",
    "Monthly pension = annuity amount × annuity rate ÷ 12.",
  ],
  formula: "Pension = Corpus × annuity share × annuity rate ÷ 12",
  related: ["epf", "retirement", "sip"],
};

const ssyCalc = {
  slug: "ssy", name: "Sukanya Samriddhi (SSY)", short: "Sukanya Samriddhi", group: "schemes", art: "timeline",
  question: "What will my daughter's SSY account be worth?",
  intro: "Deposit every year for 15 years; the account keeps earning until it matures after 21 years. High, government-set, tax-free interest.",
  inputs: [
    moneyIn("yearly", "Yearly deposit", "₹250 to ₹1,50,000 a year.", 250, 150_000),
    pctIn("rate", "Interest rate (per year)", "Set by the government every quarter — 8.2% recently.", 1, 12, 0.05),
    ageIn("childAge", "Daughter's age now", "The account can be opened until she turns 10.", 0, 10, () => `Matures ${Y0 + 20}`),
  ],
  defaults: { yearly: 150_000, rate: 0.082, childAge: 2 },
  compute: (v) => E.ssy({ ...v, depositYears: 15, maturityYears: 21 }),
  view: (r, v) => ({
    hero: { label: "Her account matures at", value: compact(r.maturity), sub: `in ${cal(21)}, when she is ${v.childAge + 21} · tax-free` },
    story: `Depositing ${money$(v.yearly)} a year for 15 years (${words(r.deposited)} in all) builds ${words(r.atDepositEnd)}. With no further deposits it keeps earning ${pct(v.rate, 1)} until year 21, maturing at ${words(r.maturity)} when your daughter is ${v.childAge + 21}.`,
    kpis: [
      { label: "You deposit", value: compact(r.deposited), sub: "over 15 years" },
      { label: "Balance when deposits stop", value: compact(r.atDepositEnd), sub: `age ${v.childAge + 15}` },
      { label: "Tax-free interest", value: compact(r.interest), tone: "pos" },
      { minor: true, label: "Money multiplied", value: multiple(r.maturity, r.deposited) },
    ],
    panels: [
      { title: "Two phases: deposit, then grow", sub: "Years 1–15 you deposit; years 16–21 the money grows on its own.", wide: true,
        body: [h("div", { class: "cx-phases" },
          h("div", { class: "cx-phase is-a", style: { flex: "15" } }, h("b", {}, "You deposit"), h("span", {}, `${cal(1)}–${cal(15)} · age ${v.childAge + 1}–${v.childAge + 15}`)),
          h("div", { class: "cx-phase is-b", style: { flex: "6" } }, h("b", {}, "It grows"), h("span", {}, `${cal(16)}–${cal(21)}`))),
        barChart({ x: yearX(r.yearly), tipTitle: (k) => `${cal(k + 1)} · year ${k + 1} · her age ${v.childAge + k + 1}`, format: fmtAxis, ariaLabel: "SSY balance",
          series: [
            { label: "Balance (depositing)", color: C.gain, values: r.yearly.map((y) => (y.phase === "deposit" ? y.balance : 0)) },
            { label: "Balance (growing)", color: C.alt, values: r.yearly.map((y) => (y.phase === "grow" ? y.balance : 0)) },
          ] })] },
      { title: "What the maturity is made of", body: donut({ items: [{ label: "Deposited", value: r.deposited, color: C.invest }, { label: "Tax-free interest", value: r.interest, color: C.gain }], centerValue: compact(r.maturity), centerLabel: "maturity", format: compact }) },
    ],
    table: table([{ label: "Year", value: yearCell }, { label: "Her age", value: (y) => v.childAge + y.year }, { label: "Deposit", value: (y) => money$(y.deposit), num: true }, { label: "Interest", value: (y) => money$(y.interest), num: true }, { label: "Balance", value: (y) => money$(y.balance), num: true }], r.yearly),
  }),
  steps: [
    "You deposit once a year for 15 years; interest compounds yearly.",
    "After the 15th year you stop depositing, but the balance keeps earning until year 21.",
    "So maturity = the 15-year balance, grown for the remaining 6 years with no new deposits.",
    "All of the interest is tax-free. Yearly deposit limit is ₹1,50,000.",
  ],
  formula: "Maturity = [P × ((1+r)¹⁵ − 1)÷r × (1+r)] × (1+r)^(21−15)",
  related: ["ppf", "goal", "fd"],
};

// ─── planning ───────────────────────────────────────────────────────────────────────────────

const goalCalc = {
  slug: "goal", name: "Goal Planner", short: "Goal Planner", group: "plan", art: "target",
  question: "How much should I save every month for a goal?",
  intro: "Cost your goal in future money, credit what you've already saved, and find the monthly SIP — level or step-up — that closes the gap.",
  inputs: [
    moneyIn("cost", "What the goal costs today", "e.g. a child's education, a car, a home down payment — at today's price.", 10_000, 1_000_000_000),
    yearsIn("years", "Years to the goal", "When you will need the money.", 1, 40, 1, endsIn("Goal in")),
    pctIn("inflation", "Inflation for this goal", "Education costs often rise 8–10% a year; general prices about 6%.", 0, 15),
    pctIn("rate", "Expected return (per year)", RETURN_HINT, 1, 25),
    moneyIn("savings", "Savings already set aside", "Money you have already put aside for this goal. 0 if none.", 0, 1_000_000_000),
    pctIn("stepUp", "Annual step-up on SIP", STEP_HINT, 0, 30, 1),
  ],
  defaults: { cost: 1_000_000, inflation: 0.06, years: 10, rate: 0.12, savings: 200_000, stepUp: 0.1 },
  compute: (v) => E.goal(v),
  view: (r, v) => ({
    hero: r.gap > 0 ? { label: "Invest every month", value: money$(r.levelSip), sub: `for ${v.years} years to reach your goal` } : { label: "Your savings already cover it", value: "Goal funded", sub: "no SIP needed", tone: "pos" },
    story: `A goal costing ${words(v.cost)} today will cost about ${words(r.futureCost)} in ${v.years} years. Your ${words(v.savings)} of savings could grow to ${words(r.savingsGrow)}, leaving ${words(r.gap)} to fund — ${money$(r.levelSip)} a month, or start at ${money$(r.stepSip)} and raise it ${pct(v.stepUp, 0)} each year.`,
    kpis: [
      { label: "Goal cost in the future", value: compact(r.futureCost), sub: `after ${pct(v.inflation, 1)} inflation`, tone: "warn" },
      { label: "Your savings grow to", value: compact(r.savingsGrow), tone: "pos" },
      { label: "Gap still to fund", value: compact(r.gap), tone: r.gap > 0 ? "neg" : "pos" },
    ],
    panels: [
      { title: "Three ways to close the gap", sub: "Pick what suits your cash flow.", wide: true,
        body: h("div", { class: "cx-options is-3" },
          optionCard("Same SIP every month", money$(r.levelSip), `for ${v.years} years`, "primary"),
          optionCard(`Step-up SIP (+${pct(v.stepUp, 0)} a year)`, money$(r.stepSip), "to start with, then rising"),
          optionCard("One-time investment today", compact(r.lumpSum), "and let it grow")) },
      { title: "How far your savings take you", sub: "Share of the future cost already covered.",
        body: [gauge({ ratio: r.covered, value: `${Math.round(r.covered * 100)}%`, label: "covered by today's savings", tone: C.gain }),
          splitBar({ format: compact, items: [{ label: "Covered by savings", value: Math.min(r.savingsGrow, r.futureCost), color: C.gain }, { label: "Gap", value: r.gap, color: C.interest }] })] },
      { title: "Racing the rising cost", sub: "Your savings and SIP build up to meet the goal's future price.",
        body: [lineChart({ x: yearX(r.yearly), tipTitle: yearTip, format: fmtAxis, height: 240, ariaLabel: "Goal path", series: [
          { label: "Savings grown", color: C.alt, values: r.yearly.map((y) => y.savings), fill: true, stack: "a" },
          { label: "SIP value", color: C.gain, values: r.yearly.map((y) => y.sip), fill: true, stack: "a" },
          { label: "Goal cost", color: C.interest, values: r.yearly.map((y) => y.cost), dashed: true },
        ] }), legend([{ label: "Savings grown", color: C.alt }, { label: "SIP value", color: C.gain }, { label: "Goal cost", color: C.interest, dashed: true }])] },
    ],
  }),
  steps: [
    "Grow the goal to its future cost: cost × (1+inflation)^years.",
    "Grow the savings you already have: savings × (1+return)^years.",
    "Gap = future cost − grown savings.",
    "Required level SIP = gap ÷ the SIP growth factor for that return and period.",
    "Required step-up SIP starts lower because the amount rises each year.",
  ],
  formula: "SIP = Gap ÷ ([((1+i)ⁿ − 1) ÷ i] × (1+i))",
  related: ["sip", "retirement", "lumpsum"],
};

const retirementCalc = {
  slug: "retirement", name: "Retirement Calculator", short: "Retirement", group: "plan", art: "journey",
  question: "How much do I need to retire, and how much should I invest now?",
  intro: "Size the corpus that keeps your lifestyle after you stop working — net of any pension or rent — and the monthly investment to build it.",
  inputs: [
    ageIn("age", "Your age now", "Your current age.", 18, 70),
    ageIn("retireAge", "Retirement age", "When you plan to stop working.", 35, 80, agesNote("In")),
    ageIn("lifeAge", "Plan until age", "Plan for a long life — 85 to 90 is prudent.", 60, 100, agesNote("Until")),
    moneyIn("expense", "Monthly expenses today", "What your household spends a month now, at today's prices.", 5_000, 5_000_000),
    pctIn("inflation", "Inflation", INFLATION_HINT, 0, 12),
    pctIn("preReturn", "Return before retirement", "Growth on your investments while you work — often equity-heavy, 10–12%.", 1, 20),
    pctIn("postReturn", "Return after retirement", "Safer investments in retirement — about 7–8%.", 1, 15),
    moneyIn("savings", "Savings so far", "Money already saved for retirement (EPF, PPF, funds). 0 if none.", 0, 1_000_000_000),
    moneyIn("otherIncome", "Other monthly income in retirement", "Pension, rent etc., at today's value. 0 if none.", 0, 5_000_000),
    pctIn("stepUp", "Annual step-up on SIP", STEP_HINT, 0, 30, 1),
  ],
  defaults: { age: 30, retireAge: 60, lifeAge: 85, expense: 50_000, inflation: 0.06, preReturn: 0.12, postReturn: 0.07, savings: 500_000, otherIncome: 0, stepUp: 0.1 },
  compute: (v) => E.retirement(v),
  view: (r, v) => {
    const at = r.path.findIndex((p) => p.age === v.retireAge);
    return {
      hero: { label: `You need by ${ageYear(v.retireAge, v.age)}`, value: compact(r.corpus), sub: `at age ${v.retireAge} · invest ${money$(r.levelSip)} a month to get there` },
      story: `Your ${money$(v.expense)} a month will cost about ${money$(r.expenseAt)} a month by the time you are ${v.retireAge}. To pay that for ${r.inRetirement} years, rising with inflation, you need about ${words(r.corpus)} at ${v.retireAge}. Your savings could grow to ${words(r.savingsGrow)}; investing ${money$(r.levelSip)} a month (or starting at ${money$(r.stepSip)} and raising it ${pct(v.stepUp, 0)} a year) closes the gap.`,
      kpis: [
        { label: "Monthly expense at retirement", value: money$(r.expenseAt), sub: `today's ${compact(v.expense)}`, tone: "warn" },
        { label: "Same SIP every month", value: money$(r.levelSip), tone: "pos" },
        { label: "Or step-up SIP, starting", value: money$(r.stepSip), sub: `+${pct(v.stepUp, 0)} a year` },
        { minor: true, label: "Your savings grow to", value: compact(r.savingsGrow) },
      ],
      panels: [
        { title: "Your money across your life", sub: "Build the corpus while you work, then draw on it in retirement.", wide: true,
          body: [h("div", { class: "cx-phases" },
            h("div", { class: "cx-phase is-a", style: { flex: String(Math.max(r.toRetire, 1)) } }, h("b", {}, "Build"), h("span", {}, `${Y0}–${ageYear(v.retireAge, v.age)} · age ${v.age}–${v.retireAge}`)),
            h("div", { class: "cx-phase is-c", style: { flex: String(Math.max(r.inRetirement, 1)) } }, h("b", {}, "Spend"), h("span", {}, `${ageYear(v.retireAge, v.age)}–${ageYear(v.lifeAge, v.age)} · age ${v.retireAge}–${v.lifeAge}`))),
          lineChart({ x: r.path.map((p) => String(ageYear(p.age, v.age))), tipTitle: (k) => `${ageYear(r.path[k].age, v.age)} · age ${r.path[k].age}`, format: fmtAxis, ariaLabel: "Retirement corpus over life",
            markers: at > 0 ? [{ at, label: "Retire" }] : [],
            series: [
              { label: "Building", color: C.gain, values: r.path.map((p, k) => (p.phase === "build" ? p.value : k === at + 1 ? null : null)), fill: true },
              { label: "Drawing down", color: C.real, values: r.path.map((p, k) => (p.phase === "spend" || k === at ? p.value : null)), fill: true },
            ] }), legend([{ label: "Building (savings + SIP)", color: C.gain }, { label: "Drawing down in retirement", color: C.real }])] },
        { title: "From today's expense to the corpus", sub: "Why the number is so large.",
          body: hBars({ format: compact, rows: [
            { label: "Monthly expense today", value: v.expense, color: C.invest },
            { label: `Monthly expense at ${v.retireAge}`, value: r.expenseAt, color: C.real },
            r.incomeAt > 0 ? { label: "Less other income", value: r.incomeAt, color: C.alt } : null,
            { label: "Net monthly need", value: r.net, color: C.interest, strong: true },
          ].filter(Boolean) }) },
      ],
    };
  },
  steps: [
    "Grow today's monthly expense to retirement: expense × (1+inflation)^(years to retire).",
    "Subtract any pension or rent (also grown) to get the net monthly need.",
    "Size a corpus that funds that need across the retirement years, rising with inflation and earning the post-retirement return.",
    "Grow your current savings and subtract them → the gap.",
    "Required SIP (level or step-up) is what fills the gap by the time you retire.",
  ],
  formula: "Corpus = Net annual need × growing-annuity factor at the inflation-adjusted rate",
  related: ["fire", "nps", "swp"],
};

const fireCalc = {
  slug: "fire", name: "FIRE Calculator", short: "FIRE", group: "plan", art: "flag",
  question: "How much do I need to retire early — and when can I?",
  intro: "Find the corpus that frees you from a paycheck. See your Lean, Regular and Fat targets, your Coast number, and year-by-year progress.",
  inputs: [
    ageIn("age", "Your age now", "Your current age.", 18, 65),
    ageIn("fireAge", "Target age to be free", "When you want work to be optional.", 25, 75, agesNote("In")),
    moneyIn("annualExpense", "Yearly expenses today", "What you spend in a year, at today's prices.", 50_000, 100_000_000),
    pctIn("inflation", "Inflation", INFLATION_HINT, 0, 12),
    pctIn("rate", "Expected return till then", RETURN_HINT, 1, 20),
    pctIn("postReturn", "Return after FIRE", "What the corpus earns once you stop working — usually safer investments, about 7–9%.", 3, 15),
    ageIn("lifeAge", "Plan until age", "How long the money must last — 85 to 90 is prudent.", 60, 100, agesNote("Until")),
    { ...pctIn("swr", "Safe withdrawal rate", "Worked out from your plan: the share you can draw in the first year (then rising with inflation) so the money lasts until the age above. Type your own to change it; “Auto” brings the worked-out rate back.", 1, 10, 0.05),
      auto: (all) => E.autoSwr(all), presets: [3, 3.5, 4, 5] },
    moneyIn("savings", "Savings so far", "What you have invested today.", 0, 1_000_000_000),
    moneyIn("sip", "Monthly SIP you can do", "What you can invest every month from now.", 0, 10_000_000),
  ],
  defaults: { age: 35, fireAge: 50, annualExpense: 1_200_000, inflation: 0.06, rate: 0.12, postReturn: 0.08, lifeAge: 85,
    swr: +E.autoSwr({ fireAge: 50, lifeAge: 85, postReturn: 0.08, inflation: 0.06 }).toFixed(4), savings: 2_000_000, sip: 100_000 },
  compute: (v) => E.fire(v),
  view: (r, v) => {
    const hit = r.reachedAge !== null && r.reachedAge <= v.fireAge;
    const at = r.track.findIndex((t) => t.age === v.fireAge);
    return {
      hero: { label: "Your FIRE number", value: compact(r.number), sub: r.reachedAge !== null ? `your SIP gets you there at age ${r.reachedAge}, in ${ageYear(r.reachedAge, v.age)}` : "your SIP does not reach it yet", tone: hit ? "pos" : "warn" },
      story: `To be free at ${v.fireAge}, your ${words(v.annualExpense)} a year will be about ${words(r.expenseAt)}. ${v.swrAuto === false ? `At your ${pct(v.swr, 1)} withdrawal rate` : `Drawing ${pct(v.swr, 1)} a year — the rate that lasts until ${v.lifeAge} at ${pct(v.postReturn, 0)} return and ${pct(v.inflation, 0)} inflation —`} you need ${words(r.number)}. ${r.reachedAge !== null ? `Investing ${money$(v.sip)} a month on top of your ${words(v.savings)}, you reach it at age ${r.reachedAge}${hit ? " — on time" : ` — ${r.reachedAge - v.fireAge} years after your target`}.` : "Your current SIP does not get there in time."} ${r.gap > 0 ? `To make it by ${v.fireAge} you need ${money$(r.sipNeeded)} a month.` : "Your savings alone already get you there."}`,
      kpis: [
        { label: "Lean FIRE (20×)", value: compact(r.lean), sub: "a frugal life" },
        { minor: true, label: "Fat FIRE (33×)", value: compact(r.fat), sub: "a comfortable life" },
        { label: "Coast FIRE", value: compact(r.coast), sub: "needed invested now, with no more saving", tone: v.savings >= r.coast ? "pos" : "" },
        { label: `SIP needed for age ${v.fireAge}`, value: money$(r.sipNeeded), tone: v.sip >= r.sipNeeded ? "pos" : "neg" },
      ],
      panels: [
        { title: "Your path to financial freedom", sub: "Your projected corpus against the FIRE number, which also rises with inflation.", wide: true,
          body: [lineChart({ x: r.track.map((t) => String(ageYear(t.age, v.age))), tipTitle: (k) => `${ageYear(r.track[k].age, v.age)} · age ${r.track[k].age}`, format: fmtAxis, ariaLabel: "FIRE tracker",
            markers: [at >= 0 ? { at, label: "Target" } : null, r.reachedAge !== null ? { at: r.track.findIndex((t) => t.age === r.reachedAge), label: "Free" } : null].filter((m) => m && m.at >= 0),
            series: [{ label: "Your corpus", color: C.gain, values: r.track.map((t) => t.value), fill: true }, { label: "FIRE number", color: C.interest, values: r.track.map((t) => t.target), dashed: true }] }),
          legend([{ label: "Your corpus (savings + SIP)", color: C.gain }, { label: "FIRE number at that age", color: C.interest, dashed: true }])] },
        { title: `Where you'll be at ${v.fireAge}`, sub: "Projected corpus against each target.",
          body: [gauge({ ratio: r.progress, value: `${Math.round(r.progress * 100)}%`, label: "of your FIRE number", tone: hit ? C.gain : C.real }),
            hBars({ format: compact, max: Math.max(r.fat, r.projected), rows: [
              { label: "Your projected corpus", value: r.projected, color: C.gain, strong: true },
              { label: "Lean FIRE (20×)", value: r.lean, color: C.invest }, { label: `FIRE (${(1 / v.swr).toFixed(0)}×)`, value: r.number, color: C.principal }, { label: "Fat FIRE (33×)", value: r.fat, color: C.alt },
            ] })] },
      ],
    };
  },
  steps: [
    "Grow today's annual expense to the FIRE age: expense × (1+inflation)^years.",
    "FIRE number = that future expense ÷ safe withdrawal rate (4% means 25× expenses).",
    "Lean FIRE = 20× expenses; Fat FIRE = 33× expenses.",
    "Safe withdrawal rate (Auto): the first-year share of the corpus that, rising with inflation each year and earning the post-FIRE return, lasts exactly until the age you plan until. Type your own rate to override it.",
    "Coast FIRE = the amount that, invested now with no more saving, grows into the FIRE number by the target age.",
    "Gap = FIRE number − your grown savings; the required SIP fills that gap.",
  ],
  formula: "FIRE number = (expense × (1+inflation)^years) ÷ safe-withdrawal-rate;  auto rate = 1 ÷ Σ ((1+inflation)÷(1+return))^k over the years to the planned age",
  related: ["retirement", "swp", "goal"],
};

// ─── loans ──────────────────────────────────────────────────────────────────────────────────

/** Calendar year in which year n of a loan starting in month startIso begins. */
const loanYear = (startIso, n) => Number((startIso || `${Y0}-01`).slice(0, 4)) + n - 1;

const monthName = (startIso, add) => {
  const [y, m] = (startIso || "2026-01").split("-").map(Number);
  const d = new Date(y, m - 1 + add, 1);
  return d.toLocaleDateString("en-IN", { month: "short", year: "numeric" });
};

const homeCalc = {
  slug: "home-loan", name: "Home Loan EMI", short: "Home Loan", group: "loans", art: "house",
  question: "What will my home loan cost — and how much can prepaying save?",
  intro: "Beyond the EMI: see how a monthly top-up or a one-time prepayment cuts years and interest, plus the tax you save — before you sign.",
  inputs: [
    moneyIn("amount", "Loan amount", "The amount you borrow.", 100_000, 500_000_000),
    pctIn("rate", "Interest rate (per year)", "Home loans are about 8–9.5% now.", 1, 20, 0.05),
    yearsIn("years", "Tenure", "Up to 30 years.", 1, 30, 1, endsIn("Ends")),
    { key: "start", label: "Loan start month", hint: "Used to show when the loan ends.", kind: "custom",
      render: (value, set) => { const i = h("input", { class: "cx-cell is-month", type: "month", value }); i.addEventListener("change", () => i.value && set(i.value)); return i; } },
    moneyIn("topUp", "Extra each month (top-up)", "Anything you pay above the EMI each month. 0 if none.", 0, 10_000_000),
    { key: "taxSlab", label: "Your income-tax slab", hint: "For the tax benefit (old regime): Sec 24(b) interest up to ₹2 L, Sec 80C principal up to ₹1.5 L.", kind: "segment", options: TAX_SLABS },
    { key: "prepayments", label: "Prepayments", hint: "One-time payments in a given year of the loan.", kind: "custom",
      render: (value, set) => rowsEditor({ value, onChange: set, addLabel: "Add a prepayment", max: 6, minRows: 0, blank: () => ({ year: null, amount: null }),
        columns: [{ key: "year", label: "In year", width: ".7fr", input: numCell("2") }, { key: "amount", label: "Amount ₹", width: "1.3fr", input: numCell("5,00,000") }] }) },
  ],
  defaults: { amount: 5_000_000, rate: 0.085, years: 20, start: `${Y0}-${String(new Date().getMonth() + 1).padStart(2, "0")}`, topUp: 0, taxSlab: 0.3, prepayments: [{ year: 2, amount: 500_000 }, { year: 5, amount: 300_000 }] },
  compute: (v) => E.homeLoan({ ...v, prepayments: (v.prepayments ?? []).filter((p) => p.year > 0 && p.amount > 0) }),
  view: (r, v) => {
    const saving = r.interestSaved > 1;
    const len = Math.max(r.baseYears.length, r.planYears.length);
    return {
      hero: { label: "Your monthly EMI", value: money$(r.emi), sub: `for ${v.years} years` },
      story: `Borrowing ${words(v.amount)} at ${pct(v.rate, 2)} for ${v.years} years means an EMI of ${money$(r.emi)}. Over the full term you would pay ${words(r.baseInterest)} in interest on top of the loan.${saving ? ` With your extra payments the loan ends in ${monthName(v.start, r.planMonths - 1)} instead of ${monthName(v.start, r.months - 1)} — ${yrs(r.monthsSaved / 12)} sooner — and you save ${words(r.interestSaved)} of interest.` : " Add a monthly top-up or a prepayment to see how much you could save."}`,
      kpis: [
        { label: "Total interest", value: compact(saving ? r.planInterest : r.baseInterest), sub: saving ? `was ${compact(r.baseInterest)}` : "over the full term", tone: "neg" },
        { minor: true, label: "Total you pay", value: compact(saving ? r.planPaid : r.basePaid) },
        { label: "Loan ends", value: monthName(v.start, (saving ? r.planMonths : r.months) - 1), sub: yrs((saving ? r.planMonths : r.months) / 12) },
        { label: "Tax saved in year 1", value: money$(r.taxSaved), sub: "24(b) + 80C, old regime", tone: "pos" },
      ],
      panels: [
        saving ? { title: "What your extra payments save", wide: true, body: h("div", { class: "cx-options is-3" },
          optionCard("Interest saved", compact(r.interestSaved), `${pct(r.interestSaved / r.baseInterest, 0)} of the interest`, "primary"),
          optionCard("Loan ends sooner by", yrs(r.monthsSaved / 12), `${r.monthsSaved} fewer EMIs`),
          optionCard("New end date", monthName(v.start, r.planMonths - 1), `instead of ${monthName(v.start, r.months - 1)}`)) } : null,
        { title: "Where each year's payments go", sub: "Early on most of the EMI is interest; later it is mostly principal.", wide: true,
          body: [barChart({ x: r.planYears.map((y) => String(loanYear(v.start, y.year))), tipTitle: (k) => `${loanYear(v.start, k + 1)} · year ${k + 1} of the loan`, format: fmtAxis, ariaLabel: "Principal and interest by year",
            series: [{ label: "Principal", color: C.principal, values: r.planYears.map((y) => y.principal) }, { label: "Interest", color: C.interest, values: r.planYears.map((y) => y.interest) }, { label: "Prepayment", color: C.prepay, values: r.planYears.map((y) => y.prepay) }] }),
          legend([{ label: "Principal", color: C.principal }, { label: "Interest", color: C.interest }, { label: "Prepayment", color: C.prepay }])] },
        { title: "Loan balance: with and without your plan", sub: "Outstanding at the end of each year.",
          body: [lineChart({ x: Array.from({ length: len + 1 }, (_, k) => (k ? String(loanYear(v.start, k)) : "Start")), tipTitle: (k) => (k ? `End of year ${k} · ${monthName(v.start, k * 12 - 1)}` : "Start"), format: fmtAxis, height: 240, ariaLabel: "Loan balance",
            series: [
              { label: "Regular EMIs", color: C.muted, values: [v.amount, ...Array.from({ length: len }, (_, k) => r.baseYears[k]?.closing ?? 0)], dashed: true },
              { label: "With your plan", color: C.prepay, values: [v.amount, ...Array.from({ length: len }, (_, k) => r.planYears[k]?.closing ?? 0)], fill: true },
            ] }), legend([{ label: "Regular EMIs", color: C.muted, dashed: true }, { label: "With your plan", color: C.prepay }])] },
        { title: "Loan vs interest", body: donut({ format: compact, centerValue: compact(saving ? r.planPaid : r.basePaid), centerLabel: "total paid", items: [{ label: "Loan amount", value: v.amount, color: C.principal }, { label: "Interest", value: saving ? r.planInterest : r.baseInterest, color: C.interest }] }) },
      ].filter(Boolean),
      table: table([
        { label: "Month", value: (x) => monthName(v.start, x.month - 1) }, { label: "Opening", value: (x) => money$(x.opening), num: true }, { label: "EMI", value: (x) => money$(x.emi), num: true },
        { label: "Interest", value: (x) => money$(x.interest), num: true }, { label: "Principal", value: (x) => money$(x.principal), num: true }, { label: "Prepayment", value: (x) => (x.prepay ? money$(x.prepay) : "—"), num: true },
        { label: "Closing", value: (x) => money$(x.closing), num: true },
      ], r.schedule.map((x) => ({ ...x, __class: x.prepay ? "is-hl" : "" }))),
      tableTitle: "Month-by-month repayment schedule",
    };
  },
  steps: [
    "Monthly rate r = rate ÷ 12; months n = years × 12.",
    "EMI = loan × r × (1+r)ⁿ ÷ [(1+r)ⁿ − 1].",
    "Each month: interest = opening balance × r; principal = EMI (+ top-up) − interest.",
    "A prepayment in year k is paid at month k × 12 and cuts the balance directly, so the loan ends sooner.",
    "Tax (old regime, indicative): interest up to ₹2 L under Sec 24(b) and principal up to ₹1.5 L under Sec 80C, × your slab.",
  ],
  formula: "EMI = P × r × (1+r)ⁿ ÷ [(1+r)ⁿ − 1]",
  related: ["prepayment", "eligibility", "transfer"],
};

const carCalc = {
  slug: "car-loan", name: "Car Loan EMI", short: "Car Loan", group: "loans", art: "car",
  question: "What will my car loan EMI be?",
  intro: "The bank funds the car price minus your down payment. See the monthly EMI and how much of it is interest.",
  inputs: [
    moneyIn("price", "On-road price", "The full on-road price of the car.", 50_000, 100_000_000),
    moneyIn("down", "Down payment", "What you pay upfront yourself.", 0, 100_000_000),
    pctIn("rate", "Interest rate (per year)", "Car loans are about 8.5–11% now.", 1, 25, 0.05),
    yearsIn("years", "Tenure", "Usually 1 to 7 years.", 1, 8, 1, endsIn("Ends")),
  ],
  defaults: { price: 1_000_000, down: 200_000, rate: 0.095, years: 7 },
  compute: (v) => E.carLoan(v),
  view: (r, v) => ({
    hero: { label: "Your monthly EMI", value: money$(r.emi), sub: `for ${v.years} years on a ${compact(r.loan)} loan` },
    story: `For a ${words(v.price)} car with ${words(v.down)} down, you borrow ${words(r.loan)}. At ${pct(v.rate, 2)} for ${v.years} years the EMI is ${money$(r.emi)}, and the loan costs ${words(r.interest)} in interest — so the car really costs you ${words(v.down + r.total)}.`,
    kpis: [{ minor: true, label: "Loan amount", value: compact(r.loan) }, { label: "Total interest", value: compact(r.interest), tone: "neg" }, { label: "Total you pay the bank", value: compact(r.total) }, { label: "Car's real cost", value: compact(v.down + r.total), sub: "down payment + all EMIs", tone: "warn" }],
    panels: [
      { title: "What the car really costs", sub: "Down payment, the loan, and the interest on it.", wide: true,
        body: splitBar({ format: compact, items: [{ label: "Down payment", value: v.down, color: C.invest }, { label: "Loan (principal)", value: r.loan, color: C.principal }, { label: "Interest", value: r.interest, color: C.interest }] }) },
      { title: "Each year's payments", sub: "Principal and interest.",
        body: barChart({ x: yearX(r.years), tipTitle: yearTip, format: fmtAxis, height: 230, ariaLabel: "Car loan by year",
          series: [{ label: "Principal", color: C.principal, values: r.years.map((y) => y.principal) }, { label: "Interest", color: C.interest, values: r.years.map((y) => y.interest) }] }) },
      { title: "Loan vs interest", body: donut({ format: compact, centerValue: compact(r.total), centerLabel: "total EMIs", items: [{ label: "Principal", value: r.loan, color: C.principal }, { label: "Interest", value: r.interest, color: C.interest }] }) },
    ],
  }),
  steps: ["Loan = on-road price − your down payment.", "Monthly rate r = yearly rate ÷ 12; months n = years × 12.", "EMI spreads the loan plus interest evenly across every month.", "Total interest = (EMI × months) − loan."],
  formula: "EMI = Loan × r × (1+r)ⁿ ÷ [(1+r)ⁿ − 1]",
  related: ["personal-loan", "eligibility", "home-loan"],
};

const personalCalc = {
  slug: "personal-loan", name: "Personal Loan EMI", short: "Personal Loan", group: "loans", art: "wallet",
  question: "What does a personal loan really cost me?",
  intro: "Personal loans carry higher rates and a processing fee. See the EMI and what the loan really costs you end to end.",
  inputs: [
    moneyIn("amount", "Loan amount", "The amount you borrow.", 10_000, 50_000_000),
    pctIn("rate", "Interest rate (per year)", "Personal loans are about 10.5–24% now.", 1, 36, 0.05),
    yearsIn("years", "Tenure", "Usually 1 to 5 years.", 1, 7, 1, endsIn("Ends")),
    pctIn("feePct", "Processing fee", "A one-time fee, usually 1–3% of the loan.", 0, 5, 0.1),
  ],
  defaults: { amount: 500_000, rate: 0.14, years: 5, feePct: 0.02 },
  compute: (v) => E.personalLoan(v),
  view: (r, v) => ({
    hero: { label: "Your monthly EMI", value: money$(r.emi), sub: `for ${v.years} years` },
    story: `A ${words(v.amount)} loan at ${pct(v.rate, 2)} for ${v.years} years costs ${money$(r.emi)} a month. Interest adds ${words(r.interest)} and the fee ${words(r.fee)}, so every ₹100 you borrow costs you ₹${(100 + (r.totalCost / v.amount) * 100).toFixed(0)} in all.`,
    kpis: [{ label: "Total interest", value: compact(r.interest), tone: "neg" }, { label: "Processing fee", value: money$(r.fee), tone: "warn" }, { label: "True cost (interest + fee)", value: compact(r.totalCost), tone: "neg" }, { minor: true, label: "Total you pay", value: compact(r.total + r.fee) }],
    panels: [
      { title: "The true cost of the loan", sub: "What you repay, split into the loan, interest and fee.", wide: true,
        body: [splitBar({ format: compact, items: [{ label: "Loan (principal)", value: v.amount, color: C.principal }, { label: "Interest", value: r.interest, color: C.interest }, { label: "Processing fee", value: r.fee, color: C.tax }] }),
          note(`Cost per ₹1 borrowed: ₹${(r.totalCost / v.amount).toFixed(2)} on top.`, "warn")] },
      { title: "Each year's payments", body: barChart({ x: yearX(r.years), tipTitle: yearTip, format: fmtAxis, height: 230, ariaLabel: "Personal loan by year",
        series: [{ label: "Principal", color: C.principal, values: r.years.map((y) => y.principal) }, { label: "Interest", color: C.interest, values: r.years.map((y) => y.interest) }] }) },
      { title: "Loan vs cost", body: donut({ format: compact, centerValue: compact(r.total + r.fee), centerLabel: "you pay in all", items: [{ label: "Principal", value: v.amount, color: C.principal }, { label: "Interest", value: r.interest, color: C.interest }, { label: "Fee", value: r.fee, color: C.tax }] }) },
    ],
  }),
  steps: ["Monthly rate r = yearly rate ÷ 12; months n = years × 12.", "EMI spreads the loan plus interest evenly across every month.", "Total interest = (EMI × months) − loan.", "Add the one-time processing fee to see the true, all-in cost."],
  formula: "EMI = P × r × (1+r)ⁿ ÷ [(1+r)ⁿ − 1]",
  related: ["car-loan", "transfer", "eligibility"],
};

const prepayCalc = {
  slug: "prepayment", name: "Loan Prepayment", short: "Loan Prepayment", group: "loans", art: "scissors",
  question: "How much interest and time do I save by paying extra?",
  intro: "Pay a little extra each month, or a lump sum now, and keep the EMI the same. The loan clears sooner and you save interest.",
  inputs: [
    moneyIn("outstanding", "Outstanding loan", "What you still owe today.", 10_000, 500_000_000),
    pctIn("rate", "Interest rate (per year)", "Your loan's current rate.", 1, 25, 0.05),
    yearsIn("years", "Remaining tenure", "Years left on the loan.", 1, 30, 1, endsIn("Ends")),
    moneyIn("topUp", "Extra each month", "Option 1: pay this much above your EMI every month.", 0, 10_000_000),
    moneyIn("oneTime", "One-time prepayment now", "Option 2: pay this lump sum today.", 0, 500_000_000),
  ],
  defaults: { outstanding: 3_000_000, rate: 0.09, years: 15, topUp: 10_000, oneTime: 200_000 },
  compute: (v) => E.loanPrepayment(v),
  view: (r, v) => {
    const best = r.topUpSaved >= r.oneTimeSaved ? "top" : "one";
    const len = r.curves.current.length;
    const curve = (rows) => [v.outstanding, ...Array.from({ length: len }, (_, k) => rows[k]?.closing ?? 0)];
    return {
      hero: { label: "You could save in interest", value: compact(Math.max(r.topUpSaved, r.oneTimeSaved)), sub: best === "top" ? `paying ${money$(v.topUp)} extra a month` : `with a ${compact(v.oneTime)} prepayment now`, tone: "pos" },
      story: `Your EMI is ${money$(r.emi)} and the remaining ${v.years} years would cost ${words(r.currentInterest)} in interest. Paying ${money$(v.topUp)} more each month clears the loan in ${yrs(r.topUpYears)} and saves ${words(r.topUpSaved)}. A one-time ${words(v.oneTime)} now clears it in ${yrs(r.oneTimeYears)} and saves ${words(r.oneTimeSaved)}.`,
      kpis: [{ label: "Current EMI", value: money$(r.emi) }, { label: "Interest still to pay", value: compact(r.currentInterest), sub: `over ${v.years} years`, tone: "neg" }],
      panels: [
        { title: "Compare your options", wide: true, body: h("div", { class: "cx-options is-3" },
          optionCard("Keep paying the EMI", yrs(v.years), `${compact(r.currentInterest)} interest`),
          optionCard(`+${compact(v.topUp)} every month`, yrs(r.topUpYears), `saves ${compact(r.topUpSaved)} · ${yrs(v.years - r.topUpYears)} sooner`, best === "top" ? "primary" : ""),
          optionCard(`${compact(v.oneTime)} once, now`, yrs(r.oneTimeYears), `saves ${compact(r.oneTimeSaved)} · ${yrs(v.years - r.oneTimeYears)} sooner`, best === "one" ? "primary" : "")) },
        { title: "How fast the loan disappears", sub: "Outstanding balance at the end of each year.", wide: true,
          body: [lineChart({ x: ["Now", ...yearX(r.curves.current)], tipTitle: (k) => (k ? `End of ${cal(k)} · year ${k}` : "Now"), format: fmtAxis, ariaLabel: "Balance under each option", series: [
            { label: "EMI only", color: C.muted, values: curve(r.curves.current), dashed: true },
            { label: "Monthly extra", color: C.gain, values: curve(r.curves.topUp) },
            { label: "One-time now", color: C.alt, values: curve(r.curves.oneTime) },
          ] }), legend([{ label: "EMI only", color: C.muted, dashed: true }, { label: "Monthly extra", color: C.gain, line: true }, { label: "One-time now", color: C.alt, line: true }])] },
        { title: "Total interest under each option", body: hBars({ format: compact, rows: [
          { label: "EMI only", value: r.currentInterest, color: C.interest },
          { label: "Monthly extra", value: r.currentInterest - r.topUpSaved, color: C.gain, strong: best === "top" },
          { label: "One-time now", value: r.currentInterest - r.oneTimeSaved, color: C.alt, strong: best === "one" },
        ] }) },
      ],
    };
  },
  steps: [
    "Keeping the EMI the same, any extra payment goes straight to reducing the loan.",
    "A smaller balance clears in fewer months — that is your time saved.",
    "Interest saved = interest on the original plan − interest on the shorter plan.",
    "You can test a monthly top-up and a one-time lump sum separately.",
  ],
  formula: "New months = NPER(rate, EMI, balance); interest saved = old interest − new interest",
  related: ["home-loan", "transfer", "car-loan"],
};

const eligibilityCalc = {
  slug: "eligibility", name: "Loan Eligibility", short: "Loan Eligibility", group: "loans", art: "gauge",
  question: "How big a loan can my income support?",
  intro: "Lenders cap your total EMIs at a share of your income (FOIR). That ceiling, minus your existing EMIs, decides how much you can borrow.",
  inputs: [
    moneyIn("income", "Net monthly income", "Your take-home pay each month.", 5_000, 10_000_000),
    pctIn("foir", "Share of income lenders allow for EMIs (FOIR)", "Banks usually allow 40–60% of your income for all EMIs together.", 20, 75, 1),
    moneyIn("existing", "Existing monthly EMIs", "EMIs you already pay (car, personal loans…). 0 if none.", 0, 10_000_000),
    pctIn("rate", "Interest rate (per year)", "The rate on the new loan.", 1, 25, 0.05),
    yearsIn("years", "Tenure", "A longer tenure lets you borrow more.", 1, 30, 1, endsIn("Ends")),
  ],
  defaults: { income: 100_000, foir: 0.5, existing: 5_000, rate: 0.09, years: 20 },
  compute: (v) => E.loanEligibility(v),
  view: (r, v) => {
    const rest = Math.max(v.income - v.existing - r.maxEmi, 0);
    return {
      hero: { label: "You could borrow up to", value: compact(r.eligible), sub: `with an EMI of ${money$(r.maxEmi)}` },
      story: r.maxEmi > 0 ? `Lenders let up to ${pct(v.foir, 0)} of your ${money$(v.income)} income go to EMIs — ${money$(v.income * v.foir)}. After your existing ${money$(v.existing)}, ${money$(r.maxEmi)} a month is free for a new EMI, which supports a loan of about ${words(r.eligible)} over ${v.years} years at ${pct(v.rate, 2)}.` : "Your existing EMIs already use up the share of income lenders allow.",
      kpis: [{ label: "Max new EMI", value: money$(r.maxEmi) }, { label: "Total you would repay", value: compact(r.totalRepay) }, { label: "Interest in that", value: compact(r.totalRepay - r.eligible), tone: "neg" }],
      panels: [
        { title: "How your income is shared", sub: "Existing EMIs, room for the new EMI, and the rest for living.", wide: true,
          body: splitBar({ format: money, items: [{ label: "Existing EMIs", value: v.existing, color: C.interest }, { label: "New EMI you can take", value: r.maxEmi, color: C.principal }, { label: "Left for everything else", value: rest, color: C.gain }] }) },
        { title: "A longer tenure lets you borrow more", sub: "Same EMI, different tenures — your choice is highlighted.", wide: true,
          body: barChart({ x: r.byTenure.map((t) => `${t.years} yrs`), tipTitle: (k) => `${r.byTenure[k].years}-year loan`, format: fmtAxis, height: 230, ariaLabel: "Eligible loan by tenure",
            highlight: (k) => r.byTenure[k].years === v.years, series: [{ label: "Eligible loan", color: C.principal, values: r.byTenure.map((t) => t.eligible) }] }) },
      ],
    };
  },
  steps: [
    "Lenders allow your total EMIs to be at most the FOIR % of your income.",
    "Max affordable EMI = income × FOIR − your existing EMIs.",
    "The eligible loan is the amount whose EMI equals that ceiling — the present value of all those EMIs.",
    "A longer tenure or lower rate raises how much you can borrow.",
  ],
  formula: "Eligible loan = EMI × [(1+r)ⁿ − 1] ÷ [r × (1+r)ⁿ]",
  related: ["home-loan", "car-loan", "personal-loan"],
};

const transferCalc = {
  slug: "transfer", name: "Balance Transfer", short: "Balance Transfer", group: "loans", art: "swap",
  question: "Should I move my loan to a lower interest rate?",
  intro: "Shifting your remaining loan to a lender with a lower rate cuts your EMI and interest. Weigh the saving against the processing fee.",
  inputs: [
    moneyIn("balance", "Outstanding balance", "What you still owe today.", 10_000, 500_000_000),
    pctIn("oldRate", "Current interest rate", "Your loan's rate today.", 1, 25, 0.05),
    pctIn("newRate", "New lender's rate", "The rate the new lender offers.", 1, 25, 0.05),
    yearsIn("years", "Remaining tenure", "Years left on the loan.", 1, 30, 1, endsIn("Ends")),
    moneyIn("fee", "Processing fee (new lender)", "Fees and charges for the switch.", 0, 10_000_000),
  ],
  defaults: { balance: 3_000_000, oldRate: 0.095, years: 15, newRate: 0.085, fee: 10_000 },
  compute: (v) => E.balanceTransfer(v),
  view: (r, v) => {
    const worth = r.net > 0;
    return {
      hero: { label: worth ? "Switching saves you" : "Switching would cost you", value: compact(Math.abs(r.net)), sub: "after the processing fee", tone: worth ? "pos" : "neg" },
      story: worth ? `Moving ${words(v.balance)} from ${pct(v.oldRate, 2)} to ${pct(v.newRate, 2)} lowers your EMI by ${money$(r.monthlySaving)} a month. Over ${v.years} years that saves ${words(r.interestSaved)} of interest; after the ${money$(v.fee)} fee you are ${words(r.net)} better off. The fee is recovered in about ${Math.ceil(r.breakEvenMonths)} months.`
        : `The new rate does not save enough to cover the ${money$(v.fee)} fee over the remaining ${v.years} years. Stay, or ask your current lender to match the rate.`,
      kpis: [
        { minor: true, label: "EMI now", value: money$(r.oldEmi) }, { label: "EMI after switching", value: money$(r.newEmi), tone: "pos" },
        { label: "Saved every month", value: money$(r.monthlySaving), tone: r.monthlySaving > 0 ? "pos" : "neg" },
        { label: "Fee recovered in", value: Number.isFinite(r.breakEvenMonths) ? `${Math.ceil(r.breakEvenMonths)} months` : "Never", tone: worth ? "" : "neg" },
      ],
      panels: [
        { title: "Old loan vs new loan", sub: "Interest still to pay over the remaining tenure.", wide: true,
          body: [hBars({ format: compact, rows: [
            { label: `Stay at ${pct(v.oldRate, 2)}`, sub: `EMI ${money$(r.oldEmi)}`, value: r.oldInterest, color: C.interest },
            { label: `Switch to ${pct(v.newRate, 2)}`, sub: `EMI ${money$(r.newEmi)} + ${money$(v.fee)} fee`, value: r.newInterest + v.fee, color: C.gain, strong: true },
          ] }), note(worth ? `Net saving after the fee: ${money$(r.net)}. Worth switching.` : "The fee outweighs the saving — not worth switching.", worth ? "pos" : "neg")] },
        { title: "When the switch pays for itself", sub: "Monthly saving adds up against the one-time fee.",
          body: lineChart({ x: Array.from({ length: Math.min(r.months, 60) + 1 }, (_, k) => (k ? `M${k}` : "0")), tipTitle: (k) => `Month ${k}`, format: fmtAxis, height: 230, ariaLabel: "Break-even",
            markers: Number.isFinite(r.breakEvenMonths) && r.breakEvenMonths <= 60 ? [{ at: Math.ceil(r.breakEvenMonths), label: "Break-even" }] : [],
            series: [{ label: "Saved so far", color: C.gain, values: Array.from({ length: Math.min(r.months, 60) + 1 }, (_, k) => r.monthlySaving * k), fill: true }, { label: "Fee", color: C.tax, values: Array.from({ length: Math.min(r.months, 60) + 1 }, () => v.fee), dashed: true }] }) },
      ],
    };
  },
  steps: [
    "The outstanding balance is re-financed at the new rate for the same remaining tenure.",
    "A lower rate means a lower EMI and less total interest.",
    "Interest saved = old total interest − new total interest.",
    "Net saving subtracts the new lender's processing fee — transfer only if this stays clearly positive.",
  ],
  formula: "Net saving = (old interest − new interest) − processing fee",
  related: ["prepayment", "home-loan", "eligibility"],
};

export const CALCULATORS = [
  sipCalc, lumpCalc, swpCalc, cagrCalc, xirrCalc, rule72Calc,
  fdCalc, rdCalc, ppfCalc, epfCalc, npsCalc, ssyCalc,
  goalCalc, retirementCalc, fireCalc,
  homeCalc, carCalc, personalCalc, prepayCalc, eligibilityCalc, transferCalc,
];

// One-tap choices under each slider (shown units): typical rates, and amounts around each calculator's starting value.
const RATE_PICKS = { [RETURN_HINT]: [8, 10, 12, 15], [INFLATION_HINT]: [4, 5, 6, 7], [STEP_HINT]: [0, 5, 10, 15] };
// Round to 1 · 2 · 2.5 · 5 · 7.5 × 10ⁿ, so picks read ₹10K · ₹25K · ₹50K · ₹1 L.
const niceAmount = (x) => {
  const mag = 10 ** Math.floor(Math.log10(x));
  return [1, 2, 2.5, 5, 7.5, 10].map((m) => m * mag).reduce((a, b) => (Math.abs(b - x) < Math.abs(a - x) ? b : a));
};
for (const c of CALCULATORS) {
  for (const spec of c.inputs) {
    if (spec.presets) continue;
    if (spec.kind === "pct" && RATE_PICKS[spec.hint]) spec.presets = RATE_PICKS[spec.hint].filter((v) => v >= spec.min && v <= spec.max);
    else if (spec.kind === "years") {
      const all = [1, 3, 5, 7, 10, 15, 20, 25, 30, 40].filter((v) => v >= spec.min && v <= spec.max && (v - spec.min) % (spec.step ?? 1) === 0);
      spec.presets = all.length > 5 ? all.filter((v) => v >= 5).slice(0, 5) : all;
    } else if (spec.kind === "money") {
      const d = c.defaults[spec.key];
      if (d > 0) spec.presets = [...new Set([d / 2, d, d * 2, d * 4].map(niceAmount))].filter((v) => v >= spec.min && v <= spec.max);
    }
  }
}

export const calculatorBySlug = (slug) => CALCULATORS.find((c) => c.slug === slug) ?? null;
