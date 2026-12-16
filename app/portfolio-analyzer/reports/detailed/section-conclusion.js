/** Detailed Report — Conclusion & Recommendation section. */

import { h } from "../../../../design-system/components/dom.js";
import { formatDate, formatInr } from "../../../shared/format.js";
import { fundCommentary } from "../detailed-copy.js";
import { badge, byFund, isPartial, sectionWriter, VERDICT_TEXT } from "./page-layout.js";

export function sectionConclusion(stage, model, num) {
  const vs = model.verdictSummary;
  const plural = (n) => `${n} fund${n === 1 ? "" : "s"}`;

  const w = sectionWriter(stage, { eyebrow: `SECTION ${num}`, title: "Conclusion & Recommendation", footer: `SECTION ${num}` });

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

  w.block(h("p", { class: "dr-intro" }, "Our view on each holding — ",
    h("strong", { class: "up" }, "Invest"), " (add more), ", h("strong", { class: "info" }, "Hold"), " (stay invested, no new money), ",
    h("strong", { class: "down" }, "Sell"), " (exit in full) or ", h("strong", { class: "warn" }, "Partial sell"), " (sell only the part above a limit).",
    model.logic?.asOf ? h("span", { class: "dr-logic-stamp" }, ` Based on fund data up to ${formatDate(model.logic.asOf)}.`) : null));

  const rank = (row) => (row.verdict === "invest" ? 0 : row.verdict === "hold" ? 1 : isPartial(row) ? 2 : row.verdict === "sell" ? 3 : 4);
  const rows = byFund(model.holdings.groups.flatMap((group) => group.rows))
    .sort((p, q) => rank(p) - rank(q) || (p.shortName ?? p.name).localeCompare(q.shortName ?? q.name, "en", { sensitivity: "base" }));
  for (const row of rows) {
    w.block(h("div", { class: `dr-verdict is-${isPartial(row) ? "partial" : row.verdict ?? "none"}` },
      h("div", { class: "dr-verdict-badge" }, badge(row.verdict, row)),
      h("div", {},
        h("div", { class: "dr-verdict-head" },
          h("strong", {}, row.shortName ?? row.name, row.folioNote ? h("span", { class: "dr-folio" }, ` (${row.folioNote})`) : null)),
        h("p", {}, fundCommentary(row, row.verdict, { hasRecommended: Boolean(model.recommended) })))));
  }
}
