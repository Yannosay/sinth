"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { run } = require("./dom");

test("counter updates only the bound text node", async () => {
  const app = await run('var num n = 0\nMain { Button(id: "b", onClick: n += 1) { "n=" + n } Paragraph(id: "p") { "static" } }');
  const p = app.$("#p");
  app.$("#b").click();
  app.$("#b").click();
  assert.equal(app.text("#b"), "n=2");
  assert.equal(app.$("#p"), p);
});

test("a constant in capitals can be indexed in markup", async () => {
  const app = await run('const obj NAMES = { a: "one" }\nconst str[] LIST = ["x", "y"]\nvar str k = "a"\nMain { P(id: "a") { NAMES[k] }\n P(id: "b") { LIST[1].toUpperCase() } }');
  assert.equal(app.text("#a"), "one");
  assert.equal(app.text("#b"), "Y");
});

test("a ref follows the newest element of a replaced row and becomes null with the last one", async () => {
  const app = await run('var num n = 0\nvar bool on = true\nvar obj el = null\nMain {\n  if on { for c in [n] key c { Span(ref: el) { "row " + c } } }\n  Button(id: "next", onClick: n += 1) { "next" }\n  Button(id: "off", onClick: on = false) { "off" }\n  P(id: "p") { el ? el.textContent : "none" }\n}');
  app.$("#next").click();
  app.$("#next").click();
  await new Promise(done => setTimeout(done, 20));
  assert.equal(app.text("#p"), "row 2");
  app.$("#off").click();
  await new Promise(done => setTimeout(done, 20));
  assert.equal(app.text("#p"), "none");
});

test("sinth.navigate behaves like a click on a link", async () => {
  const app = await run('Main {\n  Button(id: "a", onClick: sinth.navigate("/orders?page=2")) { "a" }\n  Button(id: "b", onClick: sinth.navigate("/login", { replace: true })) { "b" }\n  Button(id: "c", onClick: sinth.navigate("java\\nscript:alert(1)")) { "c" }\n}');
  const seen = [];
  app.doc.addEventListener("click", e => {
    if (e.target.tagName !== "A") return;
    e.preventDefault();
    seen.push([e.target.getAttribute("href"), e.target.hasAttribute("data-replace")]);
  });
  for (const id of ["#a", "#b", "#c"]) app.$(id).click();
  assert.deepEqual(seen, [["/orders?page=2", false], ["/login", true], ["about:blank#blocked", false]]);
  assert.equal(app.doc.querySelector("a"), null);
});

test("keyed lists keep DOM nodes when reordered", async () => {
  const app = await run('var obj[] items = [{ id: 1, t: "a" }, { id: 2, t: "b" }, { id: 3, t: "c" }]\nMain {\n  Ul(id: "l") { for it in items key it.id { Li { it.t } } }\n  Button(id: "rev", onClick: items = items.slice().reverse()) { "r" }\n  Button(id: "push", onClick: items.push({ id: 4, t: "d" })) { "p" }\n}');
  const before = [...app.doc.querySelectorAll("#l li")];
  app.$("#rev").click();
  const after = [...app.doc.querySelectorAll("#l li")];
  assert.deepEqual(after.map(li => li.textContent), ["c", "b", "a"]);
  assert.equal(after[0], before[2]);
  app.$("#push").click();
  assert.equal(app.doc.querySelectorAll("#l li").length, 4);
});

test("if/else switches branches and persist keeps state", async () => {
  const app = await run('var bool on = true\nMain {\n  if on persist { Input(id: "i") } else { Paragraph(id: "off") { "off" } }\n  Button(id: "t", onClick: on = not on) { "t" }\n}');
  const input = app.$("#i");
  input.value = "kept";
  app.$("#t").click();
  assert.equal(app.$("#i"), null);
  assert.equal(app.text("#off"), "off");
  app.$("#t").click();
  assert.equal(app.$("#i"), input);
  assert.equal(app.$("#i").value, "kept");
});

test("model binds text, numbers and checkboxes", async () => {
  const app = await run('var str s = "a"\nvar num n = 1\nvar bool c = false\nMain {\n  Input(id: "s", model: s)\n  Input(id: "n", type: "number", model: n)\n  Checkbox(id: "c", model: c)\n  Paragraph(id: "out") { s + "|" + (n + 1) + "|" + c }\n}');
  const s = app.$("#s");
  s.value = "hello";
  s.dispatchEvent(new app.window.Event("input"));
  const n = app.$("#n");
  n.value = "41";
  n.dispatchEvent(new app.window.Event("input"));
  app.$("#c").click();
  assert.equal(app.text("#out"), "hello|42|true");
});

test("components receive reactive props and slots", async () => {
  const comp = 'component Badge(str label, str tone = "info") {\n  Span(class: "badge " + tone) { label $slot }\n}\n';
  const app = await run('import { Badge } from "../components/Badge.sinth"\nvar str l = "one"\nMain {\n  Badge(label: l, id: "b") { "!" }\n  Button(id: "x", onClick: l = "two") { "x" }\n}', { "components/Badge.sinth": comp });
  assert.equal(app.text("#b"), "one!");
  assert.equal(app.$("#b").className.includes("info"), true);
  app.$("#x").click();
  assert.equal(app.text("#b"), "two!");
});

