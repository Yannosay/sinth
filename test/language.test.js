"use strict";
// Patterns, match, destructuring, hyphenated names and the errors for JavaScript habits.
const test = require("node:test");
const assert = require("node:assert/strict");
const { run } = require("./dom");
const { build, compilePage, expectError } = require("./helpers");

const tick = (ms = 10) => new Promise(r => setTimeout(r, ms));
const warnings = src => compilePage(src).diagnostics.items.map(d => d.code);

test("patterns replace, test and split in the browser and in prerendered HTML", async () => {
  const src = `var str s = "a  b   c"
var str email = "ada@example.com"
Main {
  Paragraph(id: "spaces") { s.replace(/\\s+/g, " ") }
  Paragraph(id: "valid") { /^[^@]+@[^@]+\\.[a-z]+$/i.test(email) ? "ok" : "bad" }
  Paragraph(id: "parts") { "1, 2;3".split(/[,;]\\s*/).join("|") }
  Paragraph(id: "division") { 10 / 2 / 5 }
}`;
  const app = await run(src);
  assert.equal(app.text("#spaces"), "a b c");
  assert.equal(app.text("#valid"), "ok");
  assert.equal(app.text("#parts"), "1|2|3");
  assert.equal(app.text("#division"), "1");
  const { text } = await build({ "pages/index.sinth": src });
  assert.match(text("index.html"), /<p id="spaces">a b c<\/p>/);
  assert.match(text("index.html"), /<p id="valid">ok<\/p>/);
});

test("invalid patterns are compile errors", () => {
  expectError(() => compilePage(`Main { Paragraph { "x".replace(/[a-/g, "") } }`), "E0003");
  expectError(() => compilePage(`Main { Paragraph { "x".replace(/a/q, "") } }`), "E0003");
});

test("match works as a value, in functions and in markup", async () => {
  const app = await run(`var str status = "paid"
var num n = 15
function label(str s) -> str {
  match s {
    "paid" => return "Paid"
    "open", "pending" => {
      return "Waiting"
    }
    else => return "Unknown"
  }
}
Main {
  Paragraph(id: "value") { match status { "paid" => "Paid"  "open" => "Open"  else => "?" } }
  Paragraph(id: "guards") { match { if n < 10 => "small"  if n < 20 => "medium"  else => "large" } }
  Paragraph(id: "fn") { label("pending") + label("x") }
  Div(id: "markup") {
    match status {
      "paid" => Strong { "Paid" }
      else => Span { "Not paid" }
    }
  }
  Button(id: "b", onClick: status = "open") { "open" }
}`);
  assert.equal(app.text("#value"), "Paid");
  assert.equal(app.text("#guards"), "medium");
  assert.equal(app.text("#fn"), "WaitingUnknown");
  assert.equal(app.$("#markup strong")?.textContent, "Paid");
  app.$("#b").click();
  await tick();
  assert.equal(app.text("#value"), "Open");
  assert.equal(app.$("#markup span")?.textContent, "Not paid");
});

test("match evaluates a complex subject once", async () => {
  const app = await run(`var num calls = 0
function next() -> num {
  calls += 1
  return 2
}
function pick() -> str {
  match next() {
    1 => return "one"
    2 => return "two"
    else => return "many"
  }
}
const str picked = pick()
Main { Paragraph(id: "o") { picked + calls } }`);
  assert.equal(app.text("#o"), "two1");
});

test("match needs if arms without a subject, and else last", () => {
  expectError(() => compilePage(`Main { Paragraph { match { "a" => 1 } } }`), "E0100");
  expectError(() => compilePage(`var num n = 1\nMain { Paragraph { match n { else => 1  2 => 2 } } }`), "E0100");
});

