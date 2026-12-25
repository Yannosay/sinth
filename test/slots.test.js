"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { run } = require("./dom");
const { build, compilePage, expectError } = require("./helpers");

const LIST = `component List(any[] items, str filter = "") {
  var num chosen = -1
  function choose(num i) { chosen = i }
  Ul {
    for item, i in items if item.name.includes(filter) {
      Li { $slot(name: "row", item: item, index: i, active: i == chosen, choose) { item.name } }
    }
  }
  Footer { $slot(count: items.length) }
}
`;

test("a component gives values to its slots and they stay live", async () => {
  const app = await run(`${LIST}
var obj[] people = [{ name: "Ada" }, { name: "Linus" }]
var str prefix = "#"
Main {
  List(items: people) with count {
    Strong { count + " people" }
    slot(name: "row") with item as person, index, active, choose {
      Button(onClick: choose(index), class: active ? "on" : "") { prefix + index + person.name }
      Button(class: "ren", onClick: person.name = person.name + "!") { "rename" }
    }
  }
  Button(id: "add", onClick: people.push({ name: "Grace" })) { "add" }
  Button(id: "pre", onClick: prefix = "%") { "prefix" }
}`);
  const { $, doc, flush } = app;
  const rows = () => [...doc.querySelectorAll("li button:first-child")].map(b => (b.className ? "*" : "") + b.textContent).join();
  assert.equal(rows(), "#0Ada,#1Linus");
  assert.equal($("strong").textContent, "2 people");
  doc.querySelectorAll("li button:first-child")[1].click();
  await flush();
  assert.equal(rows(), "#0Ada,*#1Linus");
  $("#add").click();
  $("#pre").click();
  await flush();
  assert.equal(rows(), "%0Ada,*%1Linus,%2Grace");
  assert.equal($("strong").textContent, "3 people");
  $(".ren").click();
  await flush();
  assert.equal(rows(), "%0Ada!,*%1Linus,%2Grace");
});

test("slot values are prerendered, and an empty slot shows its fallback", async () => {
  const { text } = await build({ "pages/index.sinth": `${LIST}\nMain { List(items: [{ name: "Ada" }]) { slot(name: "row") with item { Em { item.name } } } List(items: [{ name: "Bo" }]) }` });
  const html = text("index.html").replace(/<!--.*?-->/g, "");
  assert.match(html, /<li[^>]*><em>Ada<\/em><\/li>/);
  assert.match(html, /<li[^>]*>Bo<\/li>/);
});

test("slots nest and pass values on", async () => {
  const { $ } = await run(`component Inner(num n) { $slot(value: n * 2) }
component Outer(num n) { Inner(n: n) with value { $slot(result: value + 1) } }
Main { Outer(n: 4) with result { P { result } } }`);
  assert.equal($("p").textContent, "9");
});

test("mistakes with slot values are errors", () => {
  const page = body => () => compilePage(`${LIST}\nMain { ${body} }`);
  assert.match(expectError(page('List(items: []) { slot(name: "row") with itm { P { itm } } }'), "E0317").diagnostic.hint, /'item'/);
  assert.match(expectError(page("List(items: []) with item { P { item } }"), "E0317").diagnostic.hint, /It gives: count/);
  expectError(page("Div with item { P { item } }"), "E0317");
  expectError(page('List(items: []) { slot(name: "row") with item, item { P { item } } }'), "E0202");
  expectError(page('List(items: []) { slot(name: "row") with item { Button(onClick: item = 3) { "x" } } }'), "E0394");
  expectError(page("List(items: [])  P { count }"), "E0302");
});

test("attributes reach a component that is the root of another, also when it opens later", async () => {
  const { $, doc, flush } = await run(`component Box(bool open) { if open { Div { "x" } } }
component Menu(bool open, num size = 1) {
  Box(open: open)
  Footer { "f" }
  style { font-size: size + "px" }
}
var bool open = false
var num size = 2
Main { Menu(open: open, class: "m", title: open ? "a" : "b", size: size) }
Button(onClick: { open = not open; size += 1 }) { "t" }`);
  assert.equal(doc.querySelectorAll(".m, [title]").length, 0);
  $("button").click();
  await flush();
  assert.equal($("div").getAttribute("title"), "a");
  assert.ok($("div").classList.contains("m"));
  assert.match($("div").getAttribute("style") ?? "", /3px/);
  assert.equal(doc.querySelectorAll(".m, [title]").length, 1);
});
