/**
 * Inputs and number formats for the Calculators page (owner, 2026-12-15). Every field pairs a typed box with a slider
 * and a one-line hint in plain words, so anyone can tell what to fill; amounts also show in words (₹25 lakh).
 *
 *   field(spec, value, onChange) → element      spec: { key, label, hint, kind, min, max, step, options?, note? }
 *     auto(allValues) → a value worked out from the other inputs (stored units): the field follows it until the user types
 *       or drags, and an "Auto" chip brings it back. Whether it is following is kept as allValues[key + "Auto"] (false = own figure).
 *     presets: one-tap choices in shown units (₹ amounts, 12 for 12 %, years) — chips under the slider
 *     note(value, allValues) → text shown beside the hint, e.g. the calendar years "2026 – 2040"; element.refresh(values)
 *     redraws it when another input it depends on changes (an age).
 *     kind "money"  ₹ amount, slider on a log scale (₹1,000 … ₹10 crore move evenly)
 *          "pct"    percent shown as 12 and stored as 0.12
 *          "years" / "age" / "count"   whole numbers
 *          "segment"  a row of choices (options: [{ value, label }])
 *   money(v) ₹12,34,567 · compact(v) ₹12.35 L · pct(v) 12.00% · yrs(v) "7 yrs 3 mo" · words(v) "₹12.3 lakh"
 */

import { h } from "../../../design-system/components/dom.js";
import { Icon } from "../../../design-system/components/icons.js";

const inrWhole = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 0 });

export const money = (v) => (Number.isFinite(v) ? `${v < 0 ? "−" : ""}₹${inrWhole.format(Math.abs(Math.round(v)))}` : "—");
export const compact = (v) => {
  if (!Number.isFinite(v)) return "—";
  const a = Math.abs(v), s = v < 0 ? "−" : "";
  if (a >= 1e7) return `${s}₹${(a / 1e7).toFixed(a >= 1e9 ? 0 : 2)} Cr`;
  if (a >= 1e5) return `${s}₹${(a / 1e5).toFixed(2)} L`;
  if (a >= 1e3) return `${s}₹${(a / 1e3).toFixed(a >= 1e4 ? 0 : 1)}K`;
  return `${s}₹${Math.round(a)}`;
};
/** Axis labels: short, no decimals that add nothing. */
export const axisMoney = (v) => {
  const a = Math.abs(v), s = v < 0 ? "−" : "";
  if (a >= 1e7) return `${s}₹${+(a / 1e7).toFixed(2)} Cr`;
  if (a >= 1e5) return `${s}₹${+(a / 1e5).toFixed(1)} L`;
  if (a >= 1e3) return `${s}₹${+(a / 1e3).toFixed(0)}K`;
  return `${s}₹${Math.round(a)}`;
};
export const pct = (v, digits = 2) => (Number.isFinite(v) ? `${(v * 100).toFixed(digits)}%` : "—");
export const yrs = (years) => {
  if (!Number.isFinite(years)) return "Never";
  const m = Math.round(years * 12), y = Math.floor(m / 12), r = m % 12;
  return [y ? `${y} yr${y === 1 ? "" : "s"}` : "", r ? `${r} mo` : ""].filter(Boolean).join(" ") || "0 mo";
};
export const words = (v) => {
  if (!Number.isFinite(v) || v === 0) return "";
  const a = Math.abs(v);
  const trim = (x) => String(+x.toFixed(2));
  if (a >= 1e7) return `₹${trim(a / 1e7)} crore`;
  if (a >= 1e5) return `₹${trim(a / 1e5)} lakh`;
  if (a >= 1e3) return `₹${trim(a / 1e3)} thousand`;
  return `₹${Math.round(a)}`;
};

const UNIT = { pct: "%", years: "yrs", age: "yrs", count: "" };
const KIND_ICON = { money: "wallet", pct: "trend", years: "calendar", age: "user", count: "list" };

function parse(text) {
  const n = Number(String(text).replace(/[,₹%\s]/g, ""));
  return text.trim() === "" || !Number.isFinite(n) ? null : n;
}

