/**
 * Infographics for the Calculators page (owner, 2026-12-15). Drawn as inline SVG at the chart's real width (they
 * redraw when the box resizes), coloured only through design tokens, so they read the same in light and dark themes.
 * Every chart has a hover / touch read-out; none carries business maths.
 *
 *   lineChart({ x, series, format, height, markers, legend })     areas (stackable) and lines over years
 *   barChart({ x, series, line, format, height, legend })        stacked columns (+/−) with an optional line
 *   donut({ items, centerValue, centerLabel, size })              share of a whole
 *   splitBar({ items, format })                                   one 100 % bar with labelled parts
 *   gauge({ ratio, value, label, tone })                          half-circle progress
 *   hBars({ rows, format })                                       labelled horizontal bars for comparisons
 *   legend(items)                                                 colour key (identity never relies on colour alone)
 *
 * A series: { label, color: "var(--token)", values: [number|null], fill?, dashed?, stack? }.
 */

import { h } from "../../../design-system/components/dom.js";

let intro = true;   // the first drawing of a page animates; redraws while typing do not
export const setIntro = (on) => { intro = on; };

// ─── scale helpers ──────────────────────────────────────────────────────────────────────────

function niceStep(span, count) {
  const raw = span / Math.max(count, 1);
  const mag = 10 ** Math.floor(Math.log10(raw || 1));
  const n = raw / mag;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * mag;
}

function ticks(min, max, count = 4) {
  if (max === min) max = min + 1;
  const step = niceStep(max - min, count);
  const lo = Math.floor(min / step) * step, hi = Math.ceil(max / step) * step;
  const out = [];
  for (let v = lo; v <= hi + step / 2; v += step) out.push(Math.abs(v) < step / 1e6 ? 0 : v);
  return out;
}

/** A box that draws its SVG at its own width and redraws on resize; disconnects once it leaves the page. */
function responsive(cls, draw, height) {
  // The box has its final height before it is drawn, so a redraw never collapses the page (no jumping while typing).
  const box = h("div", { class: `cx-chart ${cls}`, style: { height: `${height}px` } });
  const tip = h("div", { class: "cx-tip", role: "status", hidden: true });
  let drawn = 0;
  const paint = () => {
    const width = Math.round(box.clientWidth);
    if (!width || width === drawn) return;
    drawn = width;
    box.replaceChildren(draw(Math.max(width, 260), tip, box), tip);
  };
  // Drawn in the same frame it is laid out (its height is fixed, so drawing cannot resize it).
  const watch = new ResizeObserver(() => {
    if (!box.isConnected && drawn) { watch.disconnect(); return; }
    paint();
  });
  watch.observe(box);
  return box;
}

function showTip(tip, box, x, y, title, rows) {
  tip.replaceChildren(h("b", {}, title), ...rows.map((r) => h("span", { class: "cx-tip-row" },
    r.color ? h("i", { style: { background: r.color } }) : null, h("span", {}, r.label), h("strong", {}, r.value))));
  tip.hidden = false;
  const bw = box.clientWidth, tw = tip.offsetWidth;
  tip.style.left = `${Math.min(Math.max(x - tw / 2, 4), bw - tw - 4)}px`;
  tip.style.top = `${Math.max(y - tip.offsetHeight - 14, 0)}px`;
}

export function legend(items) {
  return h("div", { class: "cx-legend" }, items.filter(Boolean).map((it) =>
    h("span", { class: `cx-key${it.dashed ? " is-dashed" : ""}${it.line ? " is-line" : ""}` }, h("i", { style: { "--c": it.color } }), it.label)));
}

const PAD = { top: 14, right: 16, bottom: 30, left: 62 };

function axes(width, height, yTicks, y, format) {
  return h("g", { class: "cx-axes" }, yTicks.map((t) => h("g", {},
    h("line", { x1: PAD.left, x2: width - PAD.right, y1: y(t), y2: y(t), class: t === 0 ? "cx-zero" : "cx-grid" }),
    h("text", { x: PAD.left - 8, y: y(t) + 4, "text-anchor": "end", class: "cx-ylab" }, format(t)))));
}

function xLabels(x, xs, height, every) {
  return h("g", {}, x.map((label, k) => (k % every === 0 || k === x.length - 1) && (k === x.length - 1 || x.length - 1 - k >= every * 0.6)
    ? h("text", { x: xs(k), y: height - 8, "text-anchor": "middle", class: "cx-xlab" }, String(label)) : null));
}

// ─── line / area ────────────────────────────────────────────────────────────────────────────

