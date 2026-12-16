/**
 * "Change funds" — the admin's quarterly line-up editor (owner, 2026-12-11).
 *
 * lineupEditor(base, { selection, entry, helpers, onCancel, onSaved, onPreview }) → <form>
 *   base       the basket as defined (MODEL_PORTFOLIOS); entry = the saved line-up (codes + category changes) or null
 *   selection  { A, B } the funds shown now (to start from)
 *   helpers    { catName, assetClass, amcBadge, scoreTone, pct, num, scorecardHref }
 *   onPreview({ A, B, swaps, mix }) every change, at once: the page recalculates with these funds and mix (nothing saved)
 *   onSaved(picks)               after a successful save (admin login + edit password)
 *
 * Each line shows its weight, its category — which may be changed to another category of the same kind (lineup.js),
 * keeping the weight — and its fund, chosen from the category's TOP_PICKS best funds as ranked by the Fund Scorecard
 * (Gold: the top GOLD_TOP_N by 3-year return), each with rank, score and 3Y / 5Y returns. A saved fund that has left
 * the top list stays listed as the current pick.
 *
 * The basket's mix (owner, 2026-12-15): the asset split (equity / debt / hybrid / gold) and each equity line's share of
 * the equity, per option, in 2.5% steps — set in the "Basket mix" panel and on each line; both must add up to 100%.
 */

import { h } from "../../../design-system/components/dom.js";
import { Icon } from "../../../design-system/components/icons.js";
import { todayIso } from "../../shared/format.js";
import { saveModelPicks } from "../../shared/market-data.js";
import { GOLD_FOF_SLUG, GOLD_TOP_N } from "../../../calculation-engine/model-portfolio/config.js";
import { MIX_STEP, applyMix, applySwaps, lineKind, mixOf, swapChoices } from "../../../calculation-engine/model-portfolio/lineup.js";
import { weightMap } from "../../../calculation-engine/model-portfolio/weights.js";
import { categoryFunds, optionSlugs, selectionCodes } from "./portfolio-data.js";
import { nextQuarter, quarterLabel, quarterOf } from "./quarters.js";

export const TOP_PICKS = 10;   // funds offered per line (owner)
const PLAN = "Direct";

