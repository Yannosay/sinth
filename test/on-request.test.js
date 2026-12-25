"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const { makeProject } = require("./helpers");
const { loadConfig } = require("../dist/project/config");
const { Project } = require("../dist/project/project");
const { buildProject, checkProject } = require("../dist/project/build");
const { FunctionsHost } = require("../dist/server/functions");

const FILES = {
  "pages/index.sinth": 'title = "Home"\nMain { Heading(level: 1) { "Home" } }',
  "pages/404.sinth": 'title = "Missing"\nMain { Heading(level: 1) { "Missing" } }',
  "pages/account.sinth": 'title = data.user + "\'s account"\nvar num clicks = 0\nMain { Heading(level: 1) { "Hello " + data.user }\nif data.error { P { data.error } }\nButton(onClick: clicks += 1) { "Clicks " + clicks } }',
  "pages/account.server.js": `export const load = async ({ request, response }) => {
  const user = /user=([^;]+)/.exec(request.headers.get("cookie") ?? "")?.[1];
  if (!user) return new Response(null, { status: 303, headers: { Location: "/" } });
  response.headers.append("Set-Cookie", "a=1");
  response.headers.append("Set-Cookie", "b=2");
  response.headers.set("Cache-Control", "public, max-age=60");
  return { user: decodeURIComponent(user) };
};
export const onRequestPost = async ({ request, response, render }) => {
  response.status = 422;
  return render({ user: (await request.formData()).get("name"), error: "Too short" });
};`,
  "content/seen.json": '["a"]',
  "pages/orders/[id].sinth": 'import seen from "../../content/seen.json"\ntitle = "Order " + id\nconst n = seen.push("x")\nMain { Heading(level: 1) { "Order " + id } P { "Total " + data.total + ", seen " + n } }',
  "pages/orders/[id].server.ts": "export const load = ({ params, next }: any) => (params.id === \"0\" ? next() : { total: Number(params.id) * 2 });",
  "pages/orders/new.sinth": 'title = "New"\nMain { Heading(level: 1) { "New order" } }',
};

async function make(platform, files = FILES, config = {}) {
  const root = makeProject({ ...files, "sinth.config.json": JSON.stringify({ platform, ...config }) });
  const cfg = loadConfig(root, "production").config;
  const out = await buildProject(new Project(root, cfg, false), { write: true });
  return { root, cfg, out };
}

const asset = root => async request => {
  const name = new URL(request.url).pathname.slice(1) || "index";
  const file = [name, name + ".html"].map(n => path.join(root, "dist", n)).find(f => fs.existsSync(f) && fs.statSync(f).isFile());
  return new Response(fs.readFileSync(file ?? path.join(root, "dist", "404.html")), { status: file ? 200 : 404 });
};

