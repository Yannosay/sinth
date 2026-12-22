"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const http = require("http");
const path = require("path");
const vm = require("vm");
const { spawnSync } = require("child_process");
const { build, expectError, makeProject, project } = require("./helpers");
const { loadConfig } = require("../dist/project/config");
const { buildProject, checkProject } = require("../dist/project/build");
const { externalHosts, hostMatches, licenseAllowed } = require("../dist/project/report");
const { ReportLimit } = require("../dist/server/browser-errors");
const { createSiteServer } = require("../dist/server/site");
const { listen } = require("../dist/server/static");

const CLI = path.join(__dirname, "..", "bin", "sinth.js");
const config = value => ({ "sinth.config.json": JSON.stringify(value) });
const findings = (source, files = {}) => {
  const { warnings, errors } = checkProject(project({ "pages/index.sinth": source, ...files }));
  assert.deepEqual(errors.map(e => e.message), []);
  return warnings.filter(w => /^W15/.test(w.code));
};
const codes = (source, files) => findings(source, files).map(w => w.code);

test("accessibility problems are reported with their place in the source", () => {
  const cases = {
    W1501: 'Img(src: "/a.png")',
    W1502: 'Button { Span(ariaHidden: true) { "x" } }',
    W1503: 'Input(type: "email", placeholder: "Email")',
    W1504: 'IFrame(src: "https://example.com")',
    W1505: 'P(id: "a") { "1" }\n  P(id: "a") { "2" }',
    W1506: 'Button(tabIndex: 3) { "x" }',
    W1507: 'Div(onClick: n += 1) { "x" }',
    W1508: 'H1 { "a" }\n  H3 { "b" }',
    W1509: 'P(ariaLable: "x") { "x" }',
  };
  for (const [code, body] of Object.entries(cases)) {
    const found = findings(`var num n = 0\nMain {\n  ${body}\n}`);
    assert.deepEqual(found.map(f => f.code), [code], `${code}: ${JSON.stringify(found)}`);
    assert.ok(found[0].loc.line >= 3 && found[0].loc.file.endsWith("index.sinth"), code);
    assert.ok(found[0].hint);
  }
});

test("accessible markup and values only the browser knows are not reported", () => {
  assert.deepEqual(findings(`var str name = ""
var str? label = null
var list = fetch("/x")
Main {
  H1 { "a" }
  H2 { "b" }
  Img(src: "/a.png", alt: "")
  Img(src: "/a.png", alt: list.text)
  Button(ariaLabel: "Close") { "" }
  Button { Img(src: "/a.png", alt: "Save") }
  Button { list.title }
  Button(ariaLabel: list.title) {}
  Label(for: "n") { "Name" }
  Input(id: "n", model: name)
  Label { "Name" Input(model: name) }
  Input(type: "hidden", name: "t")
  Div(role: "button", tabIndex: 0, onClick: name = "x", onKeyDown: name = "y") { "x" }
  Div(onClick: name = "x") { Button { "x" } }
  A(id: "anchor") {}
}`), []);
});

test("library components are reported where the page uses them, and only for what the page controls", () => {
  const found = findings('import { Field, Button } from "sinth:ui"\nvar str name = ""\nMain {\n  Field(label: "Name", value: name)\n  Button {}\n}');
  assert.deepEqual(found.map(f => [f.code, f.loc.line, path.basename(f.loc.file)]), [["W1502", 5, "index.sinth"]]);
});

test("the checks leave no trace in the output and can fail or be turned off", async () => {
  const page = { "pages/index.sinth": 'Main { Img(src: "/a.png") }' };
  const { text } = await build(page);
  assert.doesNotMatch(text("index.html"), /data-sinth-(loc|dyn|on)=|\uE0FF/);
  const plain = await build({ ...page, ...config({ accessibility: false }) });
  assert.equal(plain.text("index.html"), text("index.html"));
  assert.deepEqual(plain.out.warnings, []);
  await assert.rejects(build({ ...page, ...config({ accessibility: "error" }) }), err => err.code === "E1501" && err.loc.line === 1);
  assert.deepEqual(checkProject(project({ ...page, ...config({ accessibility: "error" }) })).errors.map(e => e.code), ["E1501"]);
});

const PACKAGE = {
  "pages/index.sinth": 'import { greet } from "greeter"\nvar str text = ""\nMain { Button(onClick: text = greet()) { "Hi" } text }',
  "node_modules/greeter/package.json": JSON.stringify({ name: "greeter", version: "1.2.3", license: "GPL-3.0-only", main: "index.js", type: "module" }),
  "node_modules/greeter/index.js": 'export const greet = () => "hello from greeter";',
  "node_modules/unused/package.json": JSON.stringify({ name: "unused", version: "9.9.9", license: "SSPL-1.0" }),
};

