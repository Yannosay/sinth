"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { play } = require("./program-runner");

const lib = `export const store = { n: 0, list: [] };
export let count = 0;
export function bump() { count++; store.n++; store.list.push(count); return count; }
export class Box { constructor() { this.v = 1; } up() { this.v++; } }
export const box = new Box();
export class Counted { constructor() { box.up(); } }
export function each(list, f) { return list.map(f); }
export function push(l) { l.push(9); }
export async function later(o) { await 0; o.name += "!"; }
export let hits = 0;
export function total() { return hits; }
export class Reader { constructor() { this.value = hits; } }
globalThis.shared = { n: 0 };
globalThis.counter = 0;
document.addEventListener("click", () => { hits++; store.n++; store.list.push(hits); box.up(); shared.n++; counter++; window.ticks = hits; }, true);`;

const groups = {
  "what the browser owns": {
    "window property read": `Main { P { window.zz ?? "none" } Button(onClick: window.zz = (window.zz ?? 0) + 1) { "x" } }`,
    "window in function": `function f() -> str { return String(window.zz ?? 0) }
Main { P { f() } Button(onClick: window.zz = (window.zz ?? 0) + 1) { "x" } }`,
    "extern": `extern shared
Main { P { shared.n } Button(onClick: shared.n += 1) { "x" } Button(onClick: shared = { n: 50 }) { "y" } }`,
    "document title": `Main { P { document.title } Button(onClick: document.title += "x") { "x" } }`,
    "location hash": `Main { P { location.hash } Button(onClick: location.hash = "z" + n) { "x" } }`,
    "storage": `Main { P { localStorage.getItem("q") ?? "none" } Button(onClick: localStorage.setItem("q", String(n))) { "x" } Button(onClick: n += 1) { "n" } }`,
    "globalThis": `Main { P { globalThis.yy ?? 0 } Button(onClick: globalThis.yy = (globalThis.yy ?? 0) + 1) { "x" } }`,
    "dynamic global key": `const key = "kk"
Main { P { window[key] ?? 0 } Button(onClick: window[key] = (window[key] ?? 0) + 1) { "x" } }`,
    "alias of window": `const w = window
Main { P { w.zz ?? 0 } Button(onClick: w.zz = (w.zz ?? 0) + 1) { "x" } }`,
    "date now": `var num at = Date.now()
Main { P { at > 0 ? n : 0 } Button(onClick: n += 1) { "x" } }`,
    "Math.random": `Main { P { n + Math.random() * 0 } Button(onClick: n += 1) { "x" } }`,
  },
  "what a module owns": {
    "imported live binding": `import { count, bump } from "./lib.js"
Main { P { count } Button(onClick: bump()) { "x" } }`,
    "imported object": `import { store } from "./lib.js"
Main { P { store.n } P { store.list.length } Button(onClick: store.n += 1) { "x" } Button(onClick: store.list.push(1)) { "y" } }`,
    "imported object update": `import { store } from "./lib.js"
Main { P { store.n } Button(onClick: store.n++) { "x" } }`,
    "alias of import": `import { store } from "./lib.js"
const s = store
Main { P { s.n } Button(onClick: s.n += 1) { "x" } }`,
    "alias of import list": `import { store } from "./lib.js"
const s = store.list
Main { for x in s { P { x } } Button(onClick: s.push(3)) { "x" } }`,
    "class instance": `import { box } from "./lib.js"
Main { P { box.v } Button(onClick: box.up()) { "x" } }`,
    "new foreign class": `import { Box } from "./lib.js"
const b = new Box()
Main { P { b.v } Button(onClick: b.up()) { "x" } }`,
    "foreign mutates argument": `import { push } from "./lib.js"
Main { P { list.length } Button(onClick: push(list)) { "x" } }`,
    "foreign mutates later": `import { later } from "./lib.js"
Main { P { user.name } Button(onClick: async () => { await later(user) }) { "x" } }`,
    "await foreign": `import { later } from "./lib.js"
async function go() { await later(user) }
Main { P { user.name } Button(onClick: go()) { "x" } }`,
    "await promise value": `import { later } from "./lib.js"
async function go() { const p = later(user) await p }
Main { P { user.name } Button(onClick: go()) { "x" } }`,
    "foreign callback": `import { each } from "./lib.js"
Main { P { each(list, x => x + n).join() } Button(onClick: n += 1) { "x" } }`,
    "loop over foreign": `import { store, bump } from "./lib.js"
Main { for x in store.list { P { x } } Button(onClick: bump()) { "x" } }`,
    "loop foreign item": `import { store } from "./lib.js"
var bool on = true
onMount { store.list.push({ v: 1 }) }
Main { for x in store.list { P { x.v } Button(onClick: x.v += 1) { "x" } } }`,
    "loop with keyed foreign": `import { store } from "./lib.js"
Main { for x, i in store.list key i { P { x } } Button(onClick: store.list.unshift(n)) { "x" } }`,
    "try and foreign throw": `import { store } from "./lib.js"
function f() { try { store.n += 1 throw new Error("q") } catch e { user.name = e.message + store.n } }
Main { P { user.name } Button(onClick: f()) { "x" } }`,
    "destructured foreign": `import { store } from "./lib.js"
Main { P { store?.list?.[0] ?? "none" } Button(onClick: store.list.unshift(n)) { "x" } }`,
    "new intl by foreign": `const f = new Intl.NumberFormat("de")
Main { P { f.format(n) } Button(onClick: n += 1000) { "x" } }`,
    "timer": `import { store } from "./lib.js"
Main { P { store.n } P { n } Button(onClick: setTimeout(() => { store.n += 1 n += 1 }, 0)) { "x" } }`,
  },
  "what changes while nobody tells Sinth": {
    "imported number": `import { hits } from "./lib.js"
Main { P { hits } Button(onClick: n += 1) { n } }`,
    "imported object": `import { store } from "./lib.js"
Main { P { store.n } P { store.list.length } Button(onClick: n += 1) { n } }`,
    "second name": `import { store } from "./lib.js"
const s = store
Main { P { s.n } Button(onClick: n += 1) { n } }`,
    "function": `import { total } from "./lib.js"
function f() -> num { return total() * 2 }
computed num twice = f()
Main { P { f() } P { twice } P { total() } Button(onClick: n += 1) { n } }`,
    "namespace": `import * as lib from "./lib.js"
Main { P { lib.total() } P { lib.hits } P { lib.store.n } Button(onClick: n += 1) { n } }`,
    "class": `import { Reader, box } from "./lib.js"
Main { P { new Reader().value } P { box.v } Button(onClick: n += 1) { n } }`,
    "class of a namespace": `import * as lib from "./lib.js"
Main { P { new lib.Reader().value } Button(onClick: n += 1) { n } }`,
    "window": `import { box } from "./lib.js"
function f() -> str { return String(window.ticks ?? 0) }
Main { P { window.ticks ?? 0 } P { f() } P { globalThis["ticks"] ?? 0 } Button(onClick: n += 1) { n } }`,
    "extern": `import { box } from "./lib.js"
extern shared
extern counter
Main { P { shared.n } P { counter } Button(onClick: n += 1) { n } }`,
    "loop": `import { store } from "./lib.js"
function rows() -> any[] { return store.list }
Main { for x in store.list { Em { x } } for x in rows() { Strong { x } } for x, i in store.list key i { Item(v: x) } Button(onClick: n += 1) { n } }
component Item(any v) { P { v } }`,
    "condition": `import { total } from "./lib.js"
Main { if total() % 2 == 0 { P { "even" } } else { P { "odd" } } match total() { 1 => P { "one" } else => P { "more" } } Button(onClick: n += 1) { n } }`,
    "function given to a component": `import { hits } from "./lib.js"
component Show(fn get, fn each, fn swap) { P { get() } P { [1, 2].map(each).join() } P { Array.from([1], each).join() } P { JSON.stringify([1], (k, v) => v) } P { JSON.stringify({ a: 1 }, swap) } }
Main { Show(get: () => hits, each: x => x + hits, swap: (k, v) => k == "a" ? hits : v) Button(onClick: n += 1) { n } }`,
    "slot": `import { hits } from "./lib.js"
component Card(str label) { Section { label $slot } }
Main { Card(label: "h" + hits) { P { hits } } Button(onClick: n += 1) { n } }`,
    "attribute": `import { hits } from "./lib.js"
Main { P(title: "t" + hits, class: { on: hits % 2 == 1 }, style: { width: hits + "px" }) { "x" } Button(onClick: n += 1) { n } }`,
  },
  "what changes later": {
    "imported object": `import { store } from "./lib.js"
Main { P { store.n } Button(onClick: setTimeout(() => { store.n += 10 }, 0)) { "x" } }`,
    "imported list": `import { store } from "./lib.js"
Main { P { store.list.length } Button(onClick: setTimeout(() => { store.list.push(1) }, 0)) { "x" } }`,
    "extern": `import { box } from "./lib.js"
extern shared
extern counter
Main { P { shared.n } P { counter } Button(onClick: setTimeout(() => { shared = { n: shared.n + 100 } }, 0)) { "x" } Button(onClick: setTimeout(() => { counter++ }, 0)) { "y" } Button(onClick: setTimeout(() => { counter += 5 }, 0)) { "z" } }`,
    "window": `Main { P { window.late ?? 0 } Button(onClick: setTimeout(() => { window.late = (window.late ?? 0) + 1 }, 0)) { "x" } }`,
    "foreign call": `import { bump, count, push } from "./lib.js"
Main { P { count } P { list.length } Button(onClick: setTimeout(() => { bump() }, 0)) { "x" } Button(onClick: setTimeout(() => { push(list) }, 0)) { "y" } }`,
    "foreign class": `import * as lib from "./lib.js"
Main { P { lib.box.v } P { lib.count } Button(onClick: setTimeout(() => { lib.box.up() }, 0)) { "x" } Button(onClick: setTimeout(() => { lib.bump() }, 0)) { "y" } Button(onClick: setTimeout(() => { new lib.Counted() }, 0)) { "z" } }`,
    "foreign function of a Sinth module": `import * as shared from "../components/shared.sinth"
import { count } from "./lib.js"
Main { P { count } Button(onClick: setTimeout(() => { shared.act() }, 0)) { "x" } }`,
    "after an await": `import { later } from "./lib.js"
async function go() {
  const work = later(user)
  await work
}
Main { P { user.name } Button(onClick: setTimeout(() => { go() }, 0)) { "x" } }`,
    "function given to a component": `component Row(fn act) { Button(onClick: setTimeout(() => { act() }, 0)) { "x" } }
Main { P { user.name } P { n } Row(act: () => { user.name += "z" }) Row(act: () => { n += 1 }) }`,
    "object behind two names": `import { store } from "./lib.js"
var obj mine = {}
onMount { mine = [store][0] }
Main { P { mine.n ?? "-" } Button(onClick: setTimeout(() => { store.n += 10 }, 0)) { "x" } }`,
    "window behind two names": `var obj mine = {}
onMount { window.own = { n: 1 } mine = [window.own][0] }
Main { P { mine.n ?? "-" } Button(onClick: setTimeout(() => { window.own.n += 10 }, 0)) { "x" } }`,
  },
  "a value with two names": {
    "through a called arrow": `var num[] a = [1]
function up() { const c = (() => a)() c.push(1) }
Main { P { a.length } Button(onClick: up()) { "x" } }`,
    "sort in place in function": `var num[] nums = [3, 1, 2]
function sorted() -> num[] { const c = nums c.sort() return c }
Main { P { nums.join() } P { [...nums].sort().join() } Button(onClick: { sorted() }) { "x" } Button(onClick: nums.push(0)) { "y" } }`,
    "alias then mutate": `var obj[] rows = [{ v: 1 }]
function first() -> obj { return rows[0] }
function up() { const r = first() r.v += 1 }
Main { P { rows[0].v } Button(onClick: up()) { "x" } }`,
    "alias in Object.values": `var obj m = { a: { v: 1 } }
function up() { for x in Object.values(m) { x.v += 1 } }
Main { P { m.a.v } Button(onClick: up()) { "x" } }`,
    "alias through find": `var obj[] rows = [{ id: 1, v: 1 }]
function up() { const r = rows.find(x => x.id == 1) r.v += 1 }
Main { P { rows[0].v } Button(onClick: up()) { "x" } }`,
    "alias in slice": `var obj[] rows = [{ v: 1 }]
function up() { const c = rows.slice() c[0].v += 1 }
Main { P { rows[0].v } Button(onClick: up()) { "x" } }`,
    "alias in assign": `var obj a = { v: 1 }
function up() { const c = Object.assign(a, { v: a.v + 1 }) }
Main { P { a.v } Button(onClick: up()) { "x" } }`,
    "alias in cond": `var obj a = { v: 1 }
var obj b = { v: 10 }
function up(bool k) { const c = k ? a : b c.v += 1 }
Main { P { a.v } P { b.v } Button(onClick: up(true)) { "x" } Button(onClick: up(false)) { "y" } }`,
    "alias captured": `var num[] a = [1]
function up() { const c = a const f = () => { c.push(2) } f() }
Main { P { a.length } Button(onClick: up()) { "x" } }`,
    "alias in chain": `var num[] a = [3, 1]
function up() { const c = a.sort() c.push(5) }
Main { P { a.join() } Button(onClick: up()) { "x" } }`,
    "alias in array": `var obj a = { v: 1 }
function up() { const c = [a] c[0].v += 1 }
Main { P { a.v } Button(onClick: up()) { "x" } }`,
    "reassigned local": `var num[] a = [1]
function up() { var num[] c = [] c = a c.push(1) }
Main { P { a.length } Button(onClick: up()) { "x" } }`,
    "delete": `var obj a = { v: 1, w: 2 }
function drop(obj o) { delete o.v }
Main { P { Object.keys(a).join() } Button(onClick: drop(a)) { "x" } Button(onClick: a.v = 1) { "y" } }`,
    "argument mutated in function": `var num[] a = [1]
computed num[] c = a.map(x => x * 2)
function grow(num[] l) -> num { l.push(7) return l.length }
Main { P { c.join() } P { grow(c) } Button(onClick: a.push(3)) { "x" } }`,
    "argument passed on": `var num[] a = [1]
computed num[] c = a.map(x => x)
function grow(num[] l) -> num { l.push(7) return l.length }
function via(num[] l) -> num { return grow(l) }
Main { P { c.join() } P { via(c) } P { c.join() } Button(onClick: a.push(3)) { "x" } }`,
    "set and map": `var any s = new Set([1])
var any m = new Map()
Main { P { s.size } P { m.get("a") ?? "-" } P { [...s].join() } Button(onClick: s.add(n)) { "x" } Button(onClick: m.set("a", n)) { "y" } Button(onClick: n += 1) { "z" } }`,
    "date set": `var any d = new Date(0)
Main { P { d.getTime() } Button(onClick: d.setTime(d.getTime() + 5)) { "x" } }`,
  },
  "what a component was given": {
    "callback param": `component Row(fn act) { Button(onClick: act()) { "x" } }
Main { P { n } P { user.name } Row(act: () => { n += 1 }) Row(act: () => { user.name += "z" }) }`,
    "callback param in function": `component Row(fn act) { function go() { act(user2) } var obj user2 = { v: 1 } P { user2.v } Button(onClick: go()) { "x" } }
Main { Row(act: (o) => { o.v += 1 }) }`,
    "prop is object mutated in child": `component Edit(obj o) { Button(onClick: o.name += "q") { "x" } P { o.name } }
Main { P { user.name } Edit(o: user) }`,
  },
};