test("destructuring declares one name per property or item", async () => {
  const app = await run(`const obj order = { id: 7, customer: { name: "Ada" } }
const { id, customer: buyer, total = 0 } = order
var [first, , third, ...others] = [1, 2, 3, 4, 5]
function area() -> num {
  const { w, h } = { w: 3, h: 4 }
  return w * h
}
Main { Paragraph(id: "o") { id + buyer.name + total + first + third + others.length + area() } }`);
  assert.equal(app.text("#o"), "7Ada013212");
});

test("patterns work as parameters of functions, in the browser, in the HTML and with types", async () => {
  const src = `type Order { num id  str customer  num total  str? currency }
const Order[] orders = [{ id: 7, customer: "Ada", total: 40 }, { id: 8, customer: "Grace", total: 5 }]
var obj[] rows = [{ n: 1 }, { n: 2 }]
var num sum = 0
function price({ total, currency = "€" }: Order, num digits = 0) -> str { return total.toFixed(digits) + currency }
function id(Order { id }) { return id }
function first([a, , c = "c"] = ["x"]) { return a + c }
function row({ id, customer: name }: Order) -> ui { Li { id + name } }
async function add({ total }) { await null; sum += total }
Main {
  Paragraph(id: "o") { orders.map(({ id, customer }) => id + customer).join() + price(orders[0]) + id(orders[1]) + first() + orders.reduce((n, { total }) => n + total, 0) }
  Paragraph(id: "e") { Object.entries({ a: 1, b: 2 }).map(([key, value], i) => key + value + i).join() }
  Ul { for o in orders { row(o) } }
  Button(id: "add", onClick: add(orders[1])) { sum }
  Button(id: "rows", onClick: rows = rows.map(({ n }) => ({ n: n + 1 }))) { rows.map(({ n }) => n).join() }
  Button(id: "target", onClick: ({ target }) => { target.dataset.hit = "yes" }) { "x" }
}`;
  const { text } = await build({ "pages/index.sinth": src });
  assert.match(text("index.html"), /<p id="o">7Ada,8Grace40€8xc45<\/p><p id="e">a10,b21<\/p><ul><li>7Ada<\/li><li>8Grace<\/li><\/ul>/);
  const app = await run(src);
  assert.equal(app.text("#o"), "7Ada,8Grace40€8xc45");
  assert.equal(app.text("ul"), "7Ada8Grace");
  for (const id of ["add", "rows", "target"]) app.$("#" + id).click();
  await tick();
  assert.equal(app.text("#add"), "5");
  assert.equal(app.text("#rows"), "2,3");
  assert.equal(app.$("#target").dataset.hit, "yes");
  expectError(() => compilePage(src.replace("{ id, customer: name }: Order", "{ id, custmer: name }: Order")), "E0405");
  expectError(() => compilePage("component A({ a }) { Paragraph { a } }\nMain { A(a: 1) }"), "E0100");
});

test("watch follows several values in a list and runs once for all of them", async () => {
  const app = await run(`var num a = 1
var num b = 1
var num runs = 0
var str last = ""
watch [a, b] { runs += 1; last = previous.join() + ">" + value.join() }
const obj[] watched = [{ n: 1 }]
Main {
  Paragraph(id: "o") { runs + " " + last }
  Button(id: "both", onClick: { a += 1; b += 1 }) { "x" }
}`);
  assert.equal(app.text("#o"), "0 ");
  app.$("#both").click();
  await tick();
  assert.equal(app.text("#o"), "1 1,1>2,2");
});

test("a function inside a value may use the variable the value belongs to", async () => {
  const src = `var num ticks = 0
var str timer = "outer"
const handle = setInterval(() => { ticks += 1; if ticks == 2 { clearInterval(handle) } }, 1)
function later() {
  const timer = setTimeout(() => { ticks += typeof timer != "string" ? 100 : 1000 }, 5)
}
Main { Button(id: "b", onClick: later()) { ticks + timer } }`;
  const app = await run(src);
  await tick(20);
  assert.equal(app.text("#b"), "2outer");
  app.$("#b").click();
  await tick(20);
  assert.equal(app.text("#b"), "102outer");
  const reject = (code, name) => expectError(() => compilePage(`var num price = 1\nvar num[] list = [1]\n${code}\nMain { "x" }`), name);
  reject("function f() { const price = price * 2; return price }", "E0204");
  reject("component A() { var num price = price + 1\n P { price } }", "E0204");
  reject("function f() { const list = list.map((n) => n + list.length); return list }", "E0204");
  reject("function f() { const other = other + 1; return other }", "E0302");
  compilePage(`var num price = 1\nfunction f() { const all = [1].map((price) => price * 2); return all }\nMain { "x" }`);
});

