"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const { project } = require("./helpers");
const { buildProject } = require("../dist/project/build");
const { DEV_CLIENT } = require("../dist/server/client");

async function stateKeys(source) {
  const out = await buildProject(project({ "pages/index.sinth": source }, "development"), { write: false, devClient: "/client.js" });
  const js = [...out.files].filter(([k]) => k.endsWith(".js")).map(([, f]) => Buffer.from(f.contents).toString()).join("\n");
  return [...new Set(js.match(/(count|items):[a-z0-9]{6}/g))].sort();
}

const page = (count, items, text) => `var num count = ${count}\nvar str[] items = ${items}\nMain { Button(onClick: count += 1) { "${text} " + count } for i in items { P { i } } }`;

test("hot reload keeps a variable until its start value changes", async () => {
  const before = await stateKeys(page(0, '["a"]', "Clicks"));
  assert.equal(before.length, 2);
  assert.deepEqual(await stateKeys(page(0, '["a"]', "Taps")), before);
  const count = await stateKeys(page(5, '["a"]', "Clicks"));
  assert.notEqual(count[0], before[0]);
  assert.equal(count[1], before[1]);
  const items = await stateKeys(page(0, '["a", "b"]', "Clicks"));
  assert.equal(items[0], before[0]);
  assert.notEqual(items[1], before[1]);
});

function client() {
  let source;
  const calls = { reloads: 0 };
  const context = vm.createContext({
    location: { pathname: "/about", reload: () => { calls.reloads++; } },
    sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    document: { getElementById: () => null, querySelectorAll: () => [], createElement: () => ({}), head: { appendChild: el => { calls.css = el.href; } } },
    addEventListener() {}, scrollX: 0, scrollY: 0, console,
    EventSource: class { constructor() { source = this; } },
  });
  vm.runInContext(DEV_CLIENT, context);
  return { calls, send: msg => source.onmessage({ data: JSON.stringify(msg) }) };
}

const about = { route: "/about", js: "/a.js", css: "/a.css", jsHash: "j", cssHash: "c", head: "h", body: "b" };

test("the page reloads when only its static markup changed", () => {
  const { calls, send } = client();
  send({ type: "init", pages: [about], error: null, base: "/" });
  send({ type: "update", pages: [about], full: false });
  assert.equal(calls.reloads, 0);
  send({ type: "update", pages: [{ ...about, cssHash: "c2" }], full: false });
  assert.equal(calls.reloads, 0);
  assert.match(calls.css, /^\/a\.css\?t=/);
  send({ type: "update", pages: [{ ...about, cssHash: "c2", body: "b2" }], full: false });
  assert.equal(calls.reloads, 1);
});
