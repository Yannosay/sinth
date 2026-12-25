const { test } = require("node:test");
const assert = require("node:assert/strict");
const { run } = require("./dom");
const { project } = require("./helpers");
const { buildProject } = require("../dist/project/build");

const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

test("a catch block replaces markup that throws, now or later, and can try again", async () => {
  const { doc, window, flush } = await run(`
var bool broken = true
var num n = 0
function risky(num n) -> str { if broken { throw new Error("bad " + n) } return "fine " + n }
component Part { Paragraph { risky(n) } onDestroy { window.gone = (window.gone ?? 0) + 1 } }
Main {
  Button(onClick: broken = not broken) { "flip" }
  Button(onClick: n += 1) { "n" }
  try { Part Span { "ok" } } catch err, retry { Em { err.message } Button(id: "again", onClick: retry()) { "again" } }
  Strong { n }
}`);
  const [flip, more] = doc.querySelectorAll("button");
  assert.equal(doc.querySelector("em").textContent, "bad 0");
  assert.equal(doc.querySelector("p"), null);
  flip.click();
  doc.querySelector("#again").click();
  assert.equal(doc.querySelector("p").textContent, "fine 0");
  more.click();
  assert.equal(doc.querySelector("p").textContent, "fine 1");
  flip.click();
  await flush();
  assert.equal(doc.querySelector("em").textContent, "bad 1");
  assert.equal(doc.querySelector("span"), null);
  assert.equal(window.gone, 2);
  assert.equal(doc.querySelector("strong").textContent, "1");
});

test("an error inside a catch block reaches the next catch block above", async () => {
  const { doc } = await run('function bad(str m) -> str { throw new Error(m) }\nMain { try { try { bad("a") } catch { bad("b") } } catch err { Em { err.message } } }');
  assert.equal(doc.querySelector("em").textContent, "b");
});

test("await shows pending, the result, and only the latest answer", async () => {
  const { doc, window } = await run(`
var num id = 1
var num other = 0
async function load(num id) { window.calls = (window.calls ?? 0) + 1  await new Promise((done) => setTimeout(done, id == 1 ? 60 : 15))  if id == 3 { throw new Error("no " + id) }  return { name: "u" + id, n: 0 } }
Main {
  Button(onClick: id += 1) { "next" }
  Button(onClick: other += 1) { other }
  await load(id) { Em { "loading" } } then user { Paragraph { user.name + user.n } Button(id: "inc", onClick: user.n += 1) { "+" } } catch err, retry { Strong { err.message } Button(id: "r", onClick: { id = 4  retry() }) { "r" } }
}`);
  const [next, other] = doc.querySelectorAll("button");
  assert.equal(doc.querySelector("em").textContent, "loading");
  next.click();
  other.click();
  await wait(35);
  assert.equal(doc.querySelector("p").textContent, "u20");
  await wait(60);
  assert.equal(doc.querySelector("p").textContent, "u20");
  doc.querySelector("#inc").click();
  assert.equal(doc.querySelector("p").textContent, "u21");
  other.click();
  assert.equal(window.calls, 2);
  next.click();
  assert.ok(doc.querySelector("em"));
  await wait(35);
  assert.equal(doc.querySelector("strong").textContent, "no 3");
  doc.querySelector("#r").click();
  await wait(45);
  assert.equal(doc.querySelector("p").textContent, "u40");
});

test("await without catch hands the error to the catch block around it", async () => {
  const { doc } = await run('async function load() { throw new Error("down") }\nMain { try { await load() { "…" } then x { x } } catch err { Em { err.message } } }');
  await wait(5);
  assert.equal(doc.querySelector("em").textContent, "down");
});

test("await with a plain value shows it at once and removed regions stay quiet", async () => {
  const { doc } = await run('var bool on = true\nfunction later() { return new Promise((d) => setTimeout(() => d("x"), 10)) }\nMain { await 5 then v { Paragraph { v } } Button(onClick: on = false) { "x" } if on { await later() { Em { "w" } } then v { Strong { v } } } }');
  assert.equal(doc.querySelector("p").textContent, "5");
  doc.querySelector("button").click();
  await wait(30);
  assert.equal(doc.querySelector("strong"), null);
});

test("provided values reach components below, through slots, and stay live", async () => {
  const { doc } = await run(`
var str theme = "light"
component Box { provide size = 3  Section { $slot } }
component Leaf { inject str theme = "none"  inject num size = 1  inject fn? flip  computed both = theme + size  Paragraph { both } Button(onClick: flip?.()) { "f" } }
provide theme = theme
provide flip = () => { theme = theme == "light" ? "dark" : "light" }
Main { Leaf Box { Leaf if theme == "dark" { Leaf } } }`);
  const texts = () => [...doc.querySelectorAll("p")].map(p => p.textContent).join();
  assert.equal(texts(), "light1,light3");
  doc.querySelector("button").click();
  assert.equal(texts(), "dark1,dark3,dark3");
});

test("a value that nothing provides is a clear error", async () => {
  const { doc } = await run('component Leaf { inject str user  Paragraph { user } }\nMain { try { Leaf } catch err { Em { err.message } } }');
  assert.match(doc.querySelector("em").textContent, /'user' is not provided/);
});

test("portals render elsewhere, update in place and clean up", async () => {
  const { doc, flush } = await run(`
var bool open = false
var num n = 0
Main { Div(id: "layer") Button(onClick: open = not open) { "o" } Button(onClick: n += 1) { "n" }
  if open { Portal { Aside { n } } Portal(to: "#layer") { Em { "in " + n } } } }`);
  const [open, more] = doc.querySelectorAll("button");
  open.click();
  more.click();
  await flush();
  assert.equal(doc.querySelector("body > aside").textContent, "1");
  assert.equal(doc.querySelector("#layer em").textContent, "in 1");
  open.click();
  assert.equal(doc.querySelector("aside, em"), null);
});

test("prerendering shows pending markup, provided values and try bodies", async () => {
  const out = await buildProject(project({ "pages/index.sinth": 'provide theme = "dark"\ncomponent Leaf { inject str theme = "x"  Paragraph { theme } }\nasync function load() { return 1 }\nMain { try { Leaf } catch { "never" } await load() { Em { "loading" } } then v { v } Portal { Aside { "p" } } }' }), { write: false });
  const html = Buffer.from(out.files.get("index.html").contents).toString();
  assert.match(html, /<p[^>]*>dark<\/p>/);
  assert.match(html, /<em>loading<\/em>/);
  assert.doesNotMatch(html, /never|<aside/);
});

test("mistakes in the new blocks are explained", async () => {
  const says = (source, message) => assert.rejects(run(source), message);
  await says("Main { try { \"x\" } }", /needs a catch block/);
  await says("Main { await f() { \"x\" } }", /needs a then block/);
  await says("inject str x = \"a\"\nMain { x }", /nothing above it/);
  await says("Main { Portal(class: \"x\") { \"y\" } }", /Portal has no attribute 'class'/);
});
