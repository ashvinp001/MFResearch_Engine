// The planner proxy: only the four prospect routes, the server's key added, the client's key ignored, and errors kept plain.
import assert from "node:assert/strict";
import http from "node:http";
import { test } from "node:test";
import { handlePlanner } from "../routes/planner.js";

const ENV = { PLANNER_API_BASE: "https://engine.example/api/v1/financial_plans/", PLANNER_API_KEY: "server-side-key" };

// A real local server that hands each request to the planner proxy, with a stub for the engine.
async function serve(fetchImpl, env = ENV) {
  const server = http.createServer(async (req, res) => {
    const pathname = new URL(req.url, "http://localhost").pathname;
    const handled = await handlePlanner({ req, res, pathname }, { env, fetchImpl });
    if (!handled) { res.writeHead(418); res.end("not handled"); }
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${server.address().port}`;
  return { base, close: () => new Promise((r) => server.close(r)) };
}

const okJson = (body) => new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });

test("paths outside the planner are not handled", async () => {
  const s = await serve(async () => okJson({}));
  try {
    const res = await fetch(`${s.base}/api/nav`);
    assert.equal(res.status, 418);
  } finally { await s.close(); }
});

test("only the four prospect routes are forwarded", async () => {
  const calls = [];
  const s = await serve(async (url) => { calls.push(url); return okJson({}); });
  try {
    assert.equal((await fetch(`${s.base}/api/planner/financial_plans`, { method: "POST" })).status, 404);
    assert.equal((await fetch(`${s.base}/api/planner/assumptions`, { method: "POST" })).status, 404); // wrong method
    assert.equal(calls.length, 0);
  } finally { await s.close(); }
});

test("a preview is forwarded with the server's key, and the client's key is ignored", async () => {
  let seen;
  const s = await serve(async (url, init) => { seen = { url, init }; return okJson({ net_worth: 1 }); });
  try {
    const res = await fetch(`${s.base}/api/planner/preview`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-api-key": "attacker-key" },
      body: JSON.stringify({ profile: {} }),
    });
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { net_worth: 1 });
    assert.equal(seen.url, "https://engine.example/api/v1/financial_plans/preview");
    assert.equal(seen.init.headers["x-api-key"], "server-side-key");
    assert.equal(seen.init.method, "POST");
    assert.equal(seen.init.body, JSON.stringify({ profile: {} }));
  } finally { await s.close(); }
});

test("the workbook keeps the engine's file name and type", async () => {
  const s = await serve(async () => new Response(Buffer.from("PK\x03\x04"), {
    status: 200,
    headers: { "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "content-disposition": 'attachment; filename="goal-plan-Asha.xlsx"' },
  }));
  try {
    const res = await fetch(`${s.base}/api/planner/preview/workbook.xlsx`, { method: "POST", body: "{}" });
    assert.equal(res.status, 200);
    assert.match(res.headers.get("content-type"), /spreadsheetml/);
    assert.equal(res.headers.get("content-disposition"), 'attachment; filename="goal-plan-Asha.xlsx"');
  } finally { await s.close(); }
});

test("a missing configuration is refused without calling the engine", async () => {
  const calls = [];
  const s = await serve(async () => { calls.push(1); return okJson({}); }, { PLANNER_API_BASE: "", PLANNER_API_KEY: "" });
  try {
    const res = await fetch(`${s.base}/api/planner/assumptions`);
    assert.equal(res.status, 503);
    assert.equal(calls.length, 0);
  } finally { await s.close(); }
});

test("an oversized plan is refused", async () => {
  const calls = [];
  const s = await serve(async () => { calls.push(1); return okJson({}); });
  try {
    const res = await fetch(`${s.base}/api/planner/preview`, { method: "POST", body: "x".repeat(300 * 1024) });
    assert.equal(res.status, 413);
    assert.equal(calls.length, 0);
  } finally { await s.close(); }
});

test("an unreachable engine gives a plain 502", async () => {
  const s = await serve(async () => { throw new Error("ECONNREFUSED engine.example"); });
  try {
    const res = await fetch(`${s.base}/api/planner/assumptions`);
    assert.equal(res.status, 502);
    assert.deepEqual(await res.json(), { error: "The planner did not answer. Try again." });
  } finally { await s.close(); }
});
