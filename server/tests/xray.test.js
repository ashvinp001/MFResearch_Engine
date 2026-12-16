// Portfolio Builder X-ray (calculation-engine/model-portfolio/xray.js): fund overlap and the health checks.
import { test } from "node:test";
import assert from "node:assert/strict";
import { healthChecks, overlapBand, overlapMatrix } from "../../calculation-engine/model-portfolio/xray.js";

const fund = (rows) => ({ asOn: "2026-10", holdings: rows.map(([isin, weight, assetType = "equity"]) => ({ isin, name: isin, weight, assetType })) });
const held = {
  F1: fund([["S1", 40], ["S2", 40], ["S3", 20]]),
  F2: fund([["S1", 20], ["S2", 20], ["S4", 60]]),
  F3: fund([["S5", 50], ["S6", 50]]),
  D1: fund([["B1", 100, "debt"]]),
};
const line = (isin, weight) => ({ id: isin, label: isin, category: isin, weight, isin });

test("overlap: Σ min of the shared stocks' weights, each fund's equity = 100%", () => {
  const m = overlapMatrix([line("F1", 50), line("F2", 30), line("F3", 20), line("D1", 10)], held);
  assert.equal(m.funds.length, 3);                       // the debt fund has no stocks to compare
  assert.equal(m.cell(0, 1).overlap, 0.4);               // min(40,20) + min(40,20) = 40%
  assert.equal(m.cell(0, 1).count, 2);
  assert.equal(m.cell(1, 0), m.cell(0, 1));
  assert.equal(m.cell(0, 2).overlap, 0);
  assert.equal(m.max.overlap, 0.4);
  assert.ok(m.avg > 0 && m.avg < 0.4);
  assert.equal(overlapBand(0.4), "moderate");
  assert.equal(overlapBand(0.5), "high");
  assert.equal(overlapBand(0.1), "low");
  assert.equal(overlapMatrix([line("F1", 50)], held), null);
});

test("health checks: each check reads only what it is given", () => {
  const lines = [
    { label: "A", weight: 60, amc: "X", cls: "equity", r5y: 0.12, aum: 300 },
    { label: "B", weight: 30, amc: "Y", cls: "equity", r5y: null, aum: 5000 },
    { label: "Liquid", weight: 10, amc: null, cls: "debt", r5y: null, estimate: true },
  ];
  const checks = Object.fromEntries(healthChecks({ lines }).map((c) => [c.key, c]));
  assert.equal(checks.count.value, "2");                 // the estimate line is not a fund
  assert.equal(checks.amc.status, "flag");               // 60% with one fund house
  assert.equal(checks.record.status, "flag");            // 30% of the portfolio younger than 5 years
  assert.equal(checks.aum.status, "watch");
  assert.equal(checks.overlap, undefined);               // no overlap given
  const m = overlapMatrix([line("F1", 50), line("F2", 50)], held);
  const more = healthChecks({ lines, overlap: m, lookThrough: { top10: 62, sectors: [{ sector: "Banks", pct: 30 }], marketCap: { large: 40, mid: 35, small: 25 } } });
  const by = Object.fromEntries(more.map((c) => [c.key, c.status]));
  assert.deepEqual([by.overlap, by.top10, by.sector, by.tilt], ["watch", "flag", "pass", "watch"]);
});