test("hyphenated names work where they are declared; a-b is still subtraction", async () => {
  const app = await run(`var str hello-world = "hi"
var num a = 5
var num b = 2
function shout-it(str first-name) -> str { return first-name.toUpperCase() }
Main {
  Paragraph(id: "o") { hello-world + " " + shout-it("ada") + " " + (a-b) }
  Button(id: "b", onClick: hello-world = "changed") { "x" }
}`);
  assert.equal(app.text("#o"), "hi ADA 3");
  app.$("#b").click();
  await tick();
  assert.equal(app.text("#o"), "changed ADA 3");
});

test("errors and warnings point JavaScript habits to the Sinth way", () => {
  const hint = (src, code) => expectError(() => compilePage(src), code).diagnostic;
  assert.match(hint(`let x = 1\nMain { "x" }`, "E0100").message, /var' or 'const'/);
  assert.match(hint(`function f() -> str {\n  switch (k) { }\n}\nMain { "x" }`, "E0100").message, /match/);
  assert.match(hint(`function f() {\n  for (const x of xs) { }\n}\nMain { "x" }`, "E0100").message, /for item in list/);
  assert.match(hint(`Main { <div>hi</div> }`, "E0100").message, /not HTML or JSX/);
  assert.ok(compilePage(`var num n = 1\nMain { Paragraph { n === 1 ? "y" : "n" } }`).js.includes("n === 1"));
  assert.ok(compilePage(`export function f() -> num { return 1 }\nMain { Paragraph { f() } }`).js.includes("function f"));
  assert.deepEqual(warnings(`var str s = "a-b"\nMain { Paragraph { s.replace("-", "+") } }`), ["W0202"]);
  assert.deepEqual(warnings(`var str s = "a-b"\nMain { Paragraph { s.replaceAll("-", "+") + s.replace(/-/, "+") } }`), []);
});

test("hyphenated names cross files, name component parameters and loop variables", async () => {
  const app = await run(`import { format-date, Card } from "../components/lib.sinth"
var str[] my-items = ["a", "b"]
Main {
  Div(id: "card") { Card(card-title: format-date("2020")) }
  Div(id: "list") { for each-item in my-items { Span { each-item } } }
}`, { "components/lib.sinth": `function format-date(str iso-year) -> str { return "Y" + iso-year }\ncomponent Card(str card-title) { Strong { card-title } }\n` });
  assert.equal(app.text("#card"), "Y2020");
  assert.equal(app.text("#list"), "ab");
});

test("Heading takes its level from a variable or parameter", async () => {
  const app = await run(`component Section(str title, num level = 2) { Heading(level: level) { title } }
Main { Div(id: "o") { Section(title: "A", level: 3) Section(title: "B") Section(title: "C", level: 9) } }`);
  assert.deepEqual([...app.$("#o").children].map(h => h.tagName), ["H3", "H2", "H6"]);
});

test("functions never leak their compiled code into the page", async () => {
  const fn = `function myFunction(str greeting_name) -> ui {\n  Heading() { f"Wassup, {greeting_name}" }\n}\n`;
  for (const use of [`Main { myFunction }`, `Main { Paragraph { myFunction } }`, `Main { Paragraph { "x" + myFunction } }`, `Main { Paragraph { f"x {myFunction}" } }`]) {
    const d = expectError(() => compilePage(fn + use), "E0372").diagnostic;
    assert.match(d.hint, /myFunction\(greeting_name\)/);
  }
  // Values the compiler cannot see (any) are caught by the runtime and the prerenderer.
  const src = `var any cb = (x) => x * 2\nMain { Paragraph(id: "o") { cb } }`;
  const app = await run(src);
  assert.equal(app.text("#o"), "");
  const { text } = await build({ "pages/index.sinth": src });
  assert.doesNotMatch(text("index.html"), /=>/);
});

test("missing and extra arguments explain the signature and the fix", () => {
  const fn = `function myFunction(str greeting_name, num number_custom) -> ui {\n  Heading() { greeting_name }\n}\n`;
  const missing = expectError(() => compilePage(fn + `myFunction("Boy!")\n`), "E0315").diagnostic;
  assert.match(missing.hint, /myFunction\(str greeting_name, num number_custom\)/);
  assert.match(missing.hint, /num number_custom = 0/);
  assert.match(expectError(() => compilePage(fn + `myFunction("a", 1, 2)\n`), "E0314").diagnostic.hint, /Expected: myFunction/);
  assert.ok(compilePage(fn.replace("num number_custom", "num number_custom = 0") + `myFunction("Boy!")\nmyFunction("Losers!", 20)\n`).js);
  assert.match(expectError(() => compilePage(`var num n = "hello"\nMain { Paragraph { n } }`), "E0403").diagnostic.hint, /Number\(value\)/);
});

test("an omitted nullable parameter is null, so != null tells whether it was passed", async () => {
  const src = `function greet(str name, num? count) -> ui {
  Heading() { name }
  if count != null {
    Paragraph { f"Number: {count}" }
  }
}
component Tag(str label, num? count) { Span { label + (count != null ? " (" + count + ")" : "") } }
Div(id: "o") {
  greet("a")
  greet("b", 20)
  Tag(label: "c")
  Tag(label: "d", count: 0)
}`;
  const app = await run(src);
  const shown = () => app.$("#o").textContent;
  assert.equal(shown(), "abNumber: 20cd (0)");
  const { text } = await build({ "pages/index.sinth": src });
  assert.doesNotMatch(text("index.html"), /Number: <\/p>/);
  assert.match(text("index.html"), /d \(0\)/);
});

test("a default value means the same everywhere in its component", async () => {
  const source = `title = "a"
var num n = 7
component Box(num size = n, num big = size * 2, fn act = () => { n += 10 }) {
  var num total = 0
  for n in [1, 2] { P { f"{size}:{big}" } }
  Button(onClick: { const n = 100 total = size + n * 0 }) { total }
  Button(onClick: act()) { "act" }
}
Main { Box Button(onClick: n += 1) { "n" } }`;
  const { doc, flush } = await run(source);
  const shown = () => [...doc.querySelectorAll("p")].map(p => p.textContent).join();
  const [total, act, more] = doc.querySelectorAll("button");
  assert.equal(shown(), "7:14,7:14");
  more.click();
  await flush();
  assert.equal(shown(), "8:16,8:16");
  total.click();
  act.click();
  await flush();
  assert.equal(total.textContent, "8");
  assert.equal(shown(), "18:36,18:36");
  const { text } = await build({ "pages/index.sinth": source });
  assert.equal(text("index.html").match(/7:14/g).length, 2);
});

test("a mistake in a default value is found even when the parameter is not used", () => {
  const { loc } = expectError(() => compilePage("component Card(bool open = missing) { Div { \"a\" } }\nMain { Card }"), "E0302");
  assert.deepEqual([loc.line, loc.col], [1, 28]);
  const { diagnostics } = compilePage("component A(num n = \"a\", str s = null, any[] l = []) { P { n } }\nfunction f(bool b = 1) -> bool { return b }\nMain { A(n: 1) f() }");
  assert.deepEqual(diagnostics.warnings.map(w => [w.code, w.message]), [["W0403", "The default of 'b' does not fit its type bool"], ["W0403", "The default of 'n' does not fit its type num"]]);
});
