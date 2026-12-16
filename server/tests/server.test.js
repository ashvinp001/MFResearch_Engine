// Server unit tests (node --test). Run: npm test
// They use a throwaway settings file with made-up test passwords (never the real .env): PROSPERR_ENV_FILE is set
// before the server modules load, so the modules are imported after it.
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";

const TEST_PASSWORDS = { admin: crypto.randomBytes(12).toString("hex"), team: crypto.randomBytes(12).toString("hex") };
const envDir = mkdtempSync(path.join(os.tmpdir(), "prosperr-server-test-"));
writeFileSync(path.join(envDir, ".env"), `ADMIN_PASSWORD=${TEST_PASSWORDS.admin}
TEAM_PASSWORD=${TEST_PASSWORDS.team}
`);
process.env.PROSPERR_ENV_FILE = path.join(envDir, ".env");
process.env.PROSPERR_PICKS_FILE = path.join(envDir, "model-portfolio-picks.json");   // never the real line-up

const { handleRequest, setOpenAccess } = await import("../app.js");
const { sendJson } = await import("../lib/http.js");
const { isLoopback, isPrivateAddress } = await import("../lib/network.js");
const { allowedPath } = await import("../routes/static.js");
const { accounts, roleFor, samePassword } = await import("../routes/team-auth.js");
const { announce, optionSlugs, validateBasket } = await import("../routes/model-picks.js");
const { MODEL_PORTFOLIOS } = await import("../../calculation-engine/model-portfolio/config.js");

test("loopback and private addresses", () => {
  assert.ok(isLoopback("127.0.0.1"));
  assert.ok(isLoopback("::1"));
  assert.ok(isLoopback("::ffff:127.0.0.1"));
  assert.ok(!isLoopback("192.168.1.4"));
  for (const ip of ["10.0.0.5", "172.16.0.1", "172.31.255.255", "192.168.1.4", "::ffff:192.168.0.9"]) assert.ok(isPrivateAddress(ip), ip);
  for (const ip of ["8.8.8.8", "172.32.0.1", "172.15.0.1", "2001:db8::1", ""]) assert.ok(!isPrivateAddress(ip), ip);
});

test("private files are never served", () => {
  for (const p of ["/.env", "/.git/config", "/data-pipeline/settings.py", "/server/config.js", "/config/scorecard-settings.json",
    "/CLAUDE.md", "/claude.md", "/package.json", "/app/%2e%2e/.env", "/%2Eenv", "/a/.hidden/x.js", "/bad%E0%A4%A"]) {
    assert.equal(allowedPath(p, true), null, p);
  }
  assert.equal(allowedPath("/", true), "index.html");
  assert.equal(allowedPath("/tests/index.html", true), "tests/index.html");
});

test("a visitor that is not this PC (only possible in the Docker container) sees only the website", () => {
  assert.equal(allowedPath("/app/main.js", false), "app/main.js");
  assert.equal(allowedPath("/design-system/index.css", false), "design-system/index.css");
  assert.equal(allowedPath("/data/schemes/direct.json", false), "data/schemes/direct.json");
  for (const p of ["/tests/index.html", "/docs/ARCHITECTURE.md", "/README.md", "/tests/pdf-fixtures/local/a.pdf"]) {
    assert.equal(allowedPath(p, false), null, p);
  }
});

test("JSON already held as text or bytes is sent as it is", () => {
  const sent = (body) => {
    let out = null;
    sendJson({ headersSent: false, writeHead() {}, end(data) { out = data.toString("utf8"); } }, 200, body);
    return out;
  };
  assert.equal(sent('{"a":1}'), '{"a":1}');
  assert.equal(sent(Buffer.from('{"a":1}')), '{"a":1}');
  assert.equal(sent({ a: 1 }), '{"a":1}');
});

test("password comparison", () => {
  assert.ok(samePassword("secret", "secret"));
  assert.ok(!samePassword("secret", "Secret"));
  assert.ok(!samePassword("", "secret"));
});

