"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const http = require("http");
const path = require("path");
const { pathToFileURL } = require("url");
const { build, project } = require("./helpers");
const { buildProject } = require("../dist/project/build");
const { FunctionsHost } = require("../dist/server/functions");
const { createSiteServer } = require("../dist/server/site");
const { listen } = require("../dist/server/static");
const { rateLimit } = require("../server.js");

const FILES = {
  "pages/index.sinth": 'Main { "HOME" }',
  "pages/404.sinth": 'Main { "MISSING" }',
  "pages/admin/index.sinth": 'Main { "SECRET" }',
  "pages/admin/users.sinth": 'Main { "SECRET" }',
};
const GUARD = { "functions/admin/_middleware.js": 'export const onRequest = ({ request, next }) => request.headers.get("cookie") === "ok=1" ? next() : new Response("denied", { status: 401 });' };
const API = {
  "functions/api/echo/[id].js": 'export const onRequestPost = async ({ request, params, env, waitUntil }) => { waitUntil(Promise.resolve()); return new Response(JSON.stringify({ id: params.id, body: await request.text(), ip: request.headers.get("x-real-ip"), secret: env.HOST_TEST }), { headers: [["Set-Cookie", "a=1"], ["Set-Cookie", "b=2"]] }); };',
  "functions/api/fail.js": 'export const onRequest = () => { throw new Error("private detail"); };',
  "functions/api/stream.js": 'export const onRequest = () => new Response(new ReadableStream({ start(c) { c.enqueue(new TextEncoder().encode("a")); c.enqueue(new TextEncoder().encode("b")); c.close(); } }));',
};
const AROUND = ["/admin", "/admin/", "/admin/users", "/admin/users.html", "/admin/index.html", "//admin", "/%61dmin", "/Admin", "/ADMIN/users", "/admin%2Fusers", "/admin%5Cusers", "/admin%2f", "/x/..%2Fadmin", "/x%2f..%2fadmin%2fusers", "/x/%2e%2e/admin", "/_sinth/..%5cadmin", "/admin./users", "/admin%20/users", "/ADMIN~1/users", "/admin\\users"];

function request(port, url, { method = "GET", headers, body } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request({ port, host: "127.0.0.1", path: url, method, headers }, res => {
      let text = "";
      res.on("data", d => (text += d)).on("end", () => resolve({ status: res.statusCode, headers: res.headers, text }));
    });
    req.on("error", reject);
    req.end(body);
  });
}

async function built(platform, extra, config = {}) {
  const p = project({ ...FILES, ...extra, "sinth.config.json": JSON.stringify({ platform, ...config }) });
  const out = await buildProject(p, { write: true });
  return { p, out };
}

async function vercel(t, extra, config) {
  const { p, out } = await built("vercel", extra, config);
  const dir = path.join(p.root, ".vercel/output/functions/sinth-server.func");
  const { default: handler } = await import(pathToFileURL(path.join(dir, "index.mjs")).href);
  const server = http.createServer((req, res) => void handler(req, res));
  const port = await listen(server, 0, "127.0.0.1", 0);
  t.after(() => server.close());
  return { p, out, port, dir, routes: JSON.parse(fs.readFileSync(path.join(p.root, ".vercel/output/config.json"), "utf-8")).routes };
}

test("no spelling of an address gets around middleware", async t => {
  for (const base of ["/", "/docs/"]) {
    const { p } = await built("node", GUARD, { base });
    const functions = new FunctionsHost(p.root, "production");
    const site = createSiteServer({ dir: p.config.outDir, base, redirects: [], routes: () => functions.load(), env: {} });
    const port = await listen(site.server, 0, "127.0.0.1", 0);
    t.after(() => site.close(100));
    const prefix = base.slice(0, -1);
    const extra = base === "/" ? [] : ["//docs/admin", "/%64ocs/admin", "/docs//admin", "/docs%2fadmin", "/DOCS/admin"];
    for (const url of [...AROUND.map(u => prefix + u), ...extra]) assert.doesNotMatch((await request(port, url)).text, /SECRET/, url);
    assert.equal((await request(port, `${prefix}/admin/users`)).status, 401);
    assert.match((await request(port, `${prefix}/admin/users`, { headers: { cookie: "ok=1" } })).text, /SECRET/);
    assert.match((await request(port, `${prefix}/`)).text, /HOME/);
  }
});

test("Vercel builds run functions next to the static pages", async t => {
  process.env.HOST_TEST = "from-env";
  const s = await vercel(t, API);
  assert.ok(!s.out.warnings.some(w => w.code === "W0810"));
  const config = JSON.parse(fs.readFileSync(path.join(s.dir, ".vc-config.json"), "utf-8"));
  assert.deepEqual([config.handler, config.launcherType, config.supportsResponseStreaming], ["index.mjs", "Nodejs", true]);
  const at = s.routes.findIndex(r => r.dest === "/sinth-server");
  assert.ok(at > 0 && at < s.routes.findIndex(r => r.handle === "filesystem"));
  const reaches = url => s.routes.some(r => r.dest === "/sinth-server" && new RegExp(r.src).test(url));
  assert.deepEqual(["/api/echo/5", "/api/fail", "/", "/admin/users", "/apix"].map(reaches), [true, true, false, false, false]);

  const echo = await request(s.port, "/api/echo/a%2Fb?x=1", { method: "POST", body: "hi", headers: { "x-forwarded-for": "9.9.9.9", "x-request-id": "forged" } });
  assert.deepEqual(JSON.parse(echo.text), { id: "a/b", body: "hi", ip: "9.9.9.9", secret: "from-env" });
  assert.deepEqual(echo.headers["set-cookie"], ["a=1", "b=2"]);
  assert.notEqual(echo.headers["x-request-id"], "forged");
  const failed = await request(s.port, "/api/fail");
  assert.equal(failed.status, 500);
  assert.doesNotMatch(failed.text, /private/);
  assert.equal((await request(s.port, "/api/stream")).text, "ab");
  assert.equal((await request(s.port, "/api/echo/1")).status, 404);
  assert.equal((await request(s.port, "/api/unknown", { method: "DELETE" })).status, 405);
});

