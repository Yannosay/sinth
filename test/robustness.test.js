"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const { build, compilePage, expectError, makeProject } = require("./helpers");
const { loadConfig } = require("../dist/project/config");
const { Project } = require("../dist/project/project");
const { buildProject } = require("../dist/project/build");
const { run } = require("./dom");

const wait = ms => new Promise(r => setTimeout(r, ms));
const quiet = window => { window.errors = []; window.console.error = (...a) => window.errors.push(a.map(String).join(" ")); };

test("persist in a store module saves and follows other tabs", async () => {
  const files = { "stores/theme.sinth": 'persist var str theme = "light"\nfunction flip() { theme = "dark" }\n' };
  const app = await run('import { theme, flip } from "../stores/theme.sinth"\nMain { P { theme } Button(onClick: flip()) { "x" } }', files);
  const key = "sinth:stores/theme:theme";
  assert.equal(app.window.localStorage.getItem(key), null, "an unchanged default is not written");
  app.$("button").click();
  assert.equal(app.window.localStorage.getItem(key), '"dark"');
  app.window.dispatchEvent(new app.window.StorageEvent("storage", { key, newValue: '"blue"' }));
  await app.flush();
  assert.equal(app.text("p"), "blue");
});

test("a component that throws does not take the rest of the page with it", async () => {
  const app = await run(`component Bad() { const any x = JSON.parse("{")
  P { x } }
component Row(obj item) { const any v = item.a.b
  Li { v } }
var obj[] rows = [{ a: { b: 1 } }, {}, { a: { b: 3 } }]
Main { Bad() Ul { for r in rows { Row(item: r) } } Footer { "ok" } }`, {}, quiet);
  assert.equal(app.text("footer"), "ok");
  assert.equal(app.text("ul"), "13");
  assert.equal(app.window.errors.length, 2);
});

test("content that fades out no longer reads state that is gone", async () => {
  const app = await run('var obj? user = { name: "Ada" }\nMain { if user != null transition("fade") { P { user.name } } Button(onClick: user = null) { "x" } }', {}, quiet);
  app.$("button").click();
  assert.equal(app.text("p"), "Ada");
  assert.deepEqual(app.window.errors, []);
  await wait(250);
  assert.equal(app.$("p"), null);
});

test("an async onMount may return its cleanup", async () => {
  const app = await run('var str log = ""\nvar bool on = true\ncomponent T() { onMount { await Promise.resolve()\n    return () => { log = "clean" } }\n  I { "t" } }\nMain { if on { T() } P { log } Button(onClick: on = false) { "x" } }'.replace("I {", "Italic {"));
  await wait(10);
  app.$("button").click();
  await app.flush();
  assert.equal(app.text("p"), "clean");
});

test("watchers notice changes inside maps and sets", async () => {
  const app = await run('var any m = new Map()\nvar any s = new Set()\nvar num n = 0\nwatch m { n += 1 }\nwatch s { n += 10 }\nMain { P { n } Button(onClick: { m.set("a", 1)\n s.add(1) }) { "x" } }');
  app.$("button").click();
  await app.flush();
  assert.equal(app.text("p"), "11");
});

test("range() counts decimals without rounding errors, in the browser and in the prerendered page", async () => {
  const page = 'Main { P { range(0, 0.5, 0.1).join() + "|" + range(1, 0, -0.25).join() } }';
  assert.equal((await run(page)).text("p"), "0,0.1,0.2,0.3,0.4|1,0.75,0.5,0.25");
  assert.match((await build({ "pages/index.sinth": page })).text("index.html"), /0,0\.1,0\.2,0\.3,0\.4\|1,0\.75,0\.5,0\.25/);
});

