/** Detailed Report — Returns & Risk section. */

import { h } from "../../../../design-system/components/dom.js";
import { DASH, formatInr } from "../../../shared/format.js";
import { benchmarkColumn, observations, returnsIntro, sourceNote, WHAT_THESE_MEAN } from "../detailed-copy.js";
import { byFund, num2, pct1, rich, sectionWriter, titleCase } from "./page-layout.js";

export function sectionReturnsRisk(stage, model, num, { suggestions } = {}) {
  const w = sectionWriter(stage, { eyebrow: `SECTION ${num}`, title: "Returns & Risk", footer: `SECTION ${num}` });
  w.block(h("p", { class: "dr-intro" }, returnsIntro(model)));

  const returnsByPeriod = new Map((model.portfolioReturns ?? []).map((r) => [r.period, r]));
  w.block(h("div", {},
    h("h2", { class: "dr-h" }, "PORTFOLIO RETURN VS BENCHMARK RETURN"),
    h("table", { class: "dr-table dr-ret" },
      h("thead", {}, h("tr", {}, h("th", {}, "PERIOD"), h("th", { class: "num" }, "PORTFOLIO"), h("th", { class: "num" }, benchmarkColumn(model.benchmarkName)), h("th", { class: "num" }, "EXCESS"))),
      h("tbody", {}, ["1Y", "3Y", "5Y"].map((period) => {
        const r = returnsByPeriod.get(period);
        const excess = r?.excess ?? null;
        return h("tr", {}, h("td", {}, period), h("td", { class: "num strong" }, pct1(r?.portfolio)),
          h("td", { class: "num muted" }, pct1(r?.benchmark)),
          h("td", { class: `num excess ${excess === null ? "" : excess >= 0 ? "up" : "down"}` }, excess === null ? DASH : `${excess >= 0 ? "+" : ""}${excess.toFixed(1)}%`));
      }))),
    h("div", { class: "dr-keys outline" }, h("span", {}, h("i", { class: "up" }), "Ahead of benchmark"), h("span", {}, h("i", { class: "down" }), "Behind benchmark"))));

  const r = model.risk;
  const riskRow = (label, p, b) => h("tr", {}, h("td", {}, label), h("td", { class: "num strong" }, p), h("td", { class: "num muted" }, b));
  w.block(h("div", { class: "dr-grid-risk" },
    h("div", {},
      h("h2", { class: "dr-h" }, "RISK MEASUREMENT (3-YEAR)"),
      h("table", { class: "dr-table dr-risk" },
        h("thead", {}, h("tr", {}, h("th", {}, "MEASURE (3-YEAR)"), h("th", { class: "num" }, "PORTFOLIO"), h("th", { class: "num" }, benchmarkColumn(model.benchmarkName)))),
        h("tbody", {},
          riskRow("Alpha", num2(r?.alpha), r?.benchmark ? "0.00" : DASH),
          riskRow("Beta", num2(r?.beta), num2(r?.benchmark?.beta)),
          riskRow("Standard Deviation", pct1(r?.stdDev), pct1(r?.benchmark?.stdDev)),
          riskRow("Sharpe Ratio", num2(r?.sharpe), num2(r?.benchmark?.sharpe))))),
    h("div", {},
      h("h2", { class: "dr-h" }, "WHAT THESE MEAN"),
      h("div", { class: "dr-meanings" }, WHAT_THESE_MEAN.map((item) =>
        h("div", { class: `dr-meaning is-${item.tone}` }, h("strong", {}, item.title), h("p", {}, item.text)))))));

  w.block(h("div", { class: "dr-obs-head" }, h("h2", {}, "Portfolio Observation"), h("span", { class: "dr-obs-line" }), h("span", { class: "dr-obs-tag" }, "AT A GLANCE")));
  w.block(h("div", { class: "dr-obs-grid" }, observations(model).map((card) =>
    h("div", { class: `dr-obs is-${card.tone}` },
      h("div", { class: "dr-obs-title" }, h("span", { class: "dr-obs-icon" }, card.icon), card.title),
      h("p", {}, rich(card.parts))))));

  // v2.5: one block — full exits (red) and partial exits (yellow), each with what is sold and why, then the total.
  const sellRows = model.holdings.groups.flatMap((group) => group.rows).filter((row) => row.verdict === "sell");
  const sells = byFund(sellRows.filter((row) => !row.call?.trim));
  const reductions = byFund(sellRows.filter((row) => row.call?.trim));
  if (sells.length || reductions.length) {
    const trimAmount = (row) => sellRows.filter((other) => other.isin === row.isin && other.call?.trim).reduce((s, other) => s + other.call.trim.amount, 0);
    const released = sells.reduce((s, row) => s + row.current, 0) + reductions.reduce((s, row) => s + trimAmount(row), 0);
    const name = (row) => [row.shortName ?? row.name, row.folios.length > 1 ? ` · ${row.folios.length} folios` : ""];
    const head = (...cells) => h("thead", {}, h("tr", {}, cells.map((c, i) => h("th", { class: i ? "num" : "" }, c))));
    w.block(h("div", { class: "dr-exits" },
      h("div", { class: "dr-exits-head" },
        h("div", { class: "dr-exits-title" }, "RECOMMENDED EXITS & PARTIAL EXITS"),
        h("div", { class: "dr-exits-keys" },
          h("span", { class: "is-full" }, h("i"), "Full exit — sell the whole holding"),
          h("span", { class: "is-partial" }, h("i"), "Partial exit — sell only the part shown; the rest stays invested"))),
      sells.length ? h("div", { class: "dr-exits-group is-full" },
        h("div", { class: "dr-exits-sub" }, `Full exit · ${sells.length} fund${sells.length > 1 ? "s" : ""}`),
        h("table", { class: "dr-exits-table" }, head("FUND", "CURRENT VALUE", "SHARE", "TO SELL"),
          h("tbody", {}, sells.map((row) => h("tr", {},
            h("td", {}, h("strong", {}, ...name(row)), h("div", { class: "dr-exits-why" }, exitWhy(row))),
            h("td", { class: "num" }, formatInr(row.current, { whole: true })),
            h("td", { class: "num" }, `${row.weightPct.toFixed(1)}%`),
            h("td", { class: "num strong" }, "All")))))) : null,
      reductions.length ? h("div", { class: "dr-exits-group is-partial" },
        h("div", { class: "dr-exits-sub" }, `Partial exit · ${reductions.length} fund${reductions.length > 1 ? "s" : ""}`),
        h("table", { class: "dr-exits-table" }, head("FUND", "SHARE NOW → AFTER", "TO SELL", "STAYS INVESTED"),
          h("tbody", {}, reductions.map((row) => {
            const { trim } = row.call;
            return h("tr", {},
              h("td", {}, h("strong", {}, ...name(row)), h("div", { class: "dr-exits-why" }, partialWhy(row))),
              h("td", { class: "num" }, `${trim.fromPct.toFixed(1)}% → ${trim.toPct.toFixed(1)}%`),
              h("td", { class: "num strong" }, formatInr(trimAmount(row), { whole: true })),
              h("td", { class: "num" }, formatInr(row.current - trimAmount(row), { whole: true })));
          })))) : null,
      h("p", { class: "dr-exits-total" }, h("strong", {}, `Money released: about ${formatInr(released, { whole: true })}. `),
        `It is reinvested as set out in the Suggestion Box${model.recommended ? " and the Prosperr Recommended Portfolio" : ""}. `
        + "Please check exit loads and capital-gains tax before redeeming; units still in an ELSS lock-in can be redeemed only when it ends.")));
  }
  // Folios left with less than one unit: a short note to close them too.
  if (model.leftovers?.length) {
    w.block(h("div", { class: "dr-leftover" },
      h("strong", {}, "Note: "),
      `${model.leftovers.length === 1 ? "This folio holds" : "These folios hold"} less than one unit — please redeem ${model.leftovers.length === 1 ? "it" : "them"} to close the folio${model.leftovers.length === 1 ? "" : "s"}: `,
      model.leftovers.map((l, i) => [i ? "; " : "", h("b", {}, titleCase(l.name)), ` (${l.folio ? `folio ${l.folio}, ` : ""}${l.units} units)`]),
      "."));
  }
  w.block(h("p", { class: "dr-source" }, sourceNote(model)));

  if (suggestions?.length) {
    const items = [...suggestions.filter((f) => (f.group ?? "info") !== "info"), ...suggestions.filter((f) => (f.group ?? "info") === "info")];
    w.block(h("div", { class: "dr-sbox" },
      h("div", { class: "dr-sbox-header" },
        h("span", { class: "dr-sbox-star" }, "★"),
        h("span", {}, "Suggestion Box")),
      h("div", { class: "dr-sbox-body" },
        ...items.map((f) => h("div", { class: "dr-sbox-item" },
          f.title ? h("div", { class: "dr-sbox-title" }, f.title) : null,
          h("p", { class: "dr-sbox-text" }, f.text),
          f.items?.length ? h("ul", { class: "dr-sbox-list" }, f.items.map((item) => h("li", {}, item))) : null)))));
  }
}

