import * as assert from "node:assert/strict";
import { inspect } from "node:util";
import * as runtime from "sinth-runtime";

const suite = (globalThis.__sinth_tests__ ??= { tests: [], path: [], before: [], after: [], cleanup: [] });
const show = value => inspect(value, { depth: 6, breakLength: 100 });

export function test(name, body) {
  if (suite.running) throw new Error(`test("${name}") is inside another test. Use group(...) to put tests together`);
  suite.tests.push({ name: [...suite.path, name].join(" > "), body, before: [...suite.before], after: [...suite.after] });
}

export function skip(name) {
  suite.tests.push({ name: [...suite.path, name].join(" > "), skipped: true });
}

export function group(name, body) {
  const { before, after } = suite;
  suite.path.push(name);
  suite.before = [...before];
  suite.after = [...after];
  try {
    if (typeof body()?.then === "function") throw new Error(`group("${name}") cannot be async. Put the waiting into a test or beforeEach`);
  } finally {
    suite.path.pop();
    suite.before = before;
    suite.after = after;
  }
}

export const beforeEach = body => { suite.before.push(body); };
export const afterEach = body => { suite.after.push(body); };

class ExpectationError extends Error {
  constructor(message, expected, actual) {
    super(message);
    this.name = "ExpectationError";
    this.expected = expected;
    this.actual = actual;
  }
}

function equal(a, b) {
  try {
    assert.deepEqual(a, b);
    return true;
  } catch {
    return false;
  }
}

function contains(value, item) {
  if (typeof value === "string") return value.includes(item);
  if (value instanceof Set || value instanceof Map) return value.has(item);
  return Array.isArray(value) && value.some(v => equal(v, item));
}

const matchers = {
  toBe: (value, wanted) => [Object.is(value, wanted), "to be", wanted],
  toEqual: (value, wanted) => [equal(value, wanted), "to equal", wanted],
  toContain: (value, item) => [contains(value, item), "to contain", item],
  toMatch: (value, pattern) => [typeof value === "string" && (typeof pattern === "string" ? value.includes(pattern) : new RegExp(pattern.source, pattern.flags.replace(/[gy]/g, "")).test(value)), "to match", pattern],
  toHaveLength: (value, length) => [value?.length === length, "to have the length", length],
  toBeTrue: value => [value === true, "to be", true],
  toBeFalse: value => [value === false, "to be", false],
  toBeNull: value => [value === null || value === undefined, "to be", null],
  toBeAbove: (value, limit) => [value > limit, "to be above", limit],
  toBeBelow: (value, limit) => [value < limit, "to be below", limit],
  toBeCloseTo: (value, wanted, digits = 2) => [Math.abs(value - wanted) < 10 ** -digits / 2, "to be close to", wanted],
};

function failure(thrown, wanted) {
  if (!thrown) return false;
  const message = String(thrown.error?.message ?? thrown.error);
  return wanted === undefined || (typeof wanted === "string" ? message.includes(wanted) : new RegExp(wanted.source, wanted.flags.replace(/[gy]/g, "")).test(message));
}

export function expect(value) {
  const build = negated => {
    const settle = (passed, words, wanted) => {
      if (passed === negated) throw new ExpectationError(`Expected ${show(value)} ${negated ? "not " : ""}${words}${wanted === undefined ? "" : ` ${show(wanted)}`}`, wanted, value);
    };
    const out = Object.fromEntries(Object.entries(matchers).map(([name, matcher]) => [name, (...args) => settle(...matcher(value, ...args))]));
    out.toThrow = wanted => {
      if (typeof value !== "function") throw new Error("expect(...).toThrow() needs a function: expect(() => parse(text)).toThrow()");
      const check = thrown => settle(failure(thrown, wanted), wanted === undefined ? "to throw" : "to throw an error with", wanted);
      let result;
      try {
        result = value();
      } catch (error) {
        return check({ error });
      }
      return typeof result?.then === "function" ? result.then(() => check(), error => check({ error })) : check();
    };
    return out;
  };
  return Object.assign(build(false), { not: build(true) });
}

export function spy(body) {
  const calls = [];
  return Object.assign((...args) => {
    calls.push(args);
    return body?.(...args);
  }, { calls });
}

export function render(component, props) {
  if (!globalThis.__sinth_dom__) throw new Error("render(...) needs jsdom. Install it once: npm install -D jsdom");
  if (typeof component !== "function") throw new Error("render(...) takes a component: render(Counter, { start: 2 })");
  const root = document.createElement("div");
  document.body.append(root);
  const { children, ...rest } = props;
  const slots = children === undefined ? {} : { default: parent => parent.append(String(children)) };
  const app = runtime.mount(root, parent => { runtime.component(parent, component, rest, slots); });
  const remove = () => {
    app.dispose();
    root.remove();
  };
  suite.cleanup.push(remove);
  const find = target => {
    const node = typeof target === "string" ? root.querySelector(target) : target;
    if (!node) throw new Error(`Nothing matches '${target}' in:\n${root.innerHTML}`);
    return node;
  };
  const settled = () => new Promise(resolve => setTimeout(resolve, 0));
  const fire = (target, name, options = {}) => {
    const node = find(target);
    node.dispatchEvent(new (options.key ? KeyboardEvent : Event)(name, { bubbles: true, cancelable: true, ...options }));
    return settled();
  };
  return {
    root, find, remove, fire, settled,
    all: selector => [...root.querySelectorAll(selector)],
    has: selector => root.querySelector(selector) !== null,
    text: selector => (selector ? find(selector) : root).textContent,
    html: () => root.innerHTML,
    click(target) {
      find(target).click();
      return settled();
    },
    type(target, value) {
      const node = find(target);
      node.value = value;
      return fire(node, "input").then(() => fire(node, "change"));
    },
    update(next) {
      Object.assign(rest, next);
      runtime.update();
      return settled();
    },
  };
}