test("ARIA and other enumerated attributes carry true and false, SVG attributes their real names", async () => {
  const page = 'var bool on = true\nvar num w = 2\nMain {\n  Button(id: "b", ariaPressed: on, ariaExpanded: false, draggable: true, onClick: on = false) { "x" }\n  Svg { Path(d: "M0 0", strokeWidth: w, strokeLinecap: "round") }\n}';
  const html = (await build({ "pages/index.sinth": page })).text("index.html");
  assert.match(html, /aria-pressed="true"/);
  assert.match(html, /aria-expanded="false"/);
  assert.match(html, /draggable="true"/);
  assert.match(html, /stroke-width="2"/);
  const app = await run(page);
  assert.equal(app.$("#b").getAttribute("aria-pressed"), "true");
  app.$("#b").click();
  assert.equal(app.$("#b").getAttribute("aria-pressed"), "false");
  assert.equal(app.$("path").getAttribute("stroke-width"), "2");
  assert.equal(app.$("path").getAttribute("stroke-linecap"), "round");
});

test("handlers accept a block of statements and delete removes properties reactively", async () => {
  const app = await run('var obj o = { a: 1, b: 2 }\nvar num n = 0\nMain { P { Object.keys(o).join() + n } Button(onClick: {\n  delete o.a\n  n += 1\n}) { "x" } }');
  app.$("button").click();
  assert.equal(app.text("p"), "b1");
  expectError(() => compilePage("var num n = 1\nMain { Button(onClick: delete n) { \"x\" } }"), "E0100");
});

test("components can ask whether a slot was filled", async () => {
  const page = 'component Panel() {\n  Section { if $slot { $slot } else { "empty" } if $slot(name: "footer") { Footer { $slot(name: "footer") } } }\n}\nMain { Panel() Panel { "x" slot(name: "footer") { "f" } } }';
  const app = await run(page);
  assert.equal(app.text("main"), "emptyxf");
  assert.equal(app.doc.querySelectorAll("footer").length, 1);
  assert.equal((await build({ "pages/index.sinth": page })).text("index.html").match(/<footer/g).length, 1);
  expectError(() => compilePage("Main { if $slot { P { \"x\" } } }"), "E0310");
});

test("functions can be declared inside functions and call themselves", async () => {
  const app = await run('function outer(num n) {\n  function fact(num x) -> num { return x < 2 ? 1 : x * fact(x - 1) }\n  const fib = (num x) => x < 2 ? x : fib(x - 1) + fib(x - 2)\n  return fact(n) + "," + fib(n)\n}\nMain { P { outer(5) } }');
  assert.equal(app.text("p"), "120,5");
});

test("a heading level from text gives the same heading in the prerendered page", async () => {
  const { text } = await build({ "pages/index.sinth": 'const str level = "3"\nMain { Heading(level: level) { "x" } }' });
  assert.match(text("index.html"), /<h3>x<\/h3>/);
});

test("a project opened through a linked folder builds the same as through its real path", async t => {
  const files = {
    "sinth.config.json": '{ "minify": false }',
    "stores/theme.sinth": 'persist var str theme = "light"\nfunction flip() { theme = "dark" }\n',
    "components/Card.sinth": 'component Card() { Div { $slot } }\nstyle { div { color: "red" } }\n',
    "pages/index.sinth": 'import { theme, flip } from "../stores/theme.sinth"\nimport { Card } from "../components/Card.sinth"\nMain { Card { P { theme } } Button(onClick: flip()) { "x" } }\n',
  };
  const real = fs.realpathSync(makeProject(files));
  const link = `${real}-link`;
  fs.symlinkSync(real, link, "junction");
  t.after(() => fs.unlinkSync(link));
  const outputs = [];
  for (const root of [real, link]) {
    const { config } = loadConfig(root, "production");
    const out = await buildProject(new Project(root, config, false), { write: false });
    outputs.push(Object.fromEntries([...out.files].map(([rel, f]) => [rel, Buffer.from(f.contents).toString()])));
  }
  assert.deepEqual(outputs[1], outputs[0]);
  assert.match(Object.values(outputs[1]).join("\n"), /"sinth:stores\/theme:theme"/);
});