/** One short line on why only part of a fund is sold (v2.6: by the rule that cut it, or the advisor). */
function partialWhy(row) {
  const limit = row.call?.trim?.limit;
  if (limit === "advisor-partial") return "Partial sale agreed with your advisor.";
  if (limit === "count-phase") return "Fewer, stronger funds — half sold now, the rest at the next review.";
  if (limit === "mix") return "Its market-cap segment is above your risk mix — the weaker part is reduced.";
  if (limit === "amc") return "Its fund house is above the limit for one fund house — only the extra is sold.";
  return "Above its limit in the portfolio — reduced to the limit.";
}

/** One short line on why a fund is exited in full, from the basis of its call (client wording). */
function exitWhy(row) {
  const c = row.call ?? {};
  if (c.ruleId === "fit-small") return "Too small to make a difference — consolidated into stronger funds.";
  if (c.ruleId === "overlap-weaker") return "Largely the same stocks as a stronger fund you hold.";
  if (c.ruleId === "weakest-in-category") return "Behind a stronger fund of the same category you hold.";
  if (c.ruleId === "advisor-sell") return "Exit agreed with your advisor.";
  if (c.ruleId === "fit-exit") return "To bring the portfolio to fewer, stronger funds.";
  if (/weak in (its|their) categor/.test(c.reason ?? "")) return "Weak in its category — the money goes to the best fund we suggest.";
  if (c.grade === "WEAK" || /young-.*behind|no-recovery/.test(c.ruleId ?? "")) return "Behind its category and benchmark — no longer meets our criteria.";
  return "No longer fits the portfolio.";
}
