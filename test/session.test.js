"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const http = require("http");
const { project } = require("./helpers");
const { buildProject } = require("../dist/project/build");
const { createSiteServer, drainMs } = require("../dist/server/site");
const { FunctionsHost } = require("../dist/server/functions");
const { listen } = require("../dist/server/static");
const { cookieSession, sameOrigin } = require("../server.js");

if (!globalThis.crypto) globalThis.crypto = require("crypto").webcrypto;

const SECRET = "a".repeat(40);
const OTHER = "b".repeat(40);
const request = (cookie, url = "https://app.example.com/") => new Request(url, cookie ? { headers: { cookie } } : undefined);
const pair = setCookie => setCookie.split(";")[0];

function call(port, path, options = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request({ port, host: "127.0.0.1", path, method: options.method ?? "GET", headers: options.headers, agent: false }, res => {
      let body = "";
      res.on("data", d => { body += d; });
      res.on("end", () => resolve({ status: res.statusCode, headers: res.headers, body }));
      res.on("error", reject);
    });
    req.on("error", reject);
    req.end(options.body);
  });
}

async function serve(t, files, options) {
  const p = project({ "pages/index.sinth": 'Main { "Home" }\n', ...files });
  await buildProject(p, { write: true });
  const functions = new FunctionsHost(p.root, "production");
  const logs = [];
  const site = createSiteServer({ dir: p.config.outDir, base: "/", redirects: [], routes: () => functions.load(), env: { SECRET }, log: e => logs.push(e), ...options });
  const port = await listen(site.server, 0, "127.0.0.1", 0);
  t.after(() => site.close(200));
  return { site, port, logs };
}

test("a session survives the round trip and is unreadable in the cookie", async () => {
  const cookie = await cookieSession(request(), SECRET).save({ user: "Zoë", admin: false });
  assert.match(cookie, /^__Host-session=[\w-]+; Max-Age=604800; Path=\/; HttpOnly; SameSite=Lax; Secure$/);
  assert.ok(!Buffer.from(pair(cookie).split("=")[1], "base64url").toString().includes("Zo"));
  assert.deepEqual(await cookieSession(request(`a=1; ${pair(cookie)}; b=2`), SECRET).read(), { user: "Zoë", admin: false });
  assert.notEqual(pair(cookie), pair(await cookieSession(request(), SECRET).save({ user: "Zoë", admin: false })));
});

test("changed, foreign, renamed and broken session cookies are rejected", async () => {
  const cookie = pair(await cookieSession(request(), SECRET).save({ user: 1 }));
  const [name, value] = cookie.split("=");
  for (let i = 0; i < value.length; i += 7) {
    const changed = value.slice(0, i) + (value[i] === "A" ? "B" : "A") + value.slice(i + 1);
    assert.equal(await cookieSession(request(`${name}=${changed}`), SECRET).read(), null, `position ${i}`);
  }
  assert.equal(await cookieSession(request(cookie), OTHER).read(), null);
  assert.equal(await cookieSession(request(`__Host-admin=${value}`), SECRET, { name: "admin" }).read(), null);
  for (const bad of ["", "%", "abc", "x".repeat(5000), "🍪"]) assert.equal(await cookieSession({ url: "https://a.example/", headers: { get: () => `${name}=${bad}` } }, SECRET).read(), null, bad);
  assert.equal(await cookieSession(request(), SECRET).read(), null);
});

test("sessions expire on the server and secrets can be replaced", async t => {
  const cookie = pair(await cookieSession(request(), OTHER, { maxAge: 60 }).save({ user: 1 }));
  assert.deepEqual(await cookieSession(request(cookie), [SECRET, OTHER]).read(), { user: 1 });
  const now = Date.now();
  const original = Date.now;
  t.after(() => { Date.now = original; });
  Date.now = () => now + 61_000;
  assert.equal(await cookieSession(request(cookie), OTHER).read(), null);
});

test("weak secrets, bad options and oversized sessions fail loudly", async () => {
  assert.throws(() => cookieSession(request(), "short"), /32 characters/);
  assert.throws(() => cookieSession(request(), undefined), /32 characters/);
  assert.throws(() => cookieSession(request(), []), /32 characters/);
  assert.throws(() => cookieSession(request(), [SECRET, "short"]), /32 characters/);
  assert.throws(() => cookieSession(request(), SECRET, { name: "a b" }), /name/);
  assert.throws(() => cookieSession(request(), SECRET, { maxAge: 0 }), /maxAge/);
  await assert.rejects(cookieSession(request(), SECRET).save({ text: "x".repeat(5000) }), /too large/);
  assert.match(await cookieSession(request(null, "http://localhost:3000/"), SECRET).save({}), /^session=[\w-]+; Max-Age=604800; Path=\/; HttpOnly; SameSite=Lax$/);
  assert.match(cookieSession(request(), SECRET).clear(), /^__Host-session=; Max-Age=0; .*Secure$/);
});

