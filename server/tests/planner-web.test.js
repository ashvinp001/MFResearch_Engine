// The planner page and its static files: answered only for the planner's own paths, and never outside its folder.
import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile } from "node:fs/promises";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { handlePlannerWeb } from "../routes/planner-web.js";
import { handlePlanner } from "../routes/planner.js";

async function fixture() {
  const dir = await mkdtemp(path.join(os.tmpdir(), "planner-web-"));
  await mkdir(path.join(dir, "_expo", "static"), { recursive: true });
  await writeFile(path.join(dir, "index.html"), "<html>planner</html>");
  await writeFile(path.join(dir, "_expo", "static", "app.js"), "console.log(1)");
  await writeFile(path.join(dir, "favicon.ico"), "ico");
  await writeFile(path.join(dir, "..secret.txt"), "not for you");
  return dir;
}

async function serve(handler) {
  const server = http.createServer(async (req, res) => {
    const pathname = new URL(req.url, "http://localhost").pathname;
    if (!(await handler({ req, res, pathname }))) { res.writeHead(418); res.end("unhandled"); }
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  return { base: `http://127.0.0.1:${server.address().port}`, close: () => new Promise((r) => server.close(r)) };
}

test("the planner page opens at its own paths", async () => {
  const dir = await fixture();
  const s = await serve((ctx) => handlePlannerWeb(ctx, dir));
  try {
    for (const p of ["/plans/prospect", "/plans/prospect/step/1", "/plans/prospect/result"]) {
      const res = await fetch(`${s.base}${p}`);
      assert.equal(res.status, 200, p);
      assert.match(res.headers.get("content-type"), /text\/html/);
      assert.equal(await res.text(), "<html>planner</html>");
    }
  } finally { await s.close(); }
});

test("the planner's static files are served, and nothing else is taken", async () => {
  const dir = await fixture();
  const s = await serve((ctx) => handlePlannerWeb(ctx, dir));
  try {
    const js = await fetch(`${s.base}/_expo/static/app.js`);
    assert.equal(js.status, 200);
    assert.match(js.headers.get("content-type"), /javascript/);
    assert.equal((await fetch(`${s.base}/favicon.ico`)).status, 200);
    assert.equal(await handlePlannerWeb({ req: { method: "GET" }, res: {}, pathname: "/" }, dir), false); // the site's own home page
    assert.equal(await handlePlannerWeb({ req: { method: "POST" }, res: {}, pathname: "/plans/prospect" }, dir), false);
  } finally { await s.close(); }
});

test("nothing outside the planner folder can be read", async () => {
  const dir = await fixture();
  const s = await serve((ctx) => handlePlannerWeb(ctx, dir));
  try {
    // Not answered by the planner (the site's own file handler refuses it); never served as a file.
    assert.notEqual((await fetch(`${s.base}/_expo/../../..%2Fetc%2Fpasswd`)).status, 200);
    assert.equal((await fetch(`${s.base}/_expo/%2e%2e%2f..%2fsecret.txt`)).status, 404);
    assert.equal((await fetch(`${s.base}/_expo/static`)).status, 404); // a folder, not a file
  } finally { await s.close(); }
});

test("the app's own call names reach the planner", async () => {
  const calls = [];
  const env = { PLANNER_API_BASE: "https://engine.example/api/v1/financial_plans", PLANNER_API_KEY: "k" };
  const fetchImpl = async (url) => { calls.push(url); return new Response("{}", { status: 200, headers: { "content-type": "application/json" } }); };
  const s = await serve((ctx) => handlePlanner(ctx, { env, fetchImpl }));
  try {
    assert.equal((await fetch(`${s.base}/api/planner/financial_plans/assumptions`)).status, 200);
    assert.equal((await fetch(`${s.base}/api/planner/financial_plans/preview/workbook.xlsx`, { method: "POST", body: "{}" })).status, 200);
    assert.deepEqual(calls, [
      "https://engine.example/api/v1/financial_plans/assumptions",
      "https://engine.example/api/v1/financial_plans/preview/workbook.xlsx",
    ]);
  } finally { await s.close(); }
});