test("two logins: admin and team, from .env only", () => {
  const env = { ADMIN_PASSWORD: "Adm!n-pass", TEAM_ID: "Prosperr-Team", TEAM_PASSWORD: "team-pass" };
  const list = accounts(env);
  assert.deepEqual(list.map((a) => [a.role, a.id]), [["admin", "admin"], ["team", "Prosperr-Team"]]);
  assert.equal(roleFor("admin", "Adm!n-pass", list), "admin");
  assert.equal(roleFor(" ADMIN ", "Adm!n-pass", list), "admin");            // the ID is not case-sensitive
  assert.equal(roleFor("prosperr-team", "team-pass", list), "team");
  assert.equal(roleFor("admin", "team-pass", list), null);                   // another login's password
  assert.equal(roleFor("prosperr-team", "Adm!n-pass", list), null);
  assert.equal(roleFor("admin", "adm!n-pass", list), null);                  // the password is case-sensitive
  assert.equal(roleFor("", "", list), null);
  // A login without a password is not offered; the earlier single SITE_PASSWORD still opens the team login.
  assert.deepEqual(accounts({ SITE_PASSWORD: "old" }).map((a) => a.role), ["team"]);
  assert.deepEqual(accounts({}), []);
});

let server;
before(async () => {
  server = http.createServer(handleRequest);
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
});
after(() => {
  server.close();
  rmSync(envDir, { recursive: true, force: true });
});