test("text is never interpreted as HTML", async () => {
  const app = await run('var str v = "<b id=\\"inj\\">x</b>"\nMain { Paragraph(id: "p") { v } }');
  assert.equal(app.$("#inj"), null);
  assert.equal(app.text("#p"), '<b id="inj">x</b>');
});

test("javascript: URLs are blocked at runtime", async () => {
  const app = await run('var str u = "javascript:alert(1)"\nMain { Link(id: "a", href: u) { "x" } }');
  assert.equal(app.$("#a").getAttribute("href"), "about:blank#blocked");
});

test("event modifiers and watchers", async () => {
  const app = await run('var num hits = 0\nvar str log = ""\nwatch hits { log = "changed:" + value }\nMain {\n  Div(id: "outer", onClick: hits += 10) { Button(id: "inner", onClick.stop: hits += 1) { "b" } }\n  Paragraph(id: "log") { log }\n}');
  app.$("#inner").click();
  assert.equal(app.text("#log"), "changed:1");
});

test("script blocks can mutate state and call sinthRender", async () => {
  const app = await run('var num n = 0\nMain { Paragraph(id: "p") { n } }\nscript {\n  n = 5\n  setTimeout(() => { n = 7; sinthRender() }, 30)\n}');
  assert.equal(app.text("#p"), "5");
  await new Promise(r => setTimeout(r, 60));
  assert.equal(app.text("#p"), "7");
});

test("state changed from timers and callbacks updates the page", async () => {
  const app = await run('var num ticks = 0\nvar str[] log = []\nvar obj user = { name: "a" }\nonMount {\n  setTimeout(() => { ticks += 1 }, 0)\n  setTimeout(() => { log.push("x") }, 0)\n  Promise.resolve().then(() => { user.name = "b" })\n}\nMain { P(id: "t") { "ticks " + ticks } P(id: "l") { log.length } P(id: "u") { user.name } }');
  await new Promise(r => setTimeout(r, 20));
  await app.flush();
  assert.equal(app.text("#t"), "ticks 1");
  assert.equal(app.text("#l"), "1");
  assert.equal(app.text("#u"), "b");
});

test("functions called from timers update the page", async () => {
  const app = await run('var num n = 0\nfunction tick() {\n  n += 1\n}\nonMount { setTimeout(tick, 0) }\nMain { P(id: "n") { "n " + n } }');
  await new Promise(r => setTimeout(r, 20));
  await app.flush();
  assert.equal(app.text("#n"), "n 1");
});

test("for/else removes the empty branch once items are added and shows it again when emptied", async () => {
  const app = await run('var str[] items = []\nMain {\n  Ul(id: "l") { for it, i in items { Li(class: "row") { it } } else { Li(id: "empty") { "Nothing" } } }\n  Button(id: "add", onClick: items.push("x")) { "a" }\n  Button(id: "clear", onClick: items = []) { "c" }\n}');
  assert.equal(app.text("#empty"), "Nothing");
  app.$("#add").click();
  assert.equal(app.$("#empty"), null);
  assert.equal(app.doc.querySelectorAll("#l li").length, 1);
  app.$("#add").click();
  assert.equal(app.doc.querySelectorAll("#l li").length, 2);
  app.$("#clear").click();
  assert.equal(app.text("#empty"), "Nothing");
  assert.equal(app.doc.querySelectorAll("#l li").length, 1);
});

test("reactive values in page styles update CSS variables on the document", async () => {
  const app = await run('var num r = 4\nMain { Div(class: "box") { "b" } Button(id: "b", onClick: r = 9) { "r" } }\nstyle { .box { borderRadius: r + "px" } }');
  const vars = () => Array.from({ length: app.doc.documentElement.style.length }, (_, i) => app.doc.documentElement.style.item(i)).filter(n => n.startsWith("--sv-")).map(n => app.doc.documentElement.style.getPropertyValue(n));
  assert.deepEqual(vars(), ["4px"]);
  app.$("#b").click();
  assert.deepEqual(vars(), ["9px"]);
});

test("a cleanup returned from onMount runs when the component is removed", async () => {
  const app = await run('component Ticker {\n  var num n = 0\n  onMount {\n    const id = setInterval(() => { n += 1 }, 5)\n    return () => { clearInterval(id); window.cleaned = true }\n  }\n  Span { n }\n}\nvar bool on = true\nMain { if on { Ticker() } Button(id: "b", onClick: on = not on) { "x" } }');
  await app.flush();
  app.$("#b").click();
  assert.equal(app.window.cleaned, true);
});

test("Select with model shows the bound value on first render", async () => {
  const app = await run('var num pick = 2\nMain { Select(id: "s", model: pick) { for o in [1, 2, 3] { Option(value: o) { o } } } }');
  assert.equal(app.$("#s").value, "2");
});

test("a number field bound with model can be cleared while typing", async () => {
  const app = await run('var num q = 1\nvar bool reset = false\nMain { Input(id: "i", type: "number", model: q) Button(id: "r", onClick: q = 0) { "r" } }');
  const input = app.$("#i");
  input.value = "";
  input.dispatchEvent(new app.window.Event("input"));
  assert.equal(input.value, "");
  app.$("#r").click();
  assert.equal(input.value, "0");
});