export function lineChart({ x, series, format, height = 270, markers = [], tipTitle = (k) => x[k], ariaLabel = "Chart" }) {
  const withIntro = intro;
  return responsive("is-line", (width, tip, box) => {
    // Stack the areas that share a stack key.
    const acc = {};
    const drawn = series.map((s) => {
      if (!s.stack) return { ...s, top: s.values, base: null };
      const base = acc[s.stack] ?? s.values.map(() => 0);
      const top = s.values.map((v, k) => (v === null ? null : base[k] + v));
      acc[s.stack] = top.map((v, k) => v ?? base[k]);
      return { ...s, top, base };
    });
    const all = drawn.flatMap((s) => s.top).filter((v) => v !== null && Number.isFinite(v));
    const yT = ticks(Math.min(0, ...all), Math.max(...all, 1), height < 220 ? 3 : 4);
    const lo = yT[0], hi = yT.at(-1);
    const n = x.length;
    const xs = (k) => PAD.left + (n <= 1 ? 0 : (k / (n - 1)) * (width - PAD.left - PAD.right));
    const y = (v) => PAD.top + (1 - (v - lo) / (hi - lo)) * (height - PAD.top - PAD.bottom);
    const path = (vals) => vals.map((v, k) => (v === null ? null : `${xs(k)},${y(v)}`)).reduce((d, p, k, arr) => (p === null ? d : `${d}${k === 0 || arr[k - 1] === null ? "M" : "L"}${p}`), "");
    const area = (top, base) => {
      const idx = top.map((v, k) => (v === null ? null : k)).filter((k) => k !== null);
      if (!idx.length) return "";
      const up = idx.map((k) => `${xs(k)},${y(top[k])}`).join("L");
      const down = idx.slice().reverse().map((k) => `${xs(k)},${y(base ? base[k] : Math.max(lo, 0))}`).join("L");
      return `M${up}L${down}Z`;
    };
    const every = Math.max(1, Math.ceil(n / Math.max(2, Math.floor((width - 80) / 46))));
    const cross = h("line", { class: "cx-cross", y1: PAD.top, y2: height - PAD.bottom, x1: -10, x2: -10 });
    const dots = drawn.map((s) => h("circle", { r: 4.5, class: "cx-dot", cx: -10, cy: -10, style: { fill: s.color } }));
    const svg = h("svg", { class: `cx-svg${withIntro ? " is-intro" : ""}`, width, height, viewBox: `0 0 ${width} ${height}`, role: "img", "aria-label": ariaLabel },
      axes(width, height, yT, y, format),
      markers.map((m) => h("g", { class: "cx-marker" },
        h("line", { x1: xs(m.at), x2: xs(m.at), y1: PAD.top, y2: height - PAD.bottom }),
        h("text", { x: xs(m.at) + (m.at > n * 0.75 ? -6 : 6), y: PAD.top + 12, "text-anchor": m.at > n * 0.75 ? "end" : "start" }, m.label))),
      drawn.map((s) => (s.fill ? h("path", { d: area(s.top, s.base), class: "cx-area", style: { fill: s.color } }) : null)),
      drawn.map((s) => h("path", { d: path(s.top), class: `cx-line${s.dashed ? " is-dashed" : ""}${s.fill ? " is-edge" : ""}`, style: { stroke: s.color } })),
      xLabels(x, xs, height, every), cross, dots,
      h("rect", { class: "cx-hit", x: PAD.left - 10, y: 0, width: width - PAD.left - PAD.right + 20, height }));
    const hit = svg.lastChild;
    const move = (event) => {
      svg.classList.add("is-hover");
      const r = svg.getBoundingClientRect();
      const k = Math.max(0, Math.min(n - 1, Math.round(((event.clientX - r.left - PAD.left) / (width - PAD.left - PAD.right)) * (n - 1))));
      cross.setAttribute("x1", xs(k)); cross.setAttribute("x2", xs(k));
      drawn.forEach((s, j) => { const v = s.top[k]; dots[j].setAttribute("cx", v === null ? -10 : xs(k)); dots[j].setAttribute("cy", v === null ? -10 : y(v)); });
      const top = Math.min(...drawn.map((s) => (s.top[k] === null ? Infinity : y(s.top[k]))));
      showTip(tip, box, xs(k), Number.isFinite(top) ? top : PAD.top, tipTitle(k),
        series.filter((s) => s.values[k] !== null && s.values[k] !== undefined && !s.noTip).map((s) => ({ label: s.label, value: format(s.values[k], true), color: s.color })));
    };
    hit.addEventListener("pointermove", move);
    hit.addEventListener("pointerdown", move);
    hit.addEventListener("pointerleave", () => { svg.classList.remove("is-hover"); tip.hidden = true; cross.setAttribute("x1", -10); cross.setAttribute("x2", -10); dots.forEach((d) => d.setAttribute("cx", -10)); });
    return svg;
  }, height);
}