test("sameOrigin rejects changes sent from other websites", () => {
  const post = headers => sameOrigin(new Request("https://app.example.com/api", { method: "POST", headers }));
  assert.equal(post({}), true);
  assert.equal(post({ origin: "https://app.example.com" }), true);
  assert.equal(post({ "sec-fetch-site": "same-origin" }), true);
  for (const headers of [{ origin: "https://evil.example" }, { origin: "null" }, { origin: "https://app.example.com.evil.example" }, { "sec-fetch-site": "cross-site", origin: "https://app.example.com" }, { "sec-fetch-site": "same-site" }]) assert.equal(post(headers), false, JSON.stringify(headers));
  assert.equal(sameOrigin(new Request("https://app.example.com/", { headers: { "sec-fetch-site": "cross-site" } })), true);
});

test("sign in, use and sign out through real routes", async t => {
  const { port } = await serve(t, {
    "functions/_middleware.ts": 'import { sameOrigin } from "@yannosay/sinth/server";\nexport const onRequest = ({ request, next }: any) => sameOrigin(request) ? next() : new Response("Forbidden", { status: 403 });\n',
    "functions/api/session.ts": 'import { cookieSession } from "@yannosay/sinth/server";\nconst open = ({ request, env }: any) => cookieSession<{ user: string }>(request, env.SECRET);\nexport const onRequestGet = async (c: any) => { const s = await open(c).read(); return s ? Response.json(s) : new Response(null, { status: 401 }); };\nexport const onRequestPost = async (c: any) => new Response(null, { status: 204, headers: { "Set-Cookie": await open(c).save(await c.request.json()) } });\nexport const onRequestDelete = (c: any) => new Response(null, { status: 204, headers: { "Set-Cookie": open(c).clear() } });\n',
  });
  assert.equal((await call(port, "/api/session")).status, 401);
  assert.equal((await call(port, "/api/session", { method: "POST", body: '{"user":"ada"}', headers: { origin: "https://evil.example" } })).status, 403);
  const signedIn = await call(port, "/api/session", { method: "POST", body: '{"user":"ada"}', headers: { origin: `http://127.0.0.1:${port}` } });
  assert.equal(signedIn.status, 204);
  assert.equal((await call(port, "/api/session", { headers: { cookie: pair(signedIn.headers["set-cookie"][0]) } })).body, '{"user":"ada"}');
  assert.match((await call(port, "/api/session", { method: "DELETE" })).headers["set-cookie"][0], /^session=; Max-Age=0/);
});

test("metrics need the token and count requests", async t => {
  const { port, logs } = await serve(t, {}, { metricsToken: "m-token" });
  await call(port, "/");
  await call(port, "/nope");
  assert.equal((await call(port, "/_sinth/metrics")).status, 401);
  assert.equal((await call(port, "/_sinth/metrics", { headers: { authorization: "Bearer m-tokeN" } })).status, 401);
  const { status, body } = await call(port, "/_sinth/metrics", { headers: { authorization: "Bearer m-token" } });
  assert.equal(status, 200);
  assert.match(body, /^sinth_http_requests_total\{method="GET",status="200"\} 1$/m);
  assert.match(body, /^sinth_http_requests_total\{method="GET",status="404"\} 1$/m);
  assert.match(body, /^sinth_http_request_duration_seconds_count 2$/m);
  assert.match(body, /^sinth_http_requests_active 0$/m);
  for (const line of body.trim().split("\n")) assert.match(line, /^(# (HELP|TYPE) \S+ .+|[a-z_]+(\{[^}]*\})? [\d.e+-]+)$/);
  assert.ok(!logs.some(e => String(e.path).startsWith("/_sinth/metrics")));
  const off = await serve(t, {});
  assert.equal((await call(off.port, "/_sinth/metrics", { headers: { authorization: "Bearer undefined" } })).status, 404);
});

test("a draining server fails its health check but still answers", async t => {
  const { site, port } = await serve(t, {});
  assert.equal((await call(port, "/_sinth/health")).status, 200);
  site.drain();
  assert.equal((await call(port, "/_sinth/health")).status, 503);
  const page = await call(port, "/");
  assert.deepEqual([page.status, page.headers.connection], [200, "close"]);
  assert.deepEqual([drainMs(undefined, 5), drainMs("0", 5), drainMs("nope", 5), drainMs("9999", 5), drainMs("-1", 5)], [5000, 0, 5000, 300000, 5000]);
});
