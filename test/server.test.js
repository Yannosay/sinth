"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const http = require("http");
const path = require("path");
const { spawn } = require("child_process");
const { project, makeProject } = require("./helpers");
const { buildProject } = require("../dist/project/build");
const { createSiteServer, pickEncoding, parseRange } = require("../dist/server/site");
const { FunctionsHost } = require("../dist/server/functions");
const { listen } = require("../dist/server/static");
const { channel, eventStream, live } = require("../server.js");

const PAGES = { "pages/index.sinth": 'Main { "Home" }\n', "pages/about.sinth": 'Main { "About" }\n', "pages/404.sinth": 'Main { "Missing" }\n' };

function get(port, url, options = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request({ port, host: "127.0.0.1", path: url, method: options.method ?? "GET", headers: options.headers }, res => {
      const chunks = [];
      res.on("data", d => chunks.push(d));
      res.on("end", () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }));
      res.on("error", reject);
    });
    req.on("error", reject);
    req.end(options.body);
  });
}

async function serve(t, files, options = {}) {
  const p = project({ ...PAGES, ...files });
  await buildProject(p, { write: true });
  const functions = new FunctionsHost(p.root, "production");
  const logs = [];
  const site = createSiteServer({
    dir: p.config.outDir, base: p.config.base, redirects: p.config.redirects, routes: () => functions.load(), env: functions.env(),
    maxBodyBytes: 1024, log: e => logs.push(e), ...options,
  });
  const port = await listen(site.server, 0, "127.0.0.1", 0);
  t.after(() => site.close(200));
  return { p, site, port, logs, get: (url, o) => get(port, url, o) };
}

test("the production server sends validators, ranges, compression and clean URLs", async t => {
  const s = await serve(t, { "public/big.txt": "hello world ".repeat(500), "public/a b/ü.txt": "ok" });
  const home = await s.get("/");
  assert.equal(home.status, 200);
  assert.match(home.headers["cache-control"], /must-revalidate/);
  assert.ok(home.headers["content-security-policy"]);
  assert.equal((await s.get("/", { headers: { "if-none-match": home.headers.etag } })).status, 304);
  assert.equal((await s.get("/", { headers: { "if-modified-since": home.headers["last-modified"] } })).status, 304);

  const br = await s.get("/big.txt", { headers: { "accept-encoding": "gzip, br" } });
  assert.equal(br.headers["content-encoding"], "br");
  assert.equal(require("zlib").brotliDecompressSync(br.body).length, 6000);
  assert.equal(Number(br.headers["content-length"]), br.body.length);
  const range = await s.get("/big.txt", { headers: { range: "bytes=6-10", "accept-encoding": "br" } });
  assert.deepEqual([range.status, range.body.toString(), range.headers["content-range"]], [206, "world", "bytes 6-10/6000"]);
  assert.equal((await s.get("/big.txt", { headers: { range: "bytes=9000-" } })).status, 416);
  assert.equal((await s.get("/a%20b/%C3%BC.txt")).body.toString(), "ok");

  assert.equal((await s.get("/about.html?x=1")).headers.location, "/about?x=1");
  assert.equal((await s.get("/about/")).headers.location, "/about");
  assert.equal((await s.get("/_headers")).status, 404);
  const missing = await s.get("/nope");
  assert.equal(missing.status, 404);
  assert.match(missing.body.toString(), /Missing/);
  const post = await s.get("/", { method: "POST" });
  assert.deepEqual([post.status, post.headers.allow], [405, "GET, HEAD"]);
  const head = await s.get("/", { method: "HEAD" });
  assert.deepEqual([head.status, head.body.length], [200, 0]);
  const asset = Object.keys(Object.fromEntries((await buildProject(s.p, { write: false })).files)).find(f => f.startsWith("_sinth/"));
  assert.match((await s.get("/" + asset)).headers["cache-control"], /immutable/);
});

test("the production server hides errors, limits bodies and tags every request", async t => {
  const s = await serve(t, {
    "functions/api/boom.js": "export const onRequest = () => { throw new Error('secret detail'); };",
    "functions/api/echo.js": "export const onRequestPost = async ({ request }) => new Response(await request.text(), { headers: { ip: request.headers.get('x-real-ip'), url: request.url } });",
  });
  const boom = await s.get("/api/boom");
  assert.equal(boom.status, 500);
  assert.doesNotMatch(boom.body.toString(), /secret/);
  assert.match(boom.body.toString(), new RegExp(boom.headers["x-request-id"]));
  const logged = s.logs.find(l => l.level === "error");
  assert.equal(logged.requestId, boom.headers["x-request-id"]);
  assert.match(logged.error, /secret detail/);
  assert.equal((await s.get("/api/echo", { method: "POST", body: "x".repeat(2000), headers: { "content-length": 2000 } })).status, 413);
  const echo = await s.get("/api/echo", { method: "POST", body: "hi", headers: { "x-forwarded-for": "6.6.6.6", "x-forwarded-proto": "https" } });
  assert.deepEqual([echo.body.toString(), echo.headers.ip], ["hi", "127.0.0.1"], "forwarded headers are ignored unless the proxy is trusted");
  assert.match(echo.headers.url, /^http:/);
});