test("a license policy covers exactly the packages that reach the browser", async () => {
  await assert.rejects(build({ ...PACKAGE, ...config({ policy: { licenses: ["MIT"] } }) }), err => err.code === "E0807" && /greeter@1\.2\.3 \(GPL-3\.0-only\)/.test(err.message) && !/unused/.test(err.message));
  await build({ ...PACKAGE, ...config({ policy: { licenses: ["MIT"], licenseExceptions: ["greeter"] } }) });
  const { out } = await build({ ...PACKAGE, ...config({ policy: { licenses: ["gpl-3.0-only"] } }) });
  const [pkg, ...rest] = out.report().packages;
  assert.deepEqual([pkg.name, pkg.version, pkg.license, rest.length], ["greeter", "1.2.3", "GPL-3.0-only", 0]);
  assert.ok(pkg.bytes > 0);
});

test("license expressions follow SPDX", () => {
  const allowed = ["MIT", "Apache-2.0", "GPL-2.0-only WITH Classpath-exception-2.0"];
  for (const ok of ["MIT", "mit", "(MIT OR GPL-3.0-only)", "MIT AND Apache-2.0", "GPL-3.0-only OR (MIT AND Apache-2.0)", "GPL-2.0-only WITH Classpath-exception-2.0"]) assert.ok(licenseAllowed(ok, allowed), ok);
  for (const bad of ["", "UNKNOWN", "MIT AND GPL-3.0-only", "GPL-2.0-only", "MIT GPL-3.0-only", "(MIT", "MIT OR", "SEE LICENSE IN MIT"]) assert.equal(licenseAllowed(bad, allowed), false, bad);
});

test("a host policy checks pages and narrows the Content Security Policy", async () => {
  const page = { "pages/index.sinth": 'Main { Img(src: "https://img.example.com/a.png", alt: "") A(href: "https://elsewhere.org") { "x" } }' };
  await assert.rejects(build({ ...page, ...config({ policy: { hosts: ["cdn.example.com"] } }) }), err => err.code === "E0808" && /img\.example\.com \(\/\)/.test(err.message) && !/elsewhere/.test(err.message));
  const { out, text } = await build({ ...page, ...config({ policy: { hosts: ["*.example.com"] } }) });
  const csp = out.report().contentSecurityPolicy;
  assert.match(csp, /img-src 'self' data: blob: https:\/\/\*\.example\.com;/);
  assert.match(csp, /connect-src 'self' https:\/\/\*\.example\.com wss:\/\/\*\.example\.com;/);
  assert.doesNotMatch(csp, /https:[ ;]/);
  assert.ok(text("_headers").includes(csp));
  assert.deepEqual(externalHosts([{ route: "/", html: '<img src="//a.com/x" srcset="https://b.com/1 1x, https://c.com/2 2x"><script src="https://own.com/x"></script>' }], "https://own.com").map(h => h.host), ["a.com", "b.com", "c.com"]);
  assert.equal(hostMatches("evil-example.com", ["*.example.com"]), false);
  assert.equal(hostMatches("example.com", ["*.example.com"]), false);
});

test("sinth build --report writes checksums that match the output", () => {
  const root = makeProject({ "pages/index.sinth": 'var num n = 0\nMain { Button(onClick: n += 1) { "x" } n }' });
  const run = spawnSync(process.execPath, [CLI, "build", "--root", root, "--report", "out/report.json"], { encoding: "utf-8", env: { ...process.env, SINTH_NO_UPDATE_CHECK: "1" } });
  assert.equal(run.status, 0, run.stdout + run.stderr);
  const report = JSON.parse(fs.readFileSync(path.join(root, "out/report.json"), "utf-8"));
  assert.ok(report.pages[0].js > 0 && report.pages[0].html > 0);
  for (const f of report.files) assert.equal(require("crypto").createHash("sha256").update(fs.readFileSync(path.join(root, "dist", f.path))).digest("hex"), f.sha256, f.path);
  assert.doesNotMatch(JSON.stringify(report), new RegExp(path.basename(root)));
});

test("invalid governance options are rejected", () => {
  for (const bad of [{ accessibility: true }, { policy: { license: ["MIT"] } }, { policy: { hosts: ["https://a.com"] } }, { policy: { licenses: "MIT" } }, { errorReporting: "https://evil.com" }, { errorReporting: "//evil.com" }]) {
    expectError(() => loadConfig(makeProject({ "pages/index.sinth": "Main {}", ...config(bad) }), "production"), "E0900");
  }
});