/** The same requests against every way a site is served. */
async function behaves(call, label) {
  const ada = await call("/account", { headers: { cookie: "user=%3C%2Fscript%3E%3Cb%3EAda" } });
  const html = await ada.text();
  assert.equal(ada.status, 200, label);
  assert.match(html, /<h1>Hello &lt;\/script&gt;&lt;b&gt;Ada<\/h1>/, label);
  assert.match(html, /<title>&lt;\/script&gt;/, label);
  assert.match(html, /id="sinth-params">\{"":\{"data":\{"user":"\\u003c\/script>/, label);
  assert.equal(ada.headers.get("cache-control"), "private, no-store", label);
  assert.match(ada.headers.get("content-security-policy"), /default-src 'self'/, label);
  assert.deepEqual(ada.headers.getSetCookie?.() ?? ["a=1", "b=2"], ["a=1", "b=2"], label);
  const guest = await call("/account");
  assert.equal(guest.status, 303, label);
  assert.equal(guest.headers.get("cache-control"), "private, no-store", label);
  const posted = await call("/account", { method: "POST", body: new URLSearchParams({ name: "Al" }) });
  assert.equal(posted.status, 422, label);
  assert.match(await posted.text(), /Hello Al<\/h1><p>Too short/, label);
  for (let i = 0; i < 2; i++) assert.match(await (await call("/orders/7")).text(), /Total 14, seen 2</, label);
  assert.match(await (await call("/orders/new")).text(), /New order/, label);
  const missing = await call("/orders/0");
  assert.equal(missing.status, 404, label);
  assert.match(await missing.text(), /Missing/, label);
}

test("pages with a server file are rendered for each request", async () => {
  const { root, cfg, out } = await make("static");
  const host = new FunctionsHost(root, "production");
  const base = new URL("https://example.com");
  await behaves((url, init) => host.handle(new Request(new URL(url, base), init), asset(root)), "server");
  assert.deepEqual(out.pages.filter(p => p.onRequest).map(p => p.page.route), ["/account", "/orders/[id]"]);
  assert.equal(out.files.has("account.html"), false);
  assert.ok(out.warnings.some(w => w.code === "W0813"));
  assert.deepEqual(checkProject(new Project(root, cfg, false)).errors, []);
  assert.equal(await host.handle(new Request("https://example.com/account", { method: "DELETE" }), asset(root)), null);
});

test("the Cloudflare outputs render pages and functions with one Worker", async () => {
  for (const platform of ["cloudflare", "cloudflare-workers"]) {
    const { root } = await make(platform, { ...FILES, "functions/api/hi.js": 'export const onRequestGet = () => new Response("hi");' });
    const file = path.join(root, platform === "cloudflare" ? "dist/_worker.js" : ".sinth/deploy/worker.js");
    fs.copyFileSync(file, file.replace(/js$/, "mjs"));
    const worker = (await import(pathToFileURL(file.replace(/js$/, "mjs")).href)).default;
    const call = (url, init) => worker.fetch(new Request(new URL(url, "https://example.com"), init), { ASSETS: { fetch: asset(root) } }, { waitUntil() {}, passThroughOnException() {} });
    await behaves(call, platform);
    assert.equal(await (await call("/api/hi")).text(), "hi");
    const patterns = platform === "cloudflare" ? JSON.parse(fs.readFileSync(path.join(root, "dist/_routes.json"), "utf8")).include : JSON.parse(fs.readFileSync(path.join(root, ".sinth/deploy/wrangler.json"), "utf8")).assets.run_worker_first;
    assert.deepEqual(patterns, ["/account", "/api/hi", "/orders", "/orders/*"]);
  }
});

test("the Vercel and Netlify functions render pages", async () => {
  const netlify = await make("netlify");
  const dir = path.join(netlify.root, ".netlify/v1/functions/sinth-server");
  const handler = (await import(pathToFileURL(path.join(dir, "sinth-server.mjs")).href)).default;
  await behaves((url, init) => handler(new Request(new URL(url, "https://example.com"), init)), "netlify");
  const vercel = await make("vercel");
  const { routes } = JSON.parse(fs.readFileSync(path.join(vercel.root, ".vercel/output/config.json"), "utf8"));
  assert.ok(routes.some(r => r.dest === "/sinth-server" && new RegExp(r.src).test("/orders/7")));
});

test("the root page can be rendered for each request without sending every address to the server", async () => {
  const { root } = await make("cloudflare", { "pages/index.sinth": "Main { P { data } }", "pages/index.server.js": "export const load = () => 'now';" });
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(root, "dist/_routes.json"), "utf8")).include, ["/"]);
  const response = await new FunctionsHost(root, "production").handle(new Request("https://example.com/"), asset(root));
  const html = await response.text();
  assert.match(html, /<p>now<\/p>/);
  assert.doesNotMatch(html, /sinth-params/);
});

test("middleware runs before load, and an error in load stays on the server", async () => {
  const { root } = await make("static", {
    "pages/index.sinth": "Main { P { data.who } }",
    "pages/index.server.js": "export const load = ({ data, request }) => { if (request.url.endsWith('?fail')) throw new Error('secret detail'); return { who: data.who }; };",
    "pages/empty.sinth": 'Main { P { data == null ? "nothing" : "something" } }',
    "pages/empty.server.js": "export const load = () => {};",
    "functions/_middleware.js": "export const onRequest = ({ data, next }) => { data.who = 'Ada'; return next(); };",
  });
  const host = new FunctionsHost(root, "production");
  const get = url => host.handle(new Request("https://example.com" + url), asset(root));
  assert.match(await (await get("/")).text(), /<p>Ada<\/p>/);
  assert.match(await (await get("/empty")).text(), /<p>nothing<\/p>/);
  await assert.rejects(get("/?fail"), /secret detail/);
});

test("server files never reach the browser", async () => {
  const server = { "pages/index.server.js": "export const key = 'secret'; export const load = () => 1;" };
  const page = from => `import { key } from "${from}"\nvar str k = ""\nMain { Button(onClick: k = key) { k } }`;
  for (const from of ["./index.server.js", "./index.server"]) {
    await assert.rejects(make("static", { ...server, "pages/index.sinth": page(from) }), err => err.code === "E0718", from);
  }
  await assert.rejects(make("static", { ...server, "pages/index.sinth": page("../lib/key.ts"), "lib/key.ts": 'export { key } from "../pages/index.server";' }), err => err.code === "E0718" && /key\.ts$/.test(err.loc.file));
  await assert.rejects(make("static", { ...server, "pages/index.sinth": 'import { start } from "../lib/start.ts"\nMain { Button(onClick: start()) { "x" } }', "lib/start.ts": 'export const start = () => new Worker(new URL("./worker.ts", import.meta.url));', "lib/worker.ts": 'import { key } from "../pages/index.server"; postMessage(key);' }), /runs on the server/);
  const { out } = await make("static", { "pages/index.sinth": page("../lib/api.server.js"), "lib/api.server.js": "export const key = 'public';" });
  assert.ok(out);
});

test("mistakes around server files are explained", async () => {
  const page = 'title = "x"\nMain { P { "x" } }';
  const fails = (files, code, platform = "node") => assert.rejects(make(platform, files), err => err.code === code, code);
  await fails({ "pages/index.sinth": page, "pages/index.server.js": "export const lod = 1;" }, "E0716");
  await fails({ "pages/index.sinth": page, "pages/404.sinth": page, "pages/404.server.js": "export const load = () => 1;" }, "E0715");
  await fails({ "pages/[id].sinth": 'paths = ["a"]\n' + page, "pages/[id].server.js": "export const load = () => 1;" }, "E0713");
  await fails({ "pages/index.sinth": page, "pages/index.server.js": "export const load = () => 1;" }, "E0717", "github-pages");
});

test("values that the server cannot compute are reported once", async () => {
  const { root } = await make("static", { "pages/index.sinth": "function f(any v) { while true { } return v }\nMain { P { f(data) } }", "pages/index.server.js": "export const load = () => 1;" });
  const host = new FunctionsHost(root, "production");
  const messages = [];
  const original = console.error;
  console.error = text => messages.push(text);
  try {
    for (let i = 0; i < 2; i++) assert.equal((await host.handle(new Request("https://example.com/"), asset(root))).status, 200);
  } finally {
    console.error = original;
  }
  assert.equal(messages.length, 1);
  assert.match(messages[0], /pages\/index\.sinth: some values/);
});

test("styles of a page rendered on request match its stylesheet, and no path of the computer that built it is sent", async () => {
  const { root } = await make("node", {
    "pages/index.sinth": 'import { Badge } from "../components/Badge.sinth"\nMain { Badge { data.name } }\nstyle { main { padding: data.name.length + "px" } }',
    "pages/index.server.js": 'export const load = () => ({ name: "Ada" });',
    "components/Badge.sinth": 'component Badge(num wide = 9) { Span { $slot } style { span { color: "red"; width: wide + "px" } } }',
  });
  const host = new FunctionsHost(root, "production");
  const page = await host.handle(new Request("https://example.com/"), asset(root));
  const html = await page.text();
  const css = [...html.matchAll(/href="\/(_sinth\/[^"]+\.css)"/g)].map(m => fs.readFileSync(path.join(root, "dist", m[1]), "utf-8")).join("\n");
  const scope = /<span class="(s-\w+)"/.exec(html)[1];
  assert.ok(css.includes(`.${scope}`), `${scope} is missing in ${css}`);
  const used = [...css.matchAll(/var\((--sv-[\w-]+)/g)].map(m => m[1]);
  assert.equal(used.length, 2);
  for (const name of used) assert.ok(html.includes(`${name}:`), name);
  const server = fs.readFileSync(path.join(root, ".sinth/deploy/server.mjs"), "utf-8");
  assert.ok(!server.includes(JSON.stringify(root).slice(1, -1)) && !server.includes(root.replace(/\\/g, "/")));
});