test("trustProxy reads the client address and scheme from the proxy", async t => {
  const s = await serve(t, { "functions/who.js": "export const onRequest = ({ request }) => Response.json([request.headers.get('x-real-ip'), new URL(request.url).origin]);" }, { trustProxy: true });
  const res = await s.get("/who", { headers: { "x-forwarded-for": "203.0.113.9, 10.0.0.1", "x-forwarded-proto": "https", "x-forwarded-host": "example.com" } });
  assert.deepEqual(JSON.parse(res.body), ["203.0.113.9", "https://example.com"]);
});

test("closing the server ends live streams, finishes background work and fails the health check first", async t => {
  const s = await serve(t, {
    "functions/live.js": 'import { channel } from "@yannosay/sinth/server";\nexport const onRequest = ({ request }) => channel("close-test").stream(request, { initial: "hi" });',
    "functions/work.js": "export const onRequest = ({ waitUntil }) => { waitUntil(new Promise(r => setTimeout(r, 150)).then(() => { globalThis.__workDone = true; })); return new Response('ok'); };",
  });
  assert.equal(JSON.parse((await s.get("/_sinth/health")).body).status, "ok");
  const stream = s.get("/live");
  while (channel("close-test").size === 0) await new Promise(r => setTimeout(r, 10));
  await s.get("/work");
  await s.site.close(5000);
  assert.match((await stream).body.toString(), /data: "hi"/);
  assert.equal(channel("close-test").size, 0);
  assert.equal(globalThis.__workDone, true);
});

test("redirect targets and catch-alls are encoded, so no header can be injected", async t => {
  const s = await serve(t, { "sinth.config.json": JSON.stringify({ redirects: { "/old/:slug": "/neu/:slug", "/ü": "/über" } }) });
  assert.equal((await s.get("/old/%E6%97%A5%0D%0AX")).headers.location, "/neu/%E6%97%A5%0D%0AX");
  assert.equal((await s.get("/%C3%BC")).headers.location, "/%C3%BCber");
});

test("functions run under the base path as well as from the root", async t => {
  const s = await serve(t, { "sinth.config.json": '{ "base": "/app/" }', "functions/api/hi.js": "export const onRequest = () => new Response('hi');" });
  assert.equal((await s.get("/app/api/hi")).body.toString(), "hi");
  assert.equal((await s.get("/")).headers.location, "/app/");
  assert.match((await s.get("/app/about")).body.toString(), /About/);
});

test("encodings and ranges are negotiated like the HTTP specification says", () => {
  assert.equal(pickEncoding("gzip, deflate, br"), "br");
  assert.equal(pickEncoding("gzip;q=1.0, br;q=0"), "gzip");
  assert.equal(pickEncoding("*"), "br");
  assert.equal(pickEncoding("identity"), null);
  assert.equal(pickEncoding(undefined), null);
  assert.deepEqual(parseRange("bytes=0-", 10), { start: 0, end: 9 });
  assert.deepEqual(parseRange("bytes=-3", 10), { start: 7, end: 9 });
  assert.equal(parseRange("bytes=5-2", 10), "invalid");
  assert.equal(parseRange("bytes=0-1,3-4", 10), null);
});

test("channels are shared by name and keep messages that arrive while the initial value loads", async () => {
  const c = channel("order");
  assert.equal(channel("order"), c);
  const abort = new AbortController();
  let release;
  const res = c.stream(new Request("http://x/", { signal: abort.signal }), { initial: () => new Promise(r => { release = r; }) });
  const reader = res.body.getReader();
  const read = async () => new TextDecoder().decode((await reader.read()).value);
  assert.match(await read(), /^retry/);
  c.publish("second");
  release("first");
  assert.equal(await read(), 'data: "first"\n\n');
  assert.equal(await read(), 'data: "second"\n\n');
  abort.abort();
  assert.equal((await reader.read()).done, true);
  assert.equal(c.size, 0);
});