function request(port, options, body) {
  return new Promise((resolve, reject) => {
    const req = http.request({ port, host: "127.0.0.1", path: "/_sinth/errors", method: "POST", ...options, headers: { "Content-Type": "application/json", ...options?.headers } }, res => {
      let text = "";
      res.on("data", d => (text += d)).on("end", () => resolve({ status: res.statusCode, text }));
    });
    req.on("error", reject);
    req.end(body);
  });
}

test("the server logs browser errors and refuses anything else", async t => {
  const p = project({ "pages/index.sinth": 'Main { "x" }', ...config({ errorReporting: true, platform: "node" }) });
  await buildProject(p, { write: true });
  const logs = [];
  const make = async options => {
    const site = createSiteServer({ dir: p.config.outDir, base: "/", redirects: [], maxBodyBytes: 1024, log: e => logs.push(e), metricsToken: "m", ...options });
    t.after(() => site.close(200));
    return listen(site.server, 0, "127.0.0.1", 0);
  };
  const port = await make({ browserErrors: true });
  const report = JSON.stringify({ message: "TypeError: x\n\u001b[31mfake", stack: "TypeError: x\n    at a.js:1", page: "/shop?token=secret" });
  assert.equal((await request(port, {}, report)).status, 204);
  const entry = logs.find(l => l.msg === "Browser error");
  assert.equal(entry.page, "/shop");
  assert.doesNotMatch(entry.error, /\u001b/);
  assert.equal((await request(port, { headers: { "Sec-Fetch-Site": "cross-site" } }, report)).status, 403);
  assert.equal((await request(port, { headers: { "Content-Type": "text/plain" } }, report)).status, 415);
  assert.equal((await request(port, { method: "GET" })).status, 405);
  for (const bad of ["{", "null", "[]", '{"message":1}']) assert.equal((await request(port, {}, bad)).status, 400, bad);
  assert.equal((await request(port, {}, JSON.stringify({ message: "x".repeat(20000) }))).status, 413);
  assert.match((await request(port, { method: "GET", path: "/_sinth/metrics", headers: { Authorization: "Bearer m" } })).text, /sinth_browser_errors_total 1\n/);
  assert.notEqual((await request(await make({}), {}, report)).status, 204);
});

test("reports are limited per minute", () => {
  const limit = new ReportLimit();
  assert.equal(Array.from({ length: 200 }, () => limit.allow(1000)).filter(Boolean).length, 120);
  assert.ok(limit.allow(61_000));
});

test("pages report each error once, without query strings, and only when it is turned on", async () => {
  const page = { "pages/index.sinth": 'var num n = 0\nMain { Button(onClick: n += 1) { "x" } n }' };
  const js = out => [...out.files].filter(([k]) => k.endsWith(".js")).map(([, f]) => Buffer.from(f.contents).toString()).join("\n");
  assert.doesNotMatch(js((await build(page)).out), /__sinth_error__ = /);
  const { out } = await build({ ...page, ...config({ errorReporting: "/api/errors", base: "/app/" }) });
  assert.match(js(out), /reportErrors\("\/app\/api\/errors"\)/);
  assert.ok(!out.warnings.some(w => w.code === "W0812"));
  assert.ok((await build({ ...page, ...config({ errorReporting: true }) })).out.warnings.some(w => w.code === "W0812"));

  const sent = [];
  const listeners = {};
  const source = fs.readFileSync(path.join(__dirname, "../dist/runtime/errors.js"), "utf-8").replace(/export function/g, "function");
  const context = { location: { pathname: "/shop" }, fetch: (url, init) => (sent.push([url, JSON.parse(init.body), init]), Promise.reject(new Error("offline"))), addEventListener: (type, fn) => (listeners[type] = fn) };
  vm.runInNewContext(`${source}\nreportErrors("/e"); reportErrors("/e");`, context);
  const error = Object.assign(new Error("Failed https://a.com/x?token=secret"), { stack: "Error at https://a.com/x.js?v=1:2:3" });
  listeners.error({ error });
  listeners.error({ error });
  listeners.error({ error: null });
  assert.equal(sent.length, 1);
  assert.doesNotMatch(JSON.stringify(sent[0][1]), /secret|v=1/);
  assert.match(sent[0][1].stack, /x\.js:2:3/);
  assert.equal(sent[0][1].page, "/shop");
  assert.equal(sent[0][2].credentials, "omit");
  for (const reason of [undefined, null, "text", 5, { a: 1 }, Object.create(null)]) listeners.unhandledrejection({ reason });
  for (let i = 0; i < 50; i++) context.__sinth_error__(new Error(String(i)));
  assert.equal(sent.length, 10);
});