test("on Vercel, middleware sees every request", async t => {
  const s = await vercel(t, GUARD);
  assert.ok(s.routes.some(r => r.dest === "/sinth-server" && ["/", "/Admin", "/%61dmin", "/_sinth/x.js"].every(u => new RegExp(r.src).test(u))));
  for (const url of AROUND) assert.doesNotMatch((await request(s.port, url)).text, /SECRET/, url);
  assert.match((await request(s.port, "/admin/users", { headers: { cookie: "ok=1" } })).text, /SECRET/);
  assert.match((await request(s.port, "/")).text, /HOME/);
  assert.match((await request(s.port, "/nope")).text, /MISSING/);
});

test("Netlify builds run functions with static configuration", async () => {
  const { p } = await built("netlify", { ...API, ...GUARD }, { base: "/docs/" });
  const file = path.join(p.root, ".netlify/v1/functions/sinth-server/sinth-server.mjs");
  assert.match(fs.readFileSync(file, "utf-8"), /config = \{\s*"?name"?: "Sinth server",\s*"?path"?: \["\/\*"\]/);
  const { default: handler, config } = await import(pathToFileURL(file).href);
  assert.equal(config.preferStatic, false);
  const waited = [];
  const response = await handler(new Request("https://x.test/docs/api/echo/1", { method: "POST", body: "hi", headers: { "x-real-ip": "forged" } }), { ip: "8.8.8.8", waitUntil: q => waited.push(q) });
  assert.equal((await response.json()).ip, "8.8.8.8");
  assert.equal(waited.length, 1);
  assert.equal((await handler(new Request("https://x.test/docs/admin"))).status, 401);
  const page = await handler(new Request("https://x.test/docs/admin", { headers: { cookie: "ok=1" } }));
  assert.match(await page.text(), /SECRET/);
  assert.ok(page.headers.get("content-security-policy"));

  const plain = await built("netlify", API);
  const { config: narrow } = await import(pathToFileURL(path.join(plain.p.root, ".netlify/v1/functions/sinth-server/sinth-server.mjs")).href);
  assert.ok(narrow.path.every(x => x.startsWith("/api/")));
});

test("builds for function hosts explain what cannot work", async () => {
  await assert.rejects(built("vercel", API, { server: { external: ["sharp"] } }), err => err.code === "E0803" && /server\.external/.test(err.message));
  const { out } = await build({ ...FILES, ...API, "sinth.config.json": '{ "platform": "static" }' });
  assert.ok(out.warnings.some(w => w.code === "W0810"));
});

test("rateLimit() counts per key over a sliding window", t => {
  t.mock.timers.enable({ apis: ["Date"], now: 1_000_000 });
  const limiter = rateLimit({ limit: 2, window: 60 });
  assert.deepEqual(limiter.check("a"), { allowed: true, remaining: 1, retryAfter: 0 });
  t.mock.timers.tick(20_000);
  assert.equal(limiter.check("a").allowed, true);
  assert.deepEqual(limiter.check("a"), { allowed: false, remaining: 0, retryAfter: 40 });
  assert.equal(limiter.check("b").allowed, true);
  t.mock.timers.tick(40_000);
  assert.equal(limiter.check("a").allowed, true);
  assert.equal(limiter.check("a").allowed, false);
  limiter.reset("a");
  assert.equal(limiter.check("a").allowed, true);
  for (let i = 0; i < 120_000; i++) limiter.check("k" + i);
  for (const bad of [{ limit: 0, window: 1 }, { limit: 1.5, window: 1 }, { limit: 1, window: 0 }, { limit: 1 }]) assert.throws(() => rateLimit(bad));
});

test("a header rule replaces the default header instead of adding a second value", async () => {
  const files = platform => ({ "sinth.config.json": JSON.stringify({ platform, headers: { "/preview": { "Content-Security-Policy": "default-src 'none'", "X-Own": "1" }, "/pre*": { "x-own": "2" } } }), "pages/index.sinth": 'Main { "x" }', "pages/preview.sinth": 'Main { "p" }' });
  const { build } = require("./helpers");
  const cloudflare = (await build(files("cloudflare"))).text("_headers");
  assert.match(cloudflare, /\n\n\/preview\n {2}! Content-Security-Policy\n {2}Content-Security-Policy: default-src 'none'\n {2}X-Own: 1\n\n\/pre\*\n {2}! x-own\n {2}x-own: 2\n/);
  assert.doesNotMatch((await build(files("netlify"))).text("_headers"), /!/);
});