test("live() sends only changes and stops when the client leaves", async () => {
  const abort = new AbortController();
  let reads = 0;
  const res = live(new Request("http://x/", { signal: abort.signal }), () => (++reads < 3 ? "a" : "b"), { interval: 100 });
  const text = [];
  const decoder = new TextDecoder();
  setTimeout(() => abort.abort(), 450);
  for await (const chunk of res.body) text.push(decoder.decode(chunk));
  assert.deepEqual(text.slice(1), ['data: "a"\n\n', 'data: "b"\n\n']);
  const after = reads;
  await new Promise(r => setTimeout(r, 250));
  assert.equal(reads, after);
});

test("eventStream runs the returned cleanup when the client cancels", async () => {
  let cleaned = 0;
  const res = eventStream(new Request("http://x/"), send => { send(1); return () => { cleaned++; }; });
  const reader = res.body.getReader();
  await reader.read();
  await reader.cancel();
  assert.equal(cleaned, 1);
});

test("platform node writes a self-contained server that runs without node_modules", async t => {
  const p = project({
    ...PAGES, "sinth.config.json": '{ "platform": "node", "redirects": { "/old": "/about" }, "server": { "port": 4010 } }',
    "functions/api/hi.ts": "export const onRequestGet = ({ env }: any) => Response.json({ key: env.API_KEY });\n",
  });
  const out = await buildProject(p, { write: true });
  assert.ok(!out.warnings.some(w => w.code === "W0810"));
  const dir = makeProject({});
  fs.cpSync(path.join(p.root, ".sinth/deploy"), dir, { recursive: true });
  assert.match(fs.readFileSync(path.join(dir, "Dockerfile"), "utf-8"), /EXPOSE 4010/);
  const child = spawn(process.execPath, [path.join(dir, "server.mjs")], { cwd: require("os").tmpdir(), env: { ...process.env, PORT: "0", HOST: "127.0.0.1", API_KEY: "k", SINTH_LOG: "json", SINTH_DRAIN_SECONDS: "1", SINTH_METRICS_TOKEN: "m" } });
  t.after(() => child.kill());
  const lines = [];
  child.stdout.on("data", d => lines.push(String(d)));
  child.stderr.on("data", d => lines.push(String(d)));
  for (let i = 0; i < 100 && !lines.join("").includes("Listening"); i++) await new Promise(r => setTimeout(r, 50));
  const port = JSON.parse(lines.join("").split("\n")[0]).port;
  assert.equal((await get(port, "/api/hi")).body.toString(), '{"key":"k"}');
  assert.match((await get(port, "/about")).body.toString(), /About/);
  assert.equal((await get(port, "/old")).headers.location, "/about");
  assert.match((await get(port, "/_sinth/metrics", { headers: { authorization: "Bearer m" } })).body.toString(), /sinth_http_requests_total/);
  if (process.platform === "win32") return;
  const exited = new Promise(r => child.once("exit", r));
  child.kill("SIGTERM");
  await new Promise(r => setTimeout(r, 200));
  assert.equal((await get(port, "/_sinth/health")).status, 503, "the health check fails first");
  assert.equal((await get(port, "/about")).status, 200, "visitors are still served");
  assert.equal(await exited, 0, "SIGTERM ends the server cleanly");
});

test("listen() moves past taken ports without leaking listeners and stops at the limit", async t => {
  const taken = http.createServer();
  const port = await listen(taken, 0, "127.0.0.1", 0);
  t.after(() => taken.close());
  const next = http.createServer();
  t.after(() => next.close());
  assert.ok(await listen(next, port, "127.0.0.1") > port);
  assert.equal(next.listenerCount("error"), 0);
  await assert.rejects(listen(http.createServer(), port, "127.0.0.1", 0), { code: "EADDRINUSE" });
});

test("size budgets fail the build and HSTS is opt-in", async () => {
  const over = project({ ...PAGES, "sinth.config.json": '{ "budgets": { "js": 0.1 } }' });
  await assert.rejects(buildProject(over, { write: false }), err => err.code === "E0806" && /js/.test(err.message));
  const ok = project({ ...PAGES, "sinth.config.json": '{ "budgets": { "js": 200, "css": 10, "html": 10 }, "security": { "hsts": true } }' });
  const out = await buildProject(ok, { write: false });
  assert.match(Buffer.from(out.files.get("_headers").contents).toString(), /Strict-Transport-Security: max-age=31536000/);
  assert.throws(() => project({ ...PAGES, "sinth.config.json": '{ "server": { "prot": 1 } }' }), { code: "E0900" });
});