const shared = `import { bump } from "../pages/lib.js"
const act = bump`;

const page = body => {
  const imports = body.match(/^(import .*\n)+/)?.[0] ?? "";
  return `${imports}title = "a"\nvar num n = 1\nvar any[] list = [1]\nvar obj user = { name: "a", tags: ["x"] }\n${body.slice(imports.length)}`;
};

for (const [group, programs] of Object.entries(groups)) {
  test(`${group} is never shown stale`, async () => {
    for (const [name, body] of Object.entries(programs)) {
      const { trace, stale, problems } = await play({ "pages/index.sinth": page(body), "pages/lib.js": lib, "components/shared.sinth": shared }, 7, { steps: 10 });
      assert.deepEqual(problems, [], name);
      assert.deepEqual(stale, [], name);
      assert.ok(new Set(trace).size > 1, `${name}: nothing changed on the page`);
    }
  });
}

test("a function that changes its argument never changes a computed value", async () => {
  const { trace, stale } = await play({ "pages/index.sinth": `title = "a"
var num[] a = [1, 2]
var obj o = { v: 1, w: 2 }
computed num[] list = a.map(x => x)
computed obj copy = { ...o }
function grow(num[] l) -> num {
  if l.length > 0 { l.push(7) }
  return l.length
}
function via(num[] l) -> num { return grow(l) }
function byName(num[] l) -> num {
  l["push"](8)
  return l.length
}
function cut(obj l) -> num {
  delete l.v
  return Object.keys(l).length
}
function apply(any[] l, fn f) -> num {
  l.map(f)
  return l.length
}
function build(any[] l, fn f) -> num { return Array.from(l, f).length }
var obj[] rows = [{ n: 1 }]
computed obj[] items = rows.map(r => ({ ...r }))
function set(obj l) -> num {
  l.w = 9
  return l.w
}
Main {
  P { list.join() } P { grow(list) } P { list.join() } P { via(list) } P { list.join() } P { byName(list) } P { list.join() }
  P { Object.keys(copy).join() } P { cut(copy) } P { Object.keys(copy).join() } P { set(copy) } P { copy.w }
  P { items[0].n } P { apply(items, (x) => { x.n += 1 }) } P { items[0].n } P { build(items, (x) => { x.n += 1 }) } P { items[0].n }
}` }, 1);
  assert.deepEqual(stale, []);
  const shown = trace[0].match(/(?<=<p>)[^<]*/g);
  assert.deepEqual(shown, ["1,2", "3", "1,2", "3", "1,2", "3", "1,2", "v,w", "1", "v,w", "9", "2", "1", "1", "1", "1", "1"]);
});