async function request(path, { method = "GET", cookie = "", body } = {}) {
  const response = await fetch(`http://127.0.0.1:${server.address().port}${path}`, {
    method,
    headers: { ...(cookie ? { Cookie: cookie } : {}), ...(body ? { "Content-Type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  return {
    status: response.status, type: response.headers.get("content-type"), cache: response.headers.get("cache-control"),
    setCookie: response.headers.get("set-cookie") || "", text: await response.text(),
  };
}

/** Signs in and returns the session cookie ("pw_session=…"). */
async function signIn(id, password) {
  const r = await request("/__login", { method: "POST", body: { id, password } });
  assert.equal(r.status, 200, `sign-in as ${id}`);
  return r.setCookie.split(";")[0];
}

test("this PC too: nothing but the sign-in page opens before signing in", async () => {
  const page = await request("/");
  assert.equal(page.status, 200);
  assert.match(page.type, /^text\/html/);
  assert.equal(page.cache, "no-store");
  assert.match(page.text, /<title>Sign in<\/title>/);
  for (const p of ["/app/main.js", "/api/whoami", "/api/peer-stats?codes=1", "/tests/index.html", "/.env", "/config/scorecard-settings.json"]) {
    assert.equal((await request(p)).status, 401, p);
  }
  assert.equal((await request("/api/scorecard-settings/verify", { method: "POST" })).status, 401);
});

test("a wrong ID or password is refused", async () => {
  assert.equal((await request("/__login", { method: "POST", body: { id: "admin", password: TEST_PASSWORDS.team } })).status, 401);
  assert.equal((await request("/__login", { method: "POST", body: { id: "nobody", password: TEST_PASSWORDS.admin } })).status, 401);
});

test("admin login: everything; the cookie is HttpOnly, SameSite=Strict and ends with the browser", async () => {
  const r = await request("/__login", { method: "POST", body: { id: "Admin", password: TEST_PASSWORDS.admin } });
  assert.equal(r.status, 200);
  assert.match(r.setCookie, /^pw_session=[0-9a-f]{64}; Path=\/; HttpOnly; SameSite=Strict$/);   // no Max-Age / Expires
  const cookie = r.setCookie.split(";")[0];
  assert.deepEqual(JSON.parse((await request("/api/whoami", { cookie })).text), { role: "admin", signedIn: true, open: false });
  const page = await request("/", { cookie });
  assert.doesNotMatch(page.text, /<title>Sign in<\/title>/);   // the website itself
  assert.notEqual((await request("/api/scorecard-settings/verify", { method: "POST", cookie })).status, 403);
  assert.equal((await request("/.env", { cookie })).status, 404);                     // private files stay private
  assert.equal((await request("/server/config.js", { cookie })).status, 404);
});

test("team login: no Fund Scorecard changes (the settings may be read, for the Portfolio Builder's rankings)", async () => {
  const cookie = await signIn("team", TEST_PASSWORDS.team);
  assert.deepEqual(JSON.parse((await request("/api/whoami", { cookie })).text), { role: "team", signedIn: true, open: false });
  assert.notEqual((await request("/api/scorecard-settings", { cookie })).status, 403);
  assert.equal((await request("/api/scorecard-settings", { method: "POST", cookie, body: {} })).status, 403);
  assert.equal((await request("/api/scorecard-settings/verify", { method: "POST", cookie })).status, 403);
  assert.equal((await request("/app/main.js", { cookie })).status, 200);
});

test("office-network mode (--lan): no sign-in, admin view; private files stay private", async () => {
  setOpenAccess(true);
  try {
    assert.deepEqual(JSON.parse((await request("/api/whoami")).text), { role: "admin", signedIn: false, open: true });
    const page = await request("/");
    assert.equal(page.status, 200);
    assert.doesNotMatch(page.text, /<title>Sign in<\/title>/);   // the website itself, no sign-in page
    assert.notEqual((await request("/api/scorecard-settings/verify", { method: "POST" })).status, 403);
    assert.equal((await request("/__logout", { method: "POST" })).status, 200);
    for (const p of ["/.env", "/server/config.js", "/config/scorecard-settings.json"]) assert.equal((await request(p)).status, 404, p);
  } finally {
    setOpenAccess(false);
  }
  assert.equal((await request("/api/whoami")).status, 401);   // normal mode: sign-in again
});

test("signing out ends the session; a made-up cookie opens nothing", async () => {
  const cookie = await signIn("admin", TEST_PASSWORDS.admin);
  const out = await request("/__logout", { method: "POST", cookie });
  assert.match(out.setCookie, /Max-Age=0/);
  assert.equal((await request("/api/whoami", { cookie })).status, 401);
  assert.equal((await request("/api/whoami", { cookie: `pw_session=${"0".repeat(64)}` })).status, 401);
});

test("API input is validated before Python runs", async () => {
  const cookie = await signIn("admin", TEST_PASSWORDS.admin);
  for (const p of ["/api/nav-history?codes=1;rm", "/api/nav-history?codes=1&years=99", "/api/benchmark-history?codes=XX1",
    "/api/fund-holdings?isins=INF879", "/api/peer-stats?codes=", "/api/fund-metadata?codes=a"]) {
    const r = await request(p, { cookie });
    assert.equal(r.status, 400, p);
    assert.match(JSON.parse(r.text).error, /must be/);
  }
});

test("Portfolio Builder line-up: both logins read it; only the admin, with the edit password, changes it", async () => {
  const basket = MODEL_PORTFOLIOS[0];
  const line = (key) => Object.fromEntries(optionSlugs(basket, key).map((slug, i) => [slug, 100000 + i]));
  const body = { basketId: basket.id, quarter: "2027-Q1", A: line("A"), B: line("B") };

  const team = await signIn("team", TEST_PASSWORDS.team);
  const read = await request("/api/model-portfolio-picks", { cookie: team });
  assert.equal(read.status, 200);
  assert.deepEqual(JSON.parse(read.text), { picks: null, canEdit: false });
  assert.equal((await request("/api/model-portfolio-picks", { method: "POST", cookie: team, body: { ...body, password: "x" } })).status, 403);
  assert.equal((await request("/api/model-portfolio-picks")).status, 401);   // nothing before sign-in

  const admin = await signIn("admin", TEST_PASSWORDS.admin);
  assert.equal(JSON.parse((await request("/api/model-portfolio-picks", { cookie: admin })).text).canEdit, true);
  for (const bad of [{ ...body, basketId: "nope" }, { ...body, quarter: "2027-Q5" }, { ...body, A: { ...body.A, "small-cap-x": 1 } }, { ...body, B: { ...body.B, arbitrage: "1; rm" } }]) {
    assert.equal((await request("/api/model-portfolio-picks", { method: "POST", cookie: admin, body: { ...bad, password: "x" } })).status, 400);
  }
  // A wrong edit password is refused and nothing is written.
  assert.equal((await request("/api/model-portfolio-picks", { method: "POST", cookie: admin, body: { ...body, password: crypto.randomBytes(8).toString("hex") } })).status, 403);
  assert.equal(JSON.parse((await request("/api/model-portfolio-picks", { cookie: admin })).text).picks, null);
});

test("Portfolio Builder live updates: a signed-in team page hears a save at once; nobody before sign-in", async () => {
  assert.equal((await request("/api/model-portfolio-picks/events")).status, 401);
  const team = await signIn("team", TEST_PASSWORDS.team);
  const controller = new AbortController();
  const response = await fetch(`http://127.0.0.1:${server.address().port}/api/model-portfolio-picks/events`, { headers: { Cookie: team }, signal: controller.signal });
  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-type"), /^text\/event-stream/);
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let text = "";
  const readUntil = async (pattern) => {
    while (!pattern.test(text)) { const { value, done } = await reader.read(); if (done) break; text += decoder.decode(value); }
    return text;
  };
  await readUntil(/: connected/);
  announce("growth", "2027-01-02T03:04:05.000Z");
  assert.match(await readUntil(/event: picks\ndata: .*\n\n/), /event: picks\ndata: \{"basketId":"growth","savedAt":"2027-01-02T03:04:05.000Z"\}\n\n/);
  controller.abort();
});

test("Portfolio Builder line-up: a line's category may change (same kind, once per option); funds follow the new category", () => {
  const basket = MODEL_PORTFOLIOS[0];
  const value = basket.equityOptions.A.categories.at(-1).slug;
  const codes = (key, swaps = {}) => Object.fromEntries(optionSlugs(basket, key).map((slug, i) => [swaps[slug] ?? slug, 300 + i]));
  const ok = validateBasket({ basketId: basket.id, quarter: "2027-Q1", swaps: { A: { [value]: "focused" } }, A: codes("A", { [value]: "focused" }), B: codes("B") });
  assert.deepEqual(ok.swaps, { A: { [value]: "focused" }, B: {} });
  assert.ok("focused" in ok.A && !(value in ok.A));
  // The fund of a swapped line must be keyed by the new category; equity ↔ hybrid, fixed lines, Contra and twice are refused.
  assert.throws(() => validateBasket({ basketId: basket.id, quarter: "2027-Q1", swaps: { A: { [value]: "focused" } }, A: codes("A"), B: codes("B") }), /not in this basket/);
  for (const swaps of [{ A: { [value]: "multi-asset" } }, { A: { arbitrage: "liquid" } }, { A: { [value]: "contra" } }, { A: { [value]: basket.equityOptions.A.categories[0].slug } }]) {
    assert.throws(() => validateBasket({ basketId: basket.id, quarter: "2027-Q1", swaps, A: codes("A"), B: codes("B") }));
  }
  // No change → nothing stored.
  assert.equal(validateBasket({ basketId: basket.id, quarter: "2027-Q1", A: codes("A"), B: codes("B") }).swaps, undefined);
});

test("Portfolio Builder line-up is validated against the basket definitions", () => {
  const basket = MODEL_PORTFOLIOS[1];
  const A = Object.fromEntries(optionSlugs(basket, "A").map((slug, i) => [slug, 200 + i]));
  const B = { arbitrage: 7 };
  assert.deepEqual(validateBasket({ basketId: basket.id, quarter: "2026-Q4", A, B }), { quarter: "2026-Q4", A, B });
  assert.throws(() => validateBasket({ basketId: basket.id, quarter: "2026-Q4", A: { ...A, gold: 1 }, B }));
  assert.throws(() => validateBasket({ basketId: basket.id, quarter: "2026-Q4", A, B: { arbitrage: 1.5 } }));
  assert.throws(() => validateBasket({ basketId: basket.id, quarter: "2026-Q4", A }));
});

// Basket mix (owner, 2026-12-15): asset split and equity shares, checked before a save.
test("model picks: a basket's mix is checked and stored only when it differs from the logic", async () => {
  const { validateBasket } = await import("../routes/model-picks.js");
  const { MODEL_PORTFOLIOS } = await import("../../calculation-engine/model-portfolio/config.js");
  const { mixOf, applyLineup } = await import("../../calculation-engine/model-portfolio/lineup.js");
  const { weightMap } = await import("../../calculation-engine/model-portfolio/weights.js");
  const g = MODEL_PORTFOLIOS.find((p) => p.id === "growth");
  const base = { basketId: "growth", quarter: "2027-Q1", A: {}, B: {} };
  assert.equal(validateBasket({ ...base, mix: mixOf(g) }).mix, undefined);   // same as the logic: not stored
  const mix = mixOf(g);
  mix.allocation = { equity: 70, defensive: 15, hybrid: 10, gold: 5 };
  mix.A = { ...mix.A, "large-cap": 35, "sectoral-thematic": 0 };
  const out = validateBasket({ ...base, mix });
  assert.deepEqual(out.mix.allocation, mix.allocation);
  const w = weightMap(applyLineup(g, out), "A", out.mix.allocation);
  assert.equal(Object.values(w).reduce((a, x) => a + x, 0), 100);
  assert.equal(w["sectoral-thematic"], undefined);   // a 0% line holds no money
  assert.throws(() => validateBasket({ ...base, mix: { ...mix, allocation: { equity: 70, defensive: 20, hybrid: 10, gold: 5 } } }), /add up to 100/);
  assert.throws(() => validateBasket({ ...base, mix: { ...mix, A: { ...mix.A, "large-cap": 33 } } }), /steps of 2.5|add up to 100/);
  assert.throws(() => validateBasket({ ...base, mix: { ...mix, B: { ...mix.B, "not-a-line": 0 } } }), /not in this basket/);
});
