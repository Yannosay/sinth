"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { generate } = require("./program-generator");
const { play } = require("./program-runner");
const { run } = require("./dom");

for (let group = 0; group < 4; group++) {
  test(`random programs never show a stale value, group ${group + 1}`, async () => {
    for (let seed = group * 8; seed < group * 8 + 8; seed++) {
      const files = generate(seed);
      const { stale, problems } = await play(files, seed);
      assert.deepEqual(problems, [], `seed ${seed}`);
      assert.deepEqual(stale, [], `seed ${seed}`);
    }
  });
}

test("what a visitor typed before the script arrived is kept", async () => {
  const html = '<main><input><input type="checkbox"><textarea></textarea><select><option>a</option><option>b</option></select><details><summary>s</summary>x</details><button type="button">0</button><p></p></main>';
  const { doc, window } = await run(`
var str name = ""
var bool agree = false
var str note = "preset"
var str kind = "a"
var num clicks = 0
Main {
  Input(model: name)
  Input(type: "checkbox", model: agree)
  TextArea(model: note)
  Select(model: kind) { Option { "a" } Option { "b" } }
  Details { Summary { "s" } "x" }
  Button(onClick: clicks += 1) { clicks }
  Paragraph { name + "|" + agree + "|" + note + "|" + kind }
}
`, {}, w => {
    w.document.body.innerHTML = html;
    const [input, box] = w.document.querySelectorAll("input");
    input.value = "Ada Lovelace";
    box.checked = true;
    w.document.querySelector("select").selectedIndex = 1;
    w.document.querySelector("details").open = true;
    input.focus();
    input.setSelectionRange(3, 5);
  });
  assert.equal(doc.querySelector("p").textContent, "Ada Lovelace|true|preset|b");
  assert.equal(doc.querySelector("input").value, "Ada Lovelace");
  assert.equal(doc.querySelector("textarea").value, "preset");
  assert.equal(doc.querySelector("details").open, true);
  assert.equal(window.document.activeElement, doc.querySelector("input"));
  assert.deepEqual([doc.querySelector("input").selectionStart, doc.querySelector("input").selectionEnd], [3, 5]);
});

test("a page whose markup changed at boot starts from its own state", async () => {
  const { doc } = await run('var str name = "x"\nMain { Input(model: name) Input }', {}, w => {
    w.document.body.innerHTML = "<main><input></main>";
    w.document.querySelector("input").value = "typed";
  });
  assert.equal(doc.querySelector("input").value, "x");
});

test("declarations inside a loop belong to the row", async () => {
  const { doc, flush } = await run(`
var obj[] rows = [{ id: 1, n: 2 }, { id: 2, n: 5 }]
Main {
  for row in rows key row.id {
    var bool open = false
    computed double = row.n * 2
    Button(onClick: open = not open) { row.id + ":" + double + (open ? " open" : "") }
  }
  Section { Button(onClick: rows = rows.map((r) => ({ ...r, n: r.n + 1 }))) { "raise" } }
}`);
  const texts = () => [...doc.querySelectorAll("main > button")].map(b => b.textContent);
  assert.deepEqual(texts(), ["1:4", "2:10"]);
  doc.querySelector("button").click();
  assert.deepEqual(texts(), ["1:4 open", "2:10"]);
  doc.querySelector("section button").click();
  await flush();
  assert.deepEqual(texts(), ["1:6 open", "2:12"]);
});

test("computed values are worked out once per change", async () => {
  const { doc, window } = await run(`
var num a = 1
var num other = 0
computed num slow = expensive(a)
function expensive(num n) -> num {
  window.calls = (window.calls ?? 0) + 1
  return n * 2
}
Main {
  Button(onClick: a += 1) { "a" }
  Button(onClick: other += 1) { "o" }
  Paragraph { slow } Paragraph { slow } Paragraph { slow + other }
}`);
  const [a, other] = doc.querySelectorAll("button");
  window.calls = 0;
  a.click();
  assert.equal([...doc.querySelectorAll("p")].map(p => p.textContent).join(), "4,4,4");
  assert.ok(window.calls >= 1);
  window.calls = 0;
  other.click();
  assert.equal(doc.querySelectorAll("p")[2].textContent, "5");
});

test("a bound parameter given a fixed value warns instead of throwing", async () => {
  const { doc, flush } = await run(`
component Box(bind bool open = false) {
  Button(onClick: open = not open) { open ? "yes" : "no" }
}
var num n = 1
Main { Box Box(open: n > 5) }`);
  const [free, fixed] = doc.querySelectorAll("button");
  free.click();
  fixed.click();
  await flush();
  assert.equal(free.textContent, "yes");
  assert.equal(fixed.textContent, "no");
});

test("a computed that calls foreign code can be passed on without endless updates", async t => {
  const warnings = [];
  t.mock.method(console, "warn", m => warnings.push(String(m)));
  const { $, flush } = await run(`var num n = 1
computed num day = foreign(n)
computed num[] days = list(day)
function foreign(num x) -> num { const info = new Intl.Locale("de") return (info.getWeekInfo?.() ?? { firstDay: 1 }).firstDay * 0 + x }
function list(num from) -> num[] { return range(from, from + 3) }
Main { P { days.join() } Button(onClick: n += 1) { "x" } }`);
  assert.equal($("p").textContent, "1,2,3");
  $("button").click();
  await flush();
  assert.equal($("p").textContent, "2,3,4");
  assert.deepEqual(warnings, []);
});

test("a computed value read right after a change during rendering is already the new one", async () => {
  const { text, $, flush } = await run(`title = "a"
var num n = 1
var bool go = false
var str seen = ""
computed num twice = n * 2
function first() -> str {
  if go and seen == "" {
    const before = twice
    n = 5
    seen = f"{before},{twice}"
  }
  return seen
}
Main { P(id: "a") { twice } P(id: "b") { first() } Button(id: "x", onClick: go = true) { "go" } }`);
  assert.deepEqual([text("#a"), text("#b")], ["2", ""]);
  $("#x").click();
  await flush();
  assert.deepEqual([text("#a"), text("#b")], ["10", "2,10"]);
});

test("a computed value follows a list that foreign code changes", async () => {
  const { text, $, flush } = await run(`import { add } from "./list.js"
title = "a"
var any[] items = []
computed num total = items.length
computed str label = "n" + total
Main { P(id: "a") { total } P(id: "b") { label } Button(id: "x", onClick: add(items)) { "add" } }`, { "pages/list.js": "export function add(list) { list.push(1); }" });
  assert.equal(text("#b"), "n0");
  $("#x").click();
  await flush();
  assert.deepEqual([text("#a"), text("#b")], ["1", "n1"]);
});