// ─── columns ────────────────────────────────────────────────────────────────────────────────

export function barChart({ x, series, line = null, format, height = 270, tipTitle = (k) => x[k], ariaLabel = "Chart", highlight = null }) {
  const withIntro = intro;
  return responsive("is-bars", (width, tip, box) => {
    const n = x.length;
    const pos = x.map((_, k) => series.reduce((s, se) => s + Math.max(se.values[k] ?? 0, 0), 0));
    const neg = x.map((_, k) => series.reduce((s, se) => s + Math.min(se.values[k] ?? 0, 0), 0));
    const lineVals = line ? line.values.filter((v) => v !== null) : [];
    const yT = ticks(Math.min(0, ...neg, ...lineVals), Math.max(1, ...pos, ...lineVals), height < 220 ? 3 : 4);
    const lo = yT[0], hi = yT.at(-1);
    const slot = (width - PAD.left - PAD.right) / n;
    const bw = Math.max(3, Math.min(42, slot * 0.66));
    const xs = (k) => PAD.left + slot * (k + 0.5);
    const y = (v) => PAD.top + (1 - (v - lo) / (hi - lo)) * (height - PAD.top - PAD.bottom);
    const every = Math.max(1, Math.ceil(n / Math.max(2, Math.floor((width - 80) / 40))));
    const cols = x.map((_, k) => {
      let up = 0, down = 0;
      const rects = series.map((s) => {
        const v = s.values[k] ?? 0;
        if (!v) return null;
        const from = v > 0 ? up : down, to = from + v;
        if (v > 0) up = to; else down = to;
        const y1 = y(Math.max(from, to)), y2 = y(Math.min(from, to));
        return h("rect", { x: xs(k) - bw / 2, y: y1, width: bw, height: Math.max(y2 - y1, 0.5), rx: Math.min(3, bw / 4), class: "cx-bar", style: { fill: s.color, "--d": `${Math.min(k * 18, 600)}ms` } });
      });
      return h("g", { class: `cx-col${highlight && highlight(k) ? " is-hl" : ""}` }, rects);
    });
    const ln = line ? h("path", { class: "cx-line is-over", style: { stroke: line.color },
      d: line.values.map((v, k) => (v === null ? "" : `${k === 0 ? "M" : "L"}${xs(k)},${y(v)}`)).join("") }) : null;
    const svg = h("svg", { class: `cx-svg${withIntro ? " is-intro" : ""}`, width, height, viewBox: `0 0 ${width} ${height}`, role: "img", "aria-label": ariaLabel },
      axes(width, height, yT, y, format), cols, ln,
      line ? line.values.map((v, k) => (v === null ? null : h("circle", { cx: xs(k), cy: y(v), r: n > 24 ? 0 : 3, class: "cx-pt", style: { fill: line.color } }))) : null,
      xLabels(x, xs, height, every));
    const hits = x.map((_, k) => h("rect", { class: "cx-hit", x: xs(k) - slot / 2, y: 0, width: slot, height }));
    hits.forEach((hit, k) => {
      const show = () => {
        cols.forEach((c, j) => c.classList.toggle("is-dim", j !== k));
        const rows = series.filter((s) => s.values[k] && !s.noTip).map((s) => ({ label: s.label, value: format(s.values[k], true), color: s.color }));
        if (line && line.values[k] !== null) rows.push({ label: line.label, value: format(line.values[k], true), color: line.color });
        showTip(tip, box, xs(k), Math.min(y(pos[k]), line && line.values[k] !== null ? y(line.values[k]) : Infinity), tipTitle(k), rows);
      };
      hit.addEventListener("pointerenter", show);
      hit.addEventListener("pointerdown", show);
    });
    const group = h("g", {}, hits);
    group.addEventListener("pointerleave", () => { tip.hidden = true; cols.forEach((c) => c.classList.remove("is-dim")); });
    svg.append(group);
    return svg;
  }, height);
}

// ─── donut, split bar, gauge, horizontal bars ───────────────────────────────────────────────

