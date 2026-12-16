/**
 * Portfolio Builder — the glass pop-up asked before the PDF is made.
 *
 * builderDialog() → { element, open({ portfolios, activeId }) →
 *   Promise<{ clientName, basketId, keys, plans: [{ mode: "lumpsum" | "sip", amount }] } | null> }
 *   keys: ["A", "B"] | ["A"] | ["B"] — the options the PDF shows; plans: Lumpsum, Monthly SIP or both, with their amounts.
 * Each open fills in the last entries (owner, 2026-12-11): the options, how to invest and the amounts
 * are remembered in this browser; the client's name only until the browser is closed (sessionStorage), so no client
 * detail stays on the PC. The basket is always the one being viewed. Conveniences only: the page works without storage.
 */

import { h } from "../../../design-system/components/dom.js";
import { Icon } from "../../../design-system/components/icons.js";

const LAST_KEY = "prosperr-builder-last";          // { keys, invest, lumpsum, sip } — no client detail
const CLIENT_KEY = "prosperr-builder-client";      // this browser session only
const MAX_NAME = 80;
const MAX_AMOUNT = 1e10;   // ₹1,000 crore: anything above is a typing mistake
const MIN_AMOUNT = { lumpsum: 1000, sip: 100 };
const clean = (v) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, MAX_NAME);
const readLast = () => { try { return JSON.parse(localStorage.getItem(LAST_KEY) ?? "null") ?? {}; } catch { return {}; } };
const saveLast = (last) => { try { localStorage.setItem(LAST_KEY, JSON.stringify(last)); } catch { /* storage unavailable */ } };
const readClient = () => { try { return sessionStorage.getItem(CLIENT_KEY) ?? ""; } catch { return ""; } };
const saveClient = (name) => { try { sessionStorage.setItem(CLIENT_KEY, name); } catch { /* storage unavailable */ } };