export function lineupEditor(base, { selection, entry, helpers, onCancel, onSaved, onPreview }) {
  const { catName, assetClass, amcBadge, scoreTone, pct, num, scorecardHref } = helpers;
  const swaps = { A: { ...(entry?.swaps?.A ?? {}) }, B: { ...(entry?.swaps?.B ?? {}) } };
  const startBasket = applySwaps(base, swaps);
  const choice = { A: selectionCodes(selection.A, optionSlugs(startBasket, "A")), B: selectionCodes(selection.B, optionSlugs(startBasket, "B")) };
  const mix = structuredClone(entry?.mix ?? mixOf(startBasket));
  const current = () => applyMix(applySwaps(base, swaps), mix);
  const weights = { A: {}, B: {} };
  const sum = (o) => Object.values(o).reduce((a, v) => a + v, 0);
  const mixOk = () => Math.abs(sum(mix.allocation) - 100) < 1e-9 && Math.abs(sum(mix.A) - 100) < 1e-9 && Math.abs(sum(mix.B) - 100) < 1e-9 && mix.allocation.equity > 0;
  const computeWeights = () => { const b = current(); weights.A = weightMap(b, "A", b.allocation); weights.B = weightMap(b, "B", b.allocation); };
  computeWeights();
  let openList = null;   // the one fund list open at a time

  const today = quarterOf(todayIso());
  const quarter = h("select", { class: "ds-input", "aria-label": "Quarter" }, [today, nextQuarter(today)].map((q) => h("option", { value: q }, quarterLabel(q))));
  const password = h("input", { class: "ds-input", type: "password", autocomplete: "current-password", placeholder: "Edit password", "aria-label": "Edit password" });
  const message = h("p", { class: "mp-edit-msg", role: "status" });
  const saveBtn = h("button", { type: "submit", class: "mp-btn is-primary" }, Icon("lock", { size: 14 }), " Save for this quarter");

  const preview = () => {
    if (!mixOk()) {
      message.textContent = "The mix must add up to 100% (asset split, and each option's equity shares) before it can be previewed or saved.";
      message.dataset.tone = "warn";
      return;
    }
    message.textContent = "Preview — every figure below uses the line-up and mix chosen here. Save to fix it for the quarter.";
    message.dataset.tone = "info";
    onPreview({ A: { ...choice.A }, B: { ...choice.B }, swaps: { A: { ...swaps.A }, B: { ...swaps.B } }, mix: structuredClone(mix) });
  };
  /** After a mix change: new weights everywhere, the panel's totals, then the preview. */
  const mixChanged = () => { computeWeights(); for (const k of ["A", "B"]) for (const redrawLine of lines[k]) redrawLine(); drawMix(); preview(); };

  // ---- a − value + stepper in 2.5% steps ----
  const stepper = (get, set, label) => {
    const value = h("b", { class: "mpe-step-value" }, `${num(get())}%`);
    const change = (d) => { const v = Math.min(100, Math.max(0, Math.round((get() + d) / MIX_STEP) * MIX_STEP)); if (v === get()) return; set(v); value.textContent = `${num(v)}%`; mixChanged(); };
    return h("span", { class: "mpe-step", role: "group", "aria-label": label },
      h("button", { type: "button", "aria-label": `${label}: less`, onclick: () => change(-MIX_STEP) }, "−"), value,
      h("button", { type: "button", "aria-label": `${label}: more`, onclick: () => change(MIX_STEP) }, "+"));
  };

  // ---- the "Basket mix" panel ----
  const mixBox = h("section", { class: "mpe-mix" });
  const SPLIT = [["equity", "Equity", "equity"], ["defensive", "Debt", "debt"], ["hybrid", "Hybrid", "hybrid"], ["gold", "Gold", "commodity"]];
  const total = (v, label) => h("span", { class: `mpe-total${Math.abs(v - 100) < 1e-9 ? " is-ok" : " is-off"}` }, Math.abs(v - 100) < 1e-9 ? `${label} 100% ✓` : `${label} ${num(v)}% — needs 100%`);
  function drawMix() {
    mixBox.replaceChildren(
      h("div", { class: "mpe-mix-head" },
        h("div", {}, h("h4", {}, "Basket mix"), h("p", {}, "The asset split of the whole basket. Each equity line's share of the equity is set on the line itself (“of equity”).")),
        h("button", { type: "button", class: "mp-btn is-ghost is-small", onclick: () => { Object.assign(mix, structuredClone(mixOf(applySwaps(base, swaps)))); mixChanged(); } }, Icon("refresh", { size: 13 }), " Back to the standard mix")),
      h("div", { class: "mpe-split" }, SPLIT.map(([k, label, cls]) => h("div", { class: `mpe-split-item is-${cls}` },
        h("span", {}, label), stepper(() => mix.allocation[k], (v) => { mix.allocation[k] = v; }, `${label} share of the basket`)))),
      h("div", { class: "mpe-totals" }, total(sum(mix.allocation), "Asset split"), total(sum(mix.A), "Option A equity"), total(sum(mix.B), "Option B equity")));
  }

  // ---- one line: weight · category · fund ----
  function line(key, slot) {
    const box = h("div", { class: "mpe-line" });
    const draw = () => {
      const slug = swaps[key][slot] ?? slot;
      const kind = lineKind(base, key, slot);
      const cls = assetClass(slug);
      const w = weights[key][slug] ?? weights[key][slot] ?? 0;
      // Category: changeable for equity and hybrid lines.
      let category;
      if (kind === "fixed") {
        category = h("span", { class: `mpe-cat is-${cls} is-fixed`, title: "This line's category is fixed" }, catName(slug));
      } else {
        const select = h("select", { class: `mpe-cat is-${cls}`, "aria-label": `Option ${key}: category of this line` },
          swapChoices(base, key, slot, swaps).map((s) => h("option", { value: s, selected: s === slug }, s === slot ? `${catName(s)}` : catName(s))));
        select.addEventListener("change", () => {
          const next = select.value;
          delete choice[key][slug];
          if (next === slot) delete swaps[key][slot]; else swaps[key][slot] = next;
          computeWeights();
          openList = null;
          draw();
          for (const other of lines[key]) if (other !== redraw) other();   // the other lines' category lists change too
          // The new category's best fund, then the preview.
          categoryFunds(next, PLAN).then((list) => {
            const first = (list.funds ?? [])[0] ?? (list.all ?? [])[0];
            if (first) choice[key][next] = first.code;
            draw();
            preview();
          });
        });
        category = select;
      }
      const changed = kind !== "fixed" && slug !== slot;
      const share = kind === "equity" && slot in mix[key]
        ? h("span", { class: "mpe-share" }, stepper(() => mix[key][slot], (v) => { mix[key][slot] = v; }, `Option ${key}: ${catName(slug)} share of equity`), h("small", {}, "of equity"))
        : null;
      const head = h("div", { class: "mpe-line-head" },
        h("span", { class: `mpe-weight is-${cls}${w ? "" : " is-zero"}`, title: "Share of the whole basket" }, `${num(w)}%`),
        category,
        changed ? h("span", { class: "mpe-was", title: "Category changed for this quarter" }, `instead of ${catName(slot)}`,
          h("button", { type: "button", class: "mpe-undo", title: `Back to ${catName(slot)}`, "aria-label": `Back to ${catName(slot)}`, onclick: () => {
            delete choice[key][slug]; delete swaps[key][slot];
            categoryFunds(slot, PLAN).then((list) => { const first = (list.funds ?? [])[0]; if (first) choice[key][slot] = first.code; draw(); preview(); });
            draw();
          } }, Icon("refresh", { size: 12 }))) : null,
        share);

      // Fund: the selected one as a button; its list of the category's best funds opens below.
      const picker = h("button", { type: "button", class: "mpe-pick", "aria-expanded": String(openList === box), disabled: true }, h("span", { class: "mpe-pick-name" }, "Loading funds…"));
      const listBox = h("div", { class: "mpe-list", role: "listbox", "aria-label": `${catName(slug)} — best funds`, hidden: openList !== box });
      box.replaceChildren(head, picker, listBox);

      categoryFunds(slug, PLAN).then((list) => {
        if ((swaps[key][slot] ?? slot) !== slug) return;   // the category changed meanwhile
        const gold = slug === GOLD_FOF_SLUG;
        const top = (list.funds ?? []).slice(0, gold ? GOLD_TOP_N : TOP_PICKS);
        const current = choice[key][slug];
        const kept = current && !top.some((f) => f.code === current) ? (list.all ?? []).filter((f) => f.code === current) : [];
        const chosen = [...top, ...kept].find((f) => f.code === current) ?? null;
        if (!top.length && !kept.length) {
          picker.replaceChildren(h("span", { class: "mpe-pick-name is-empty" }, list.reason ?? "No fund available in this category"));
          return;
        }
        picker.disabled = false;
        picker.replaceChildren(...fundFace(chosen, gold, true));
        picker.onclick = () => {
          const opening = openList !== box;
          openList = opening ? box : null;
          for (const k of ["A", "B"]) for (const redrawLine of lines[k]) redrawLine.toggle?.();
          listBox.hidden = !opening; picker.setAttribute("aria-expanded", String(opening));
        };
        const row = (f, note) => h("button", { type: "button", role: "option", class: `mpe-row${f.code === current ? " is-on" : ""}`, "aria-selected": String(f.code === current),
          onclick: () => { choice[key][slug] = f.code; openList = null; draw(); preview(); } }, ...fundFace(f, gold, false, note));
        const href = scorecardHref(slug);
        // Every listed fund of the category is one click away (owner, 2026-12-16): "Show all" + a name filter.
        const all = list.all?.length ? list.all : list.funds ?? [];
        let showAll = false, q = "";
        const rowsBox = h("div", { class: "mpe-rows" });
        const filter = h("input", { type: "search", class: "ds-input mpe-filter", placeholder: `Filter ${all.length} ${catName(slug)} funds…`, hidden: true, "aria-label": "Filter funds",
          onkeydown: (e) => { if (e.key === "Enter") e.preventDefault(); },   // inside the editor's form: never submit
          oninput: (e) => { q = e.target.value.trim().toLowerCase(); drawRows(); } });
        const more = all.length > top.length ? h("button", { type: "button", class: "mpe-more", onclick: () => { showAll = !showAll; filter.hidden = !showAll; if (showAll) filter.focus(); else { q = ""; filter.value = ""; } drawRows(); } }, `Show all ${all.length} funds`) : null;
        const drawRows = () => {
          if (more) more.textContent = showAll ? "Show the top list only" : `Show all ${all.length} funds`;
          const shown = showAll ? all.filter((f) => !q || f.name.toLowerCase().includes(q)) : null;
          rowsBox.replaceChildren(...(shown
            ? (shown.length ? shown.map((f) => row(f, f.score === null || f.score === undefined ? (gold ? null : "Not rated by the Scorecard (too young or outside its conditions)") : null)) : [h("p", { class: "mpe-none" }, "No fund matches.")])
            : [...top.map((f) => row(f)), ...kept.map((f) => row(f, "Current pick — no longer in the top list"))]));
        };
        drawRows();
        listBox.replaceChildren(
          h("div", { class: "mpe-list-head" },
            h("span", {}, gold ? `Top ${GOLD_TOP_N} Gold Funds of Funds by 3-year return` : `Top ${top.length} of ${list.funds?.length ?? top.length} rated ${catName(slug)} funds · Fund Scorecard ranking`),
            h("span", { class: "mpe-list-links" }, more, href ? h("a", { href, class: "mpe-sc-link" }, "Open in Fund Scorecard ", Icon("arrowRight", { size: 12 })) : null)),
          filter,
          h("div", { class: "mpe-cols", "aria-hidden": "true" }, h("span", {}, "Rank"), h("span", {}, "Fund"), h("span", {}, gold ? "" : "Score"), h("span", {}, "3Y"), h("span", {}, "5Y")),
          rowsBox);
      });
    };
    const redraw = () => draw();
    redraw.toggle = () => { if (openList !== box) { const l = box.querySelector(".mpe-list"); const b = box.querySelector(".mpe-pick"); if (l) l.hidden = true; b?.setAttribute("aria-expanded", "false"); } };
    lines[key].push(redraw);
    draw();
    return box;
  }

  /** Rank · fund (fund house) · score · 3Y · 5Y — the same columns in the button and in the list. */
  function fundFace(f, gold, asButton, note) {
    if (!f) return [h("span", { class: "mpe-pick-name is-empty" }, "Choose a fund"), asButton ? h("span", { class: "mpe-chev" }, Icon("arrowDown", { size: 14 })) : null];
    const score = f.score !== null && f.score !== undefined ? Math.round(f.score) : null;
    return [
      h("span", { class: `mpe-rank${f.rank ? "" : " is-none"}` }, f.rank ? `#${f.rank}` : "—"),
      h("span", { class: "mpe-fund" }, f.amc ? amcBadge(f.amc) : null, h("span", { class: "mpe-fund-text" }, h("b", {}, f.name), note ? h("small", {}, note) : null)),
      gold || score === null ? h("span", { class: "mpe-score is-none" }, gold ? "" : "—") : h("span", { class: `mpe-score is-${scoreTone(score)}` }, String(score)),
      h("span", { class: "mpe-ret" }, pct(f.r3y)),
      h("span", { class: "mpe-ret" }, pct(f.r5y)),
      asButton ? h("span", { class: "mpe-chev" }, Icon("arrowDown", { size: 14 })) : null,
    ];
  }

  const lines = { A: [], B: [] };
  const column = (key) => h("div", { class: `mpe-col is-${key.toLowerCase()}` },
    h("h4", {}, h("span", { class: "mp-option-letter" }, key), h("span", {}, h("b", {}, base.equityOptions[key].shortName), h("small", {}, base.equityOptions[key].label))),
    ...optionSlugs(base, key).map((slot) => line(key, slot)));

  const form = h("form", { class: "mp-card mp-edit mpe" },
    h("div", { class: "mp-card-head" }, h("div", {},
      h("h3", {}, `Change the funds — ${base.name}`),
      h("p", {}, `Set the basket mix, then each line. Pick a fund from its category's ${TOP_PICKS} best (ranked exactly as on the Fund Scorecard: rank, score, 3Y and 5Y returns) — or “Show all” for every fund of the category, or change the line's category — e.g. Focused instead of Value — and pick from that category. Every change is previewed below at once; once saved, every open page — admin and team — shows it within seconds.`))),
    mixBox,
    h("div", { class: "mpe-grid" }, column("A"), column("B")),
    h("div", { class: "mp-edit-foot" },
      h("label", {}, h("span", {}, "Quarter"), quarter),
      h("label", {}, h("span", {}, "Edit password"), password),
      h("div", { class: "mp-edit-actions" }, h("button", { type: "button", class: "mp-btn is-ghost", onclick: onCancel }, "Cancel"), saveBtn)),
    message);

  drawMix();

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!mixOk()) { message.textContent = "The mix must add up to 100% before saving."; message.dataset.tone = "warn"; return; }
    if (!password.value) { message.textContent = "Please enter the edit password."; message.dataset.tone = "warn"; password.focus(); return; }
    saveBtn.disabled = true; message.textContent = "Saving…"; message.dataset.tone = "";
    const r = await saveModelPicks({ basketId: base.id, quarter: quarter.value, A: choice.A, B: choice.B, swaps, mix }, password.value);
    password.value = "";
    saveBtn.disabled = false;
    if (r.error) { message.textContent = r.error; message.dataset.tone = "warn"; return; }
    onSaved(r.picks);
  });
  return form;
}