export function field(spec, value, onChange, values = {}) {
  if (spec.kind === "segment") return segment(spec, value, onChange);
  const isPct = spec.kind === "pct", isMoney = spec.kind === "money";
  const shown = (v) => (isPct ? +(v * 100).toFixed(4) : v);
  const stored = (v) => (isPct ? v / 100 : v);
  const min = spec.min ?? 0, max = spec.max ?? 100;           // in shown units
  const display = (v) => (isMoney ? inrWhole.format(v) : String(v));

  // Slider: log scale for amounts, linear otherwise.
  const logMin = Math.log(Math.max(min, 1)), logMax = Math.log(max);
  const toSlider = (v) => (isMoney ? Math.round(((Math.log(Math.max(v, Math.max(min, 1))) - logMin) / (logMax - logMin)) * 1000) : v);
  const fromSlider = (s) => {
    if (!isMoney) return Number(s);
    const raw = Math.exp(logMin + (s / 1000) * (logMax - logMin));
    const mag = 10 ** Math.max(0, Math.floor(Math.log10(raw)) - 1);   // two significant figures: ₹25,000 · ₹1,20,000
    return Math.round(raw / mag) * mag;
  };

  const input = h("input", { class: "cx-num", type: "text", inputmode: "decimal", autocomplete: "off", id: `cx-${spec.key}`, value: display(shown(value)), "aria-describedby": `cx-${spec.key}-hint` });
  const slider = h("input", { class: "cx-range", type: "range", min: isMoney ? 0 : min, max: isMoney ? 1000 : max, step: isMoney ? 1 : spec.step ?? 1,
    value: toSlider(shown(value)), "aria-label": `${spec.label} slider`, tabindex: -1 });
  const sayText = (v) => (isMoney ? words(v) : spec.note ? spec.note(v, values) : "");
  const say = h("span", { class: "cx-words" }, sayText(value));
  const err = h("span", { class: "cx-err", hidden: true });
  const paintTrack = () => slider.style.setProperty("--p", `${((slider.value - slider.min) / (slider.max - slider.min)) * 100}%`);

  const autoKey = `${spec.key}Auto`;
  const following = () => Boolean(spec.auto) && values[autoKey] !== false;
  const commit = (v, from) => {
    if (spec.auto && from !== "auto" && values[autoKey] !== false) { onChange(autoKey, false); paintAuto(); }
    const ok = v !== null && v >= min && v <= (spec.hardMax ?? max * 100);
    err.hidden = ok;
    box.classList.toggle("is-bad", !ok);
    if (!ok) { err.textContent = v === null ? "Enter a number" : `Use ${display(min)}${UNIT[spec.kind] ?? ""} or more`; return; }
    if (from !== "slider") { slider.value = toSlider(Math.min(v, max)); }
    if (from !== "box") input.value = display(v);
    say.textContent = sayText(stored(v));
    lightChips(v);
    paintTrack();
    onChange(spec.key, stored(v));
  };
  input.addEventListener("input", () => commit(parse(input.value), "box"));
  input.addEventListener("blur", () => { const v = parse(input.value); if (v !== null && v >= min) input.value = display(v); });
  input.addEventListener("keydown", (event) => {
    if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
    event.preventDefault();
    const v = parse(input.value) ?? min;
    const step = isMoney ? 10 ** Math.max(2, Math.floor(Math.log10(Math.max(v, 1))) - 1) : spec.step ?? 1;
    commit(Math.max(min, +(v + (event.key === "ArrowUp" ? step : -step)).toFixed(4)), "keys");
  });
  slider.addEventListener("input", () => commit(fromSlider(slider.value), "slider"));
  paintTrack();

  // One-tap choices; the one matching the value lights up.
  const label = (v) => (isMoney ? compact(v).replace(".00", "") : `${v}${UNIT[spec.kind] === "%" ? "%" : UNIT[spec.kind] ? ` ${UNIT[spec.kind]}` : ""}`);
  const chips = (spec.presets ?? []).map((v) => {
    const b = h("button", { type: "button", class: "cx-chip-pick", "aria-label": `${spec.label}: ${label(v)}` }, label(v));
    b.addEventListener("click", () => commit(v, "preset"));
    return { v, b };
  });
  const autoChip = spec.auto ? h("button", { type: "button", class: "cx-chip-pick is-auto", title: "Work it out from your other inputs" }) : null;
  function paintAuto() {
    if (!autoChip) return;
    autoChip.classList.toggle("is-on", following());
    autoChip.textContent = `Auto · ${+shown(spec.auto(values)).toFixed(isPct ? 2 : 0)}${UNIT[spec.kind] === "%" ? "%" : ""}`;
  }
  autoChip?.addEventListener("click", () => { onChange(autoKey, true); box.refresh(values); paintAuto(); });
  const lightChips = (v) => chips.forEach((c) => c.b.classList.toggle("is-on", !following() && Math.abs(c.v - v) < 1e-9));
  lightChips(shown(value));
  const scaleText = (v) => (isMoney ? axisMoney(v) : `${v}${UNIT[spec.kind] === "%" ? "%" : ""}`);

  const box = h("div", { class: `cx-field is-${spec.kind}` },
    h("div", { class: "cx-field-top" },
      h("span", { class: "cx-ico", "aria-hidden": "true" }, Icon(KIND_ICON[spec.kind] ?? "info", { size: 16 })),
      h("label", { for: `cx-${spec.key}` }, spec.label),
      h("div", { class: "cx-box" }, isMoney ? h("span", { class: "cx-affix" }, "₹") : null, input, UNIT[spec.kind] ? h("span", { class: "cx-affix" }, UNIT[spec.kind]) : null)),
    h("div", { class: "cx-slide" }, slider, h("div", { class: "cx-scale", "aria-hidden": "true" }, h("span", {}, scaleText(min)), h("span", {}, scaleText(max)))),
    chips.length || autoChip ? h("div", { class: "cx-picks", role: "group", "aria-label": `Quick picks for ${spec.label}` }, autoChip, chips.map((c) => c.b)) : null,
    h("div", { class: "cx-field-foot" }, h("span", { class: "cx-hint", id: `cx-${spec.key}-hint` }, spec.hint), say, err));
  box.refresh = (all) => {
    values = all;
    // Following the worked-out value: show it as the inputs change (one decimal is plenty for a rate).
    if (following()) {
      const a = +shown(spec.auto(values)).toFixed(isPct ? 2 : 0);
      if (Math.abs((parse(input.value) ?? NaN) - a) > 1e-9) { input.value = display(a); slider.value = toSlider(Math.min(Math.max(a, min), max)); paintTrack(); onChange(spec.key, stored(a)); }
    }
    paintAuto();
    const v = parse(input.value); if (v !== null) { say.textContent = sayText(stored(v)); lightChips(v); }
  };
  if (spec.auto && values[autoKey] !== false) { const a = +shown(spec.auto(values)).toFixed(isPct ? 2 : 0); input.value = display(a); slider.value = toSlider(a); paintTrack(); }
  paintAuto();
  return box;
}

function segment(spec, value, onChange) {
  const buttons = spec.options.map((o) => {
    const b = h("button", { type: "button", class: `cx-seg-btn${o.value === value ? " is-on" : ""}`, "aria-pressed": String(o.value === value) }, o.label);
    b.addEventListener("click", () => {
      buttons.forEach((x) => { x.classList.toggle("is-on", x === b); x.setAttribute("aria-pressed", String(x === b)); });
      onChange(spec.key, o.value);
    });
    return b;
  });
  return h("div", { class: "cx-field is-segment" },
    h("div", { class: "cx-field-top" }, h("span", { class: "cx-ico", "aria-hidden": "true" }, Icon("layers", { size: 16 })), h("span", { class: "cx-label" }, spec.label)),
    h("div", { class: "cx-seg", role: "group", "aria-label": spec.label }, buttons),
    spec.hint ? h("div", { class: "cx-field-foot" }, h("span", { class: "cx-hint" }, spec.hint)) : null);
}