export function builderDialog() {
  let resolve = null;
  const client = h("input", { class: "ds-input", id: "mpb-client", maxlength: MAX_NAME, autocomplete: "off", placeholder: "e.g. Priya Kapoor" });
  const basket = h("select", { class: "ds-input", id: "mpb-basket" });
  const optionsGroup = h("div", { class: "mpb-dlg-seg", role: "radiogroup", "aria-label": "Options in the PDF" });
  const error = h("p", { class: "mpb-dlg-error", role: "alert", hidden: true });
  let keys = ["A", "B"];
  let invest = "lumpsum";
  const amount = {
    lumpsum: h("input", { class: "ds-input", id: "mpb-lumpsum", type: "number", min: String(MIN_AMOUNT.lumpsum), step: "any", inputmode: "numeric", placeholder: "e.g. 500000", value: "500000" }),
    sip: h("input", { class: "ds-input", id: "mpb-sip", type: "number", min: String(MIN_AMOUNT.sip), step: "any", inputmode: "numeric", placeholder: "e.g. 25000", value: "25000" }),
  };
  const amountFields = h("div", { class: "mpb-dlg-amounts" });
  const investGroup = h("div", { class: "mpb-dlg-seg", role: "radiogroup", "aria-label": "How to invest" });
  const INVEST = [{ key: "lumpsum", label: "Lumpsum" }, { key: "sip", label: "Monthly SIP" }, { key: "both", label: "Both" }];
  const drawInvest = () => {
    investGroup.replaceChildren(...INVEST.map((o) => h("button", { type: "button", role: "radio", "aria-checked": String(o.key === invest), class: o.key === invest ? "is-on" : "",
      onclick: () => { invest = o.key; drawInvest(); } }, o.label)));
    amountFields.replaceChildren(
      ...(invest !== "sip" ? [field("Lumpsum amount (₹)", amount.lumpsum, "wallet")] : []),
      ...(invest !== "lumpsum" ? [field("Monthly SIP amount (₹)", amount.sip, "calendar")] : []));
  };

  const OPTIONS = [{ label: "Both options", keys: ["A", "B"] }, { label: "Option A", keys: ["A"] }, { label: "Option B", keys: ["B"] }];
  const drawOptions = () => optionsGroup.replaceChildren(...OPTIONS.map((o) => {
    const on = o.keys.join() === keys.join();
    return h("button", { type: "button", role: "radio", "aria-checked": String(on), class: on ? "is-on" : "", onclick: () => { keys = o.keys; drawOptions(); } }, o.label);
  }));

  let isCustom = false;
  const element = h("dialog", { class: "mpb-dlg", "aria-labelledby": "mpb-dlg-title" });
  const finish = (value) => {
    if (element.open) element.close();
    resolve?.(value);
    resolve = null;
  };
  const field = (label, input, icon) => h("label", { class: "mpb-dlg-field", for: input.id }, h("span", {}, Icon(icon, { size: 14 }), label), input);

  const subtitle = h("p", { class: "mpb-dlg-text" });
  const basketField = field("Basket", basket, "layers");
  const optionsField = h("div", { class: "mpb-dlg-field" }, h("span", {}, Icon("list", { size: 14 }), "Options in the PDF"), optionsGroup);
  const form = h("form", { method: "dialog" },
    h("div", { class: "mpb-dlg-head" },
      h("span", { class: "mpb-dlg-icon" }, Icon("file", { size: 22 })),
      h("div", {}, h("div", { class: "ds-eyebrow" }, "Portfolio Builder"), h("h2", { id: "mpb-dlg-title" }, "Create the client PDF")),
      h("button", { type: "button", class: "app-icon-btn", "aria-label": "Close", onclick: () => finish(null) }, Icon("x", { size: 20 }))),
    subtitle,
    field("Client name", client, "user"),
    basketField,
    optionsField,
    h("div", { class: "mpb-dlg-field" }, h("span", {}, Icon("invested", { size: 14 }), "How to invest"), investGroup),
    amountFields,
    error,
    h("div", { class: "mpb-dlg-actions" },
      h("button", { type: "button", class: "ds-btn", onclick: () => finish(null) }, "Cancel"),
      h("button", { type: "submit", class: "ds-btn ds-btn-primary" }, Icon("download", { size: 16 }), " Generate PDF")));

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const clientName = clean(client.value);
    if (!clientName) {
      error.textContent = "Please enter the client's name.";
      error.hidden = false;
      client.focus();
      return;
    }
    const modes = invest === "both" ? ["lumpsum", "sip"] : [invest];
    const plans = modes.map((mode) => ({ mode, amount: Math.round(Number(amount[mode].value)) }));
    const bad = plans.find((x) => !Number.isFinite(x.amount) || x.amount < MIN_AMOUNT[x.mode] || x.amount > MAX_AMOUNT);
    if (bad) {
      error.textContent = bad.mode === "sip" ? `Please enter a monthly SIP amount of at least ₹${MIN_AMOUNT.sip}.` : `Please enter a lumpsum amount of at least ₹${MIN_AMOUNT.lumpsum.toLocaleString("en-IN")}.`;
      error.hidden = false;
      amount[bad.mode].focus();
      return;
    }
    saveClient(clientName);
    saveLast({ keys, invest, lumpsum: amount.lumpsum.value, sip: amount.sip.value });
    finish(isCustom ? { clientName, plans } : { clientName, basketId: basket.value, keys, plans });
  });
  element.addEventListener("cancel", (event) => { event.preventDefault(); finish(null); });
  element.addEventListener("click", (event) => { if (event.target === element) finish(null); });   // click outside
  element.append(form);

  function open({ portfolios, activeId, custom = false } = {}) {
    isCustom = custom;
    basketField.hidden = custom;
    optionsField.hidden = custom;
    subtitle.textContent = custom
      ? "These details go on the cover of your Custom Portfolio PDF."
      : "These details go on the cover. The PDF uses the basket as it is set on this page, including any Debt or Commodity switch.";
    if (!custom) {
      basket.replaceChildren(...portfolios.map((p) => h("option", { value: p.id }, `${p.name} · ${p.horizon}`)));
      basket.value = activeId ?? portfolios[0].id;
    }
    if (!client.value) client.value = readClient();
    const last = readLast();
    if (!custom) {
      const validKeys = [["A", "B"], ["A"], ["B"]].find((k) => k.join() === (last.keys ?? []).join());
      keys = validKeys ?? ["A", "B"];
    }
    if (["lumpsum", "sip", "both"].includes(last.invest)) invest = last.invest;
    for (const mode of ["lumpsum", "sip"]) {
      const v = Number(last[mode]);
      if (Number.isFinite(v) && v >= MIN_AMOUNT[mode] && v <= MAX_AMOUNT) amount[mode].value = String(Math.round(v));
    }
    error.hidden = true;
    if (!custom) drawOptions();
    drawInvest();
    element.showModal();
    (!client.value ? client : element.querySelector("button[type=submit]")).focus();
    return new Promise((r) => { resolve = r; });
  }
  return { element, open };
}
