"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { createHash } = require("node:crypto");
const { spawn, spawnSync } = require("node:child_process");
const { project, build, compilePage, expectError } = require("./helpers");
const { buildProject, checkProject } = require("../dist/project/build");

const SERVER = `
const http = require("http");
let hits = 0, price = 3;
http.createServer((req, res) => {
  const json = (v, s = 200) => { res.writeHead(s, { "content-type": "application/json" }); res.end(JSON.stringify(v)); };
  if (req.url === "/rates.json") return json([{ name: "Tea", price }]);
  if (req.url === "/text") { res.writeHead(200, { "content-type": "text/plain" }); return res.end("plain"); }
  if (req.url === "/moved") { res.writeHead(302, { location: "/rates.json" }); return res.end(); }
  if (req.url === "/away") { res.writeHead(302, { location: "http://example.com/x" }); return res.end(); }
  if (req.url === "/flaky") { hits++; return hits < 3 ? json({}, 503) : json({ hits }); }
  if (req.url === "/bad.json") { res.writeHead(200); return res.end("{"); }
  if (req.url === "/set") { price = 9; return json({}); }
  json({}, 404);
}).listen(0, "127.0.0.1", function () { console.log(this.address().port); });
`;
let server;
let base;

test.before(async () => {
  server = spawn(process.execPath, ["-e", SERVER], { stdio: ["ignore", "pipe", "inherit"] });
  base = `http://127.0.0.1:${await new Promise(resolve => server.stdout.once("data", d => resolve(String(d).trim())))}`;
});
test.after(() => server.kill());

const page = (imports, body) => ({ "pages/index.sinth": `${imports}\ntitle = "x"\n${body}\n` });
const RATES = "type Rate { str name  num price }\n";

test("data is fetched at build time, with redirects, retries and types", async () => {
  const { text } = await build(page(`import fetch Rate[] rates from "${base}/moved"\nimport fetch note from "${base}/text"\nimport fetch { hits } from "${base}/flaky"\n${RATES}`, "Main { for r in rates { P { f\"{r.name} {r.price}\" } } P { note } P { hits } }"));
  assert.match(text("index.html"), /<p>Tea 3<\/p><p>plain<\/p><p>3<\/p>/);
});

test("problems with an address or an answer are errors with a place", async () => {
  const fails = async (address, message) => {
    const p = project(page(`import fetch x from "${address}"`, "Main { P { x } }"));
    await assert.rejects(buildProject(p, { write: false }), err => err.code === "E0617" && message.test(err.message) && err.loc.line === 1);
  };
  await Promise.all([
    fails(`${base}/missing`, /status 404/), fails(`${base}/away`, /not https/), fails(`${base}/bad.json`, /valid JSON/),
    fails("http://example.com/a.json", /needs an https address/), fails("./a.json", /needs an https address/), fails("https://user:pass@example.com/a.json", /password/),
  ]);
});

test("imported data has to fit its type", () => {
  const file = (type, data) => () => compilePage(`import ${type} d from "../d.json"\n${RATES}type Status = "a" | "b"\nMain { P { "x" } }`, { "d.json": JSON.stringify(data) });
  file("Rate[]", [{ name: "Tea", price: 3, more: 1 }])();
  file("Status", "a")();
  for (const [type, data, message] of [
    ["Rate[]", [{ name: "Tea", price: "3" }], /\[0\]\.price is text, expected num/], ["Rate[]", { name: "x" }, /is an object, expected Rate\[\]/], ["Rate", { price: 1 }, /name is missing, expected str/],
    ["Status", "c", /"c", expected "a" or "b"/], ["int", 1.5, /a number, expected int/], ["num[]", [1, null], /\[1\] is missing/],
  ]) assert.match(expectError(file(type, data), "E0619").message, message);
  expectError(() => compilePage(`import Rate[] d from "../d.json"\n${RATES}Main { P { d[0].prize } }`, { "d.json": "[]" }), "E0405");
});

test("sinth fetch saves the data, --check compares it and --locked needs it", async () => {
  const p = project(page(`import fetch rates from "${base}/rates.json"`, "Main { P { rates[0].price } }"));
  const bin = path.join(__dirname, "..", "bin", "sinth.js");
  const sinth = (...args) => spawnSync(process.execPath, [bin, ...args], { cwd: p.root, encoding: "utf-8" });
  assert.match(sinth("build", "--locked").stderr, /E0618/);
  assert.equal(sinth("fetch", "--check").status, 1);
  assert.equal(sinth("fetch").status, 0);
  assert.equal(sinth("fetch", "--check").status, 0);
  await fetch(`${base}/set`);
  assert.equal(sinth("fetch", "--check").status, 1);
  assert.equal(sinth("build", "--locked").status, 0);
  assert.match(fs.readFileSync(path.join(p.root, "dist/index.html"), "utf-8"), /<p>3<\/p>/);
  const [saved] = fs.readdirSync(path.join(p.root, "fetched"));
  fs.appendFileSync(path.join(p.root, "fetched", saved), " ");
  assert.match(sinth("build").stderr, /E0618.*is not the file/);
  assert.equal(sinth("fetch").status, 0);
  assert.equal(sinth("build").status, 0);
  assert.match(fs.readFileSync(path.join(p.root, "dist/index.html"), "utf-8"), /<p>9<\/p>/);
  fs.writeFileSync(path.join(p.root, "pages/index.sinth"), 'title = "x"\nMain { "a" }\n');
  assert.match(sinth("fetch").stdout, /removed/);
  assert.equal(fs.existsSync(path.join(p.root, "sinth.lock.json")), false);
});

