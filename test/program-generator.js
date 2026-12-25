"use strict";

function random(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const STORE = `var num count = 1
var obj[] log = []
computed num twice = count * 2
computed num entries = log.length + count
function bumpStore(num by = 1) {
  count += by
  log.push({ by: by })
}
function clearStore() { log = [] }
function storeSum() -> num { return log.reduce((t, e) => t + e.by, 0) + twice }
function doubled(num n) -> num { return n * 2 }
function lastFirst(obj[] list) -> obj[] { return list.reverse() }
const describe = (n) => f"<{n}:{count}>"
`;

const LIBRARY = `let total = 0;
export const shared = { hits: 0 };
export function libBump(by = 1) { total += by; shared.hits++; return total; }
export function libTotal() { return total; }
export async function libLater() { await null; total += 10; shared.hits += 2; }
export function touchItem(item) { if (item) item.n += 3; }
export function plus(n) { return n + 1; }
`;

function generate(seed) {
  const next = random(seed);
  const pick = list => list[Math.floor(next() * list.length)];
  const chance = p => next() < p;
  let ids = 0;
  const lookalike = next() < 0.1;
  const mutatesWhileRendering = next() < 0.15;
  const feature = Array.from({ length: 40 }, () => next() < 0.35);

  const num = (ctx, depth = 0) => {
    const base = ["a", "b", "items.length", "count", "twice", "o.x", "o.deep.y", "chained", "shown.length", "total()", "storeSum()", "mixed(a)", "String(b).length", "4"];
    if (ctx.item) base.push(`${ctx.item}.n`, `${ctx.item}.n`, ctx.index, `score(${ctx.item})`, `${ctx.item}.tags.length`);
    if (ctx.component) base.push("value", "value", "own", "own", "scaled", "row.n", "local()", "limit");
    if (ctx.local) base.push(ctx.local, ctx.local);
    if (depth > 1) return pick(base);
    const plain = [
      () => pick(base), () => pick(base), () => pick(base),
      () => `(${num(ctx, depth + 1)} + ${num(ctx, depth + 1)})`,
      () => `Math.max(${num(ctx, depth + 1)}, ${num(ctx, depth + 1)})`,
      () => `items.filter((x) => x.n > ${num(ctx, depth + 1)}).length`,
      () => `items.reduce((t, x) => t + x.n * a, 0)`,
      () => `(${bool(ctx, depth + 1)} ? ${num(ctx, depth + 1)} : ${num(ctx, depth + 1)})`,
      () => "libTotal()", () => "shared.hits", () => "counter.get()", () => "tools.sum()", () => (lookalike ? "tools.map()" : "tools.count()"), () => "plus(a)",
      () => "store.count", () => "store.entries", () => "ticker()", () => "doubled(b)", () => "held.size",
      () => "current().x",
    ];
    const mutating = ["copyAndSort().length", "newest(shown)?.n ?? 0", "lastFirst(shown)[0]?.n ?? 0"];
    const choices = plain.filter((_, i) => i < 5 || feature[i]);
    if (mutatesWhileRendering) choices.push(...mutating.map(m => () => m));
    return pick(choices)();
  };
  const bool = (ctx, depth = 0) => pick([
    () => "flag", () => `${num(ctx, depth + 1)} > ${num(ctx, depth + 1)}`, () => `${num(ctx, depth + 1)} % 2 == 0`,
    () => "items.some((x) => x.done)", () => "word.includes(\"a\")", () => `held.has(${pick(["a", "b", "1", "2"])})`,
    () => "not flag", () => (ctx.item ? `${ctx.item}.done` : "flag"), () => "picked == items[0]",
  ])();
  const text = ctx => pick([
    () => `"" + ${num(ctx)} + "/" + word`, () => `f"{a}/{word}"`, () => "word.toUpperCase()", () => "label(a)", () => "describe(b)",
    () => `"n" + ${num(ctx)}`, () => "items.map((x) => x.n).join(\"-\")", () => "shown.map((x) => label(x.n)).join()", () => `(${bool(ctx)} ? "yes" : word)`,
    () => (ctx.component ? "title" : "word"), () => "picked?.n",
  ])();

  const replaceList = () => pick([
    "items = items.map((x) => ({ ...x, n: x.n + 1 }))", "items = items.toReversed()", "items = items.slice(1)",
    "items = [{ id: uid(), n: a, done: true, tags: [] }, ...items]", "items = items.filter((x) => x != items[0])",
  ]);
  const action = (ctx, depth = 0) => pick([
    replaceList, replaceList, replaceList, replaceList, replaceList, replaceList, replaceList, replaceList,
    () => `a += ${pick(["1", "2", "b"])}`, () => "a++", () => `b = ${num(ctx)} % 50`, () => "flag = not flag", () => "word = word + \"a\"", () => "word = \"\"",
    () => `items.push({ id: uid(), n: ${num(ctx)} % 30, done: flag, tags: [] })`,
    () => `items = [...items, { id: uid(), n: b % 9, done: false, tags: [1] }]`,
    () => "items = items.filter((x) => x.n % 3 != 0)", () => "items.reverse()", () => "items.sort((x, y) => x.n - y.n)", () => "items = items.slice(1)", () => "items = [items[1], items[0]].filter((x) => x)",
    () => "items.pop()", () => "if items[0] { items[0].n += 1 }", () => "if items[1] { items[1].done = not items[1].done }", () => "if items[0] { items[0].tags.push(a) }",
    () => "o.x += 1", () => "o = { x: b, deep: { y: a } }", () => "o.deep.y++", () => "Object.assign(o, { x: a })", () => "o.deep = { y: 7 }",
    () => "bumpStore(2)", () => "count += 1", () => "store.count = 3", () => "clearStore()", () => "store.log.push({ by: 1 })",
    () => "libBump()", () => "touchItem(items[0])", () => "shared.hits += 5", () => "items.forEach(touchItem)",
    () => "counter.inc()", () => "tools.add()", () => "step()", () => "later()", () => "failing()", () => "rename()", () => "aliasing()", () => "building()",
    () => "looping()", () => "picked = items[items.length - 1]", () => "if picked { picked.n += 1 }", () => "held.add(a)", () => "held = new Set([b])", () => "held.delete(1)",
    () => "setTimeout(() => { a += 1 }, 0)", () => "setTimeout(() => { items.push({ id: uid(), n: 1, done: false, tags: [] }) }, 0)",
    () => "[1, 2].forEach((v) => { b += v })", () => "Promise.resolve(3).then((v) => { b = v })",
    () => (ctx.item ? `${ctx.item}.n += 1` : "a = 0"), () => (ctx.item ? `${ctx.item}.done = true` : "b = 1"), () => (ctx.item ? `picked = ${ctx.item}` : "picked = null"),
    () => (ctx.component ? "own += 1" : "a -= 1"), () => (ctx.component ? "value += 1" : "b -= 1"), () => (ctx.component ? "onPing(own)" : "ping(2)"), () => (ctx.component ? "grow()" : "ping(1)"),
    () => (ctx.local ? `${ctx.local} += 1` : "a = 1"),
    () => (depth ? "a += 1" : `${action(ctx, 1)}\n    ${action(ctx, 1)}`),
  ])();

  const nodes = (ctx, depth) => {
    const count = 1 + Math.floor(next() * 3);
    let out = "";
    for (let i = 0; i < count; i++) out += node(ctx, depth);
    return out;
  };
  const node = (ctx, depth) => {
    const leaf = () => pick([
      () => `Paragraph { ${text(ctx)} }\n`, () => `Span(title: ${text(ctx)}, class: { on: ${bool(ctx)}, big: ${num(ctx)} > 5 }) { ${text(ctx)} }\n`,
      () => `Div(width: ${num(ctx)}, hide: ${bool(ctx)}) { ${text(ctx)} }\n`, () => `Input(value: ${text(ctx)}, disabled: ${bool(ctx)})\n`,
    ])();
    const button = () => `Button(onClick: {\n    ${action(ctx)}\n  }) { "go" }\n`;
    if (depth > 2) return chance(0.5) ? leaf() : button();
    return pick([
      leaf, leaf, button, button,
      () => `if ${bool(ctx)}${chance(0.2) ? " persist" : ""} {\n${nodes(ctx, depth + 1)}}${chance(0.5) ? ` else if ${bool(ctx)} {\n${nodes(ctx, depth + 1)}}` : ""}${chance(0.4) ? ` else {\n${nodes(ctx, depth + 1)}}` : ""}\n`,
      () => {
        const id = ++ids;
        const inner = { ...ctx, item: `it${id}`, index: `ix${id}` };
        const list = pick(["items", "shown", "items.filter((x) => x.n < 20)", "visible()", "shown"]);
        return `for it${id}, ix${id} in ${list}${chance(0.6) ? ` key it${id}.id` : ""}${chance(0.2) ? ` if it${id}.n % 2 == 0 or flag` : ""} {\n${nodes(inner, depth + 1)}}${chance(0.3) ? ` else {\n${nodes(ctx, depth + 1)}}` : ""}\n`;
      },
      () => {
        if (ctx.component) return leaf();
        const row = ctx.item ?? "{ n: a, id: 1 }";
        return `Card${1 + Math.floor(next() * 2)}(title: ${text(ctx)}, row: ${row}, ${chance(0.5) ? "value: a" : chance(0.5) ? "value: o.x" : "value: 2"}, onPing: ${chance(0.5) ? "(n) => ping(n)" : "{ b += 1 }"}${chance(0.4) ? `, limit: ${num(ctx)}` : ""}) {\n${nodes(ctx, depth + 1)}}\n`;
      },
      () => {
        const id = ++ids;
        const inner = { ...ctx, local: `lo${id}` };
        return `Div {\nvar num lo${id} = ${num(ctx)}\n${nodes(inner, depth + 1)}}\n`;
      },
    ])();
  };

  const component = n => {
    const ctx = { component: true };
    return `component Card${n}(str title, obj row, bind num value = 5, onPing, num limit = 10) {
  var num own = 0
  computed num scaled = own * value + a
  function local() -> num { return own + scaled + row.n }
  function grow() {
    own += 2
    onPing(own)
  }
  ${chance(0.3) ? "watch value { own += 1 }" : ""}
  Section {
${nodes(ctx, 1)}    $slot
  }
}
`;
  };

  const source = `import { count, log, twice, bumpStore, clearStore, storeSum, describe, doubled, lastFirst } from "./store.sinth"
import * as store from "./store.sinth"
import { libBump, libTotal, libLater, touchItem, plus, shared } from "./library.js"

var num a = 1
var num b = 2
var bool flag = false
var str word = "w"
var num ids = 10
var obj[] items = [{ id: 1, n: 3, done: false, tags: [] }, { id: 2, n: 8, done: true, tags: [1] }]
var obj o = { x: 1, deep: { y: 2 } }
var any picked = null
var held = new Set([1])
computed obj[] shown = items.filter((x) => x.n >= a or x.done)
computed num chained = shown.length + twice + b
const counter = makeCounter()
var tools = { sum: () => a + b, ${lookalike ? "map" : "count"}: () => count + b, add: () => { b += 2 } }
const ticker = () => a * 100 + items.length

function uid() -> num {
  ids += 1
  return ids
}
function makeCounter() {
  var n = 0
  return { get: () => n, inc: () => { n += 1 } }
}
function total() -> num {
  var t = 0
  for x in items { t += x.n }
  return t + helper()
}
function helper() -> num { return b + count }
function score(obj x) -> num { return x.n * a + (picked == x ? 1000 : 0) }
function label(num n) -> str { return word + n + (flag ? "!" : "") }
function mixed(num n) -> num {
  var list = []
  items.forEach((x) => { list.push(x.n + n) })
  return list.length ? Math.max(...list) : 0
}
function visible() -> obj[] { return flag ? shown : items }
function copyAndSort() -> obj[] {
  var list = shown
  return list.sort((x, y) => y.n - x.n)
}
function newest(obj[] list) { return list.sort((x, y) => y.id - x.id)[0] }
function current() { return flag ? o : { x: b } }
function step() {
  a += 1
  if a > 5 { rename() }
}
function rename() { word = word == "abc" ? "xyz" : "abc" }
function aliasing() {
  var first = items[0]
  if first { first.n = first.n + 2 }
  const same = items
  same.push({ id: uid(), n: 4, done: true, tags: [] })
}
function building() {
  var list = []
  for i in range(0, 2) { list.push({ id: uid(), n: i, done: false, tags: [] }) }
  items = list
  list.push({ id: uid(), n: 9, done: false, tags: [] })
}
function looping() {
  for x in items { x.n += 1 }
}
async function later() {
  a += 1
  await null
  b += 1
  await libLater()
}
async function failing() {
  try {
    await libLater()
    throw new Error("expected")
  } catch (e) {
    word = "caught"
  } finally {
    flag = not flag
  }
}
function ping(num n) { b += n }
${chance(0.3) ? "watch a { b += 1 }\n" : ""}${chance(0.3) ? "watch items { word = f\"{items.length}\" }\n" : ""}
${component(1)}${component(2)}
Main {
Button(onClick: items = items.map((x) => ({ ...x, n: x.n + 1 }))) { "raise" }
Button(onClick: items = items.toReversed()) { "reverse" }
Button(onClick: a += 1) { "a" }
Ul { for row, place in items key row.id { Li { row.n } Li { place } } }
${nodes({}, 0)}${nodes({}, 0)}  for x in items key x.id { Card1(title: word, row: x, value: x.n, onPing: (n) => ping(n)) { "s" } }
}
`;
  return { "pages/index.sinth": source, "pages/store.sinth": STORE, "pages/library.js": LIBRARY };
}

module.exports = { generate, random };