export function donut({ items, centerValue, centerLabel, size = 190, thickness = 24, format }) {
  const total = items.reduce((s, it) => s + Math.max(it.value, 0), 0) || 1;
  const r = (size - thickness) / 2, c = 2 * Math.PI * r;
  let offset = 0;
  const center = h("text", { x: size / 2, y: size / 2 + 2, "text-anchor": "middle", class: "cx-donut-value" }, centerValue);
  const sub = h("text", { x: size / 2, y: size / 2 + 22, "text-anchor": "middle", class: "cx-donut-label" }, centerLabel);
  const arcs = items.map((it) => {
    const len = (Math.max(it.value, 0) / total) * c;
    const gap = items.filter((x) => x.value > 0).length > 1 ? 2 : 0;
    const arc = h("circle", { cx: size / 2, cy: size / 2, r, class: `cx-arc${intro ? " is-intro" : ""}`, style: { stroke: it.color, "stroke-width": thickness },
      "stroke-dasharray": `${Math.max(len - gap, 0.001)} ${c}`, "stroke-dashoffset": -offset, tabindex: 0 });
    offset += len;
    const on = () => { center.textContent = format ? format(it.value) : String(it.value); sub.textContent = `${it.label} · ${Math.round((it.value / total) * 100)}%`; arc.classList.add("is-on"); };
    const off = () => { center.textContent = centerValue; sub.textContent = centerLabel; arc.classList.remove("is-on"); };
    arc.addEventListener("pointerenter", on); arc.addEventListener("focus", on);
    arc.addEventListener("pointerleave", off); arc.addEventListener("blur", off);
    return arc;
  });
  return h("div", { class: "cx-donut" },
    h("svg", { width: size, height: size, viewBox: `0 0 ${size} ${size}`, role: "img", "aria-label": items.map((it) => `${it.label} ${format ? format(it.value) : it.value}`).join(", ") },
      h("circle", { cx: size / 2, cy: size / 2, r, class: "cx-arc-track", style: { "stroke-width": thickness } }),
      h("g", { transform: `rotate(-90 ${size / 2} ${size / 2})` }, arcs), center, sub),
    h("div", { class: "cx-donut-keys" }, items.map((it) => h("div", { class: "cx-donut-key" },
      h("i", { style: { background: it.color } }),
      h("span", {}, it.label),
      h("b", {}, format ? format(it.value) : it.value),
      h("small", {}, `${Math.round((Math.max(it.value, 0) / total) * 100)}%`)))));
}

export function splitBar({ items, format }) {
  const parts = items.filter((it) => it.value > 0);
  const total = parts.reduce((s, it) => s + it.value, 0) || 1;
  return h("div", { class: "cx-split" },
    h("div", { class: "cx-split-bar" }, parts.map((it) => h("span", { class: "cx-split-part", title: `${it.label}: ${format(it.value)}`,
      style: { flex: `${it.value} 1 0`, background: it.color } }, it.value / total > 0.09 ? `${Math.round((it.value / total) * 100)}%` : ""))),
    h("div", { class: "cx-split-keys" }, parts.map((it) => h("div", { class: "cx-split-key" },
      h("i", { style: { background: it.color } }), h("span", {}, it.label), h("b", {}, format(it.value))))));
}

export function gauge({ ratio, value, label, tone = "var(--green)", size = 200 }) {
  const r = size / 2 - 16, cx = size / 2, cy = size / 2 + 4, len = Math.PI * r;
  const p = Math.max(0, Math.min(1, ratio || 0));
  const arc = `M${cx - r},${cy} A${r},${r} 0 0 1 ${cx + r},${cy}`;
  return h("div", { class: "cx-gauge" },
    h("svg", { width: size, height: size / 2 + 22, viewBox: `0 0 ${size} ${size / 2 + 22}`, role: "img", "aria-label": `${label}: ${value}` },
      h("path", { d: arc, class: "cx-gauge-track" }),
      h("path", { d: arc, class: `cx-gauge-fill${intro ? " is-intro" : ""}`, style: { stroke: tone, "--len": len }, "stroke-dasharray": `${p * len} ${len}` }),
      h("text", { x: cx, y: cy - 10, "text-anchor": "middle", class: "cx-gauge-value" }, value)),
    h("div", { class: "cx-gauge-label" }, label));
}

export function hBars({ rows, format, max = null }) {
  const top = max ?? Math.max(...rows.map((r) => Math.abs(r.value)), 1);
  return h("div", { class: "cx-hbars" }, rows.map((r) => h("div", { class: `cx-hbar${r.strong ? " is-strong" : ""}` },
    h("div", { class: "cx-hbar-label" }, h("span", {}, r.label), r.sub ? h("small", {}, r.sub) : null),
    h("div", { class: "cx-hbar-track" }, h("span", { class: "cx-hbar-fill", style: { width: `${Math.max(0, Math.min(100, (Math.abs(r.value) / top) * 100))}%`, background: r.color } })),
    h("b", { class: "cx-hbar-value" }, r.text ?? format(r.value)))));
}
