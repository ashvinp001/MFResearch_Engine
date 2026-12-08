/** Detailed Report — Conclusion & Recommendation section. */

import { h } from "../../../../design-system/components/dom.js";
import { formatDate, formatInr } from "../../../shared/format.js";
import { fundCommentary } from "../detailed-copy.js";
import { badge, byFund, isPartial, sectionWriter, VERDICT_TEXT } from "./page-layout.js";

// The Suggestion Box groups (v2.5), in order — the same as on the Recommendation screen.
const FLAG_GROUPS = [
  { id: "action", label: "What we recommend doing", icon: "1" },
  { id: "balance", label: "Limits and balance", icon: "2" },
  { id: "info", label: "Good to know", icon: "3" },
];
const CALL_WORD = { invest: "Invest", hold: "Hold", sell: "Sell" };

export function sectionConclusion(stage, model, num) {
  const w = sectionWriter(stage, { eyebrow: `SECTION ${num}`, title: "Conclusion & Recommendation", footer: `SECTION ${num}` });

  // Opening summary: Invest / Hold / Sell — count, value and share of the portfolio.
  const vs = model.verdictSummary;
  const plural = (n) => `${n} fund${n === 1 ? "" : "s"}`;
  w.block(h("div", { class: "dr-vsum" },
    h("div", { class: "dr-vsum-eyebrow" }, "PROSPERR RECOMMENDATION"),
    h("h2", { class: "dr-vsum-title" }, "Invest, Hold or Sell — fund by fund"),
    h("div", { class: "dr-vsum-rule" }),
    h("div", { class: "dr-vsum-tiles" }, ["invest", "hold", "sell"].map((verdict) =>
      h("div", { class: `dr-vsum-tile is-${verdict}` },
        h("div", { class: "dr-vsum-name" }, VERDICT_TEXT[verdict]),
        h("div", { class: "dr-vsum-count" }, plural(vs[verdict].count)),
        h("div", { class: "dr-vsum-value" }, formatInr(vs[verdict].value)),
        h("div", { class: "dr-vsum-share" }, `${(vs[verdict].share * 100).toFixed(1)}% of portfolio`),
        verdict === "sell" && vs.sell.count
          ? h("div", { class: "dr-vsum-note" }, vs.sell.partial
            ? `${vs.sell.partial} partial · about ${formatInr(vs.sell.released, { whole: true })} to sell`
            : `about ${formatInr(vs.sell.released, { whole: true })} to sell`)
          : null)))));

  // v2.5: the Suggestion Box comes first, in full view — it is where the portfolio-level actions are.
  suggestionBox(w, model.suggestions ?? []);

  w.block(h("p", { class: "dr-intro" }, "Our view on each holding — ",
    h("strong", { class: "up" }, "Invest"), " (add more), ", h("strong", { class: "info" }, "Hold"), " (stay invested, no new money), ",
    h("strong", { class: "down" }, "Sell"), " (exit in full) or ", h("strong", { class: "warn" }, "Partial sell"), " (sell only the part above a limit). ",
    "Each fund's own call is the same for every client; where this portfolio needs a different action, both are shown.",
    model.logic ? h("span", { class: "dr-logic-stamp" }, ` Prosperr Recommendation Logic v${model.logic.version}${model.logic.asOf ? `, on fund data up to ${formatDate(model.logic.asOf)}` : ""}.`) : null));

  // Grouped in the order Invest → Hold → Partial sell → Sell (then any fund without a verdict), alphabetical within each.
  const rank = (row) => (row.verdict === "invest" ? 0 : row.verdict === "hold" ? 1 : isPartial(row) ? 2 : row.verdict === "sell" ? 3 : 4);
  const rows = byFund(model.holdings.groups.flatMap((group) => group.rows))
    .sort((p, q) => rank(p) - rank(q) || (p.shortName ?? p.name).localeCompare(q.shortName ?? q.name, "en", { sensitivity: "base" }));
  for (const row of rows) {
    const fundCall = row.call?.fund?.call;
    const differs = fundCall && CALL_WORD[fundCall] && fundCall !== row.verdict;
    w.block(h("div", { class: `dr-verdict is-${isPartial(row) ? "partial" : row.verdict ?? "none"}` },
      h("div", { class: "dr-verdict-badge" }, badge(row.verdict, row)),
      h("div", {},
        h("div", { class: "dr-verdict-head" },
          h("strong", {}, row.shortName ?? row.name, row.folioNote ? h("span", { class: "dr-folio" }, ` (${row.folioNote})`) : null),
          differs ? h("span", { class: "dr-fund-call", title: "The fund on its own record" }, `Fund call: ${CALL_WORD[fundCall]} · for this portfolio: ${isPartial(row) ? "Partial sell" : CALL_WORD[row.verdict]}`) : null),
        h("p", {}, fundCommentary(row, row.verdict, { hasRecommended: Boolean(model.recommended) })))));
  }
}

/** The Suggestion Box: grouped, titled points (portfolio-fit.js suggestionBox) in a panel that stands out on the page. */
function suggestionBox(w, flags) {
  if (!flags.length) return;
  const groups = FLAG_GROUPS.map((g) => ({ ...g, list: flags.filter((f) => (f.group ?? "info") === g.id) })).filter((g) => g.list.length);
  w.block(h("div", { class: "dr-sbox-head" },
    h("span", { class: "dr-sbox-icon" }, "★"),
    h("div", {},
      h("div", { class: "dr-sbox-title" }, "SUGGESTION BOX"),
      h("div", { class: "dr-sbox-sub" }, "The key actions for your portfolio as a whole — please read these with the fund-by-fund view below."))));
  for (const g of groups) {
    w.block(h("div", { class: `dr-sbox is-${g.id}` },
      h("div", { class: "dr-sbox-group" }, h("span", { class: "dr-sbox-num" }, g.icon), g.label.toUpperCase()),
      h("ol", { class: "dr-sbox-list" }, g.list.map((f) => h("li", {},
        f.title ? h("strong", { class: "dr-sbox-item-title" }, f.title) : null,
        h("span", {}, f.text),
        f.items?.length ? h("ul", { class: "dr-sbox-items" }, f.items.map((item) => h("li", {}, item))) : null)))));
  }
}