test("the dev server falls back to the last answer when offline, a production build does not", async () => {
  const address = "http://127.0.0.1:1/x.json";
  const files = page(`import fetch rates from "${address}"`, "Main { P { rates[0].name } }");
  const p = project(files, "development");
  await assert.rejects(buildProject(p, { write: false }), { code: "E0617" });
  const cache = path.join(p.root, ".sinth/fetch", `${createHash("sha256").update(address).digest("hex").slice(0, 24)}.json`);
  fs.writeFileSync(cache, JSON.stringify({ text: '[{"name":"Old"}]', json: true }));
  assert.match((await buildProject(p, { write: false })).pages[0].html, /Old/);
  const { Project } = require("../dist/project/project");
  await assert.rejects(buildProject(new Project(p.root, { ...p.config, minify: false }, false), { write: false }), { code: "E0617" });
});

test("check accepts programs and tests next to a site and still reports real mistakes", () => {
  const p = project({
    ...page("", "Main { \"a\" }"), "tools/report.sinth": 'import { list } from "sinth:system"\nprint(list("."))\n', "a.test.sinth": 'import { test, expect } from "sinth:test"\ntest("a", () => { expect(1).toBe(1) })\n',
    "components/Bad.sinth": "component Bad() { P { nope } }\n", "tools/broken.sinth": "print(missing)\n",
  });
  const { errors } = checkProject(p);
  assert.deepEqual(errors.map(e => [path.basename(e.loc.file), e.code]).sort(), [["Bad.sinth", "E0302"], ["broken.sinth", "E0302"]]);
});

test("rebuilding only what an edit reaches gives the same site as a new build", async () => {
  const files = {
    "sinth.config.json": "{}",
    "shared/types.sinth": "type Item { str name  num price }\nconst num rate = 2\n",
    "components/Line.sinth": 'import { Item, rate } from "../shared/types.sinth"\ncomponent Line(Item item) { P { f"{item.name} {item.price * rate}" } }\n',
    "components/Layout.sinth": 'component Layout() { Main { $slot } Footer { "f" } }\n',
    "pages/index.sinth": 'import { Line } from "../components/Line.sinth"\nimport { Layout } from "../components/Layout.sinth"\ntitle = "a"\nvar num n = 0\nLayout { Line(item: { name: "x", price: n }) Button(onClick: n += 1) { "+" } }\n',
    "pages/about.sinth": 'import { Layout } from "../components/Layout.sinth"\ntitle = "b"\nLayout { P { "about" } }\n',
    "pages/plain.sinth": 'title = "c"\nMain { "plain" }\n',
  };
  const p = project(files, "development");
  const { Project } = require("../dist/project/project");
  const contents = out => [...out.files].map(([k, f]) => [k, Buffer.from(f.contents).toString()]).sort(([a], [b]) => (a < b ? -1 : 1));
  await buildProject(p, { write: false });
  const write = (rel, text) => {
    const file = path.join(p.root, rel);
    fs.writeFileSync(file, text);
    fs.utimesSync(file, new Date(), new Date(Date.now() + ++write.tick * 1000));
    return file;
  };
  write.tick = 0;
  const edits = [
    ["shared/types.sinth", files["shared/types.sinth"].replace("= 2", "= 5")],
    ["components/Layout.sinth", files["components/Layout.sinth"].replace('"f"', '"new"')],
    ["pages/plain.sinth", 'title = "c"\nMain { "changed" }\n'],
    ["shared/types.sinth", "type Item { str name }\n"],
    ["shared/types.sinth", files["shared/types.sinth"]],
    ["components/Line.sinth", "component Line( {"],
    ["components/Line.sinth", files["components/Line.sinth"].replace("P {", "Strong {")],
    ["pages/about.sinth", 'component About() { P { "no longer a page" } }\n'],
    ["pages/about.sinth", files["pages/about.sinth"]],
  ];
  for (const [rel, text] of edits) {
    p.onlyEdited([write(rel, text)]);
    const run = async project => {
      try {
        return contents(await buildProject(project, { write: false }));
      } catch (err) {
        return `${err.code} ${err.message}`;
      }
    };
    const incremental = await run(p);
    assert.deepEqual(incremental, await run(new Project(p.root, p.config, true)), `after editing ${rel}: ${text}`);
  }
});
