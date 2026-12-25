import { Expr, FunctionDecl, Param, Stmt } from "./ast";
import { JS_GLOBALS } from "./globals";

const words = (text: string): ReadonlySet<string> => new Set(text.split(/\s+/).filter(Boolean));

export const MUTATING_METHODS = words("push pop shift unshift splice sort reverse fill copyWithin set delete add clear");
const RETURNS_RECEIVER = words("sort reverse fill copyWithin add set");

export const PURE_METHODS = words(`
  charAt charCodeAt codePointAt concat endsWith includes indexOf lastIndexOf localeCompare match matchAll normalize padEnd padStart
  repeat replace replaceAll slice split startsWith substring substr toLowerCase toUpperCase toLocaleLowerCase toLocaleUpperCase
  trim trimEnd trimStart toFixed toPrecision toExponential toString toLocaleString valueOf filter map forEach some every find
  findIndex findLast findLastIndex flat flatMap join reduce reduceRight toSorted toReversed toSpliced test
  getTime getFullYear getMonth getDate getDay getHours getMinutes getSeconds getMilliseconds getTimezoneOffset getUTCFullYear
  getUTCMonth getUTCDate getUTCDay getUTCHours getUTCMinutes getUTCSeconds toISOString toDateString toTimeString
  toLocaleDateString toLocaleTimeString`);

const CALLBACK_METHODS = words(`
  filter map forEach some every find findIndex findLast findLastIndex flatMap reduce reduceRight sort toSorted replace replaceAll`);

const STATIC_CALLBACKS = words("Array.from JSON.parse JSON.stringify Object.groupBy Map.groupBy");

export const INERT_METHODS = words(`
  preventDefault stopPropagation stopImmediatePropagation focus blur scrollIntoView getBoundingClientRect getAttribute setAttribute
  removeAttribute addEventListener removeEventListener querySelector querySelectorAll closest then catch finally json text
  arrayBuffer blob formData showModal`);

const FRESH_METHODS = words("filter map slice concat flat flatMap toSorted toReversed toSpliced split");

const STEADY_GLOBALS = words(`
  Math JSON Number String Boolean BigInt Symbol Array Object RegExp Error TypeError RangeError SyntaxError Intl parseInt parseFloat
  isNaN isFinite encodeURIComponent decodeURIComponent encodeURI decodeURI escape unescape atob btoa structuredClone Infinity NaN
  undefined URL URLSearchParams Map Set WeakMap WeakSet CSS console TextEncoder TextDecoder ArrayBuffer DataView Uint8Array Int8Array
  Uint16Array Int16Array Uint32Array Int32Array Float32Array Float64Array Uint8ClampedArray`);

const FRESH_CONSTRUCTORS = words("Array Map Set Date");
const WRITING_STATICS = words("assign defineProperty defineProperties setPrototypeOf set deleteProperty getRandomValues");

export function isSteadyGlobal(name: string): boolean {
  return STEADY_GLOBALS.has(name);
}

export function isSteadyMember(object: string, prop: string): boolean {
  if (object === "Date") return prop === "UTC" || prop === "parse";
  return STEADY_GLOBALS.has(object) && !(object === "Math" && prop === "random") && !(object === "Object" && WRITING_STATICS.has(prop));
}

export function writesArgument(object: string, prop: string, first: Expr | undefined): boolean {
  if (object !== "Object" && object !== "Reflect" && object !== "crypto") return false;
  return WRITING_STATICS.has(prop) && first?.k !== "object" && first?.k !== "array";
}

export function callbackOf(e: Extract<Expr, { k: "call" }>): Expr | undefined {
  if (e.callee.k !== "member") return undefined;
  const { object, prop } = e.callee;
  if (object.k === "id" && STATIC_CALLBACKS.has(`${object.name}.${prop}`)) return e.args[1]?.value;
  return CALLBACK_METHODS.has(prop) ? e.args[prop === "replace" || prop === "replaceAll" ? 1 : 0]?.value : undefined;
}

export function isInlineCallback(callback: Expr | undefined): boolean {
  return !callback || callback.k === "arrow" || callback.k === "lit" || callback.k === "tpl";
}

export function isFresh(e: Expr): boolean {
  switch (e.k) {
    case "array":
    case "object":
    case "range":
      return true;
    case "new":
      return e.callee.k === "id" && FRESH_CONSTRUCTORS.has(e.callee.name);
    case "cond":
      return isFresh(e.then) && isFresh(e.else);
    case "call": {
      if (e.callee.k === "id") return e.callee.name === "structuredClone" || e.callee.name === "range";
      if (e.callee.k !== "member") return false;
      const { object, prop } = e.callee;
      if (object.k === "id" && object.name === "Object") return ["keys", "values", "entries", "fromEntries"].includes(prop) || (prop === "assign" && e.args[0]?.value.k === "object");
      if (object.k === "id" && object.name === "Array") return prop === "from" || prop === "of";
      if (object.k === "id" && object.name === "JSON") return prop === "parse";
      return FRESH_METHODS.has(prop) || (RETURNS_RECEIVER.has(prop) && isFresh(object));
    }
    default:
      return false;
  }
}

export function isCollection(e: Expr | undefined): boolean {
  return e?.k === "new" && e.callee.k === "id" && ["Map", "Set", "URLSearchParams", "Headers", "FormData"].includes(e.callee.name);
}

export function readsCollection(method: string): boolean {
  return method === "has" || method === "get";
}

export function runsLater(e: Extract<Expr, { k: "arrow" }>): boolean {
  return e.async || !eachExpr(e.body, x => !(x.k === "unary" && x.op === "await"));
}

export interface LocalFacts {
  owned: ReadonlySet<string>;
  captured: ReadonlySet<string>;
  mutated: ReadonlySet<string>;
}

type Position = "value" | "safe" | "return";

interface Local {
  declared: number;
  fresh: boolean;
  loops: string;
  lastWrite: number;
  firstEscape: number;
  escapesInLoop: boolean;
}

function rootName(e: Expr): string | undefined {
  let at = e;
  while (at.k === "member" || at.k === "index") at = at.object;
  return at.k === "id" ? at.name : undefined;
}

class LocalAnalysis {
  readonly locals = new Map<string, Local>();
  readonly captured = new Set<string>();
  readonly mutated = new Set<string>();
  private at = 0;
  private loopId = 0;
  private loops: number[] = [];
  private closures = 0;

  local(name: string): Local {
    let l = this.locals.get(name);
    if (!l) {
      l = { declared: 0, fresh: true, loops: "", lastWrite: -1, firstEscape: Infinity, escapesInLoop: false };
      this.locals.set(name, l);
    }
    return l;
  }

  declare(name: string, init: Expr | undefined): void {
    const l = this.local(name);
    l.declared++;
    l.loops = this.loops.join();
    if (!init || !isFresh(init)) l.fresh = false;
  }

  private touch(name: string): Local {
    if (this.closures) this.captured.add(name);
    return this.local(name);
  }

  private escape(name: string): void {
    const l = this.touch(name);
    l.firstEscape = Math.min(l.firstEscape, ++this.at);
    if (this.loops.join() !== l.loops) l.escapesInLoop = true;
  }

  private write(object: Expr): void {
    const root = rootName(object);
    if (root) this.mutated.add(root);
    if (object.k === "id") this.touch(object.name).lastWrite = ++this.at;
    else this.expr(object, "safe");
  }

  private loop(body: () => void): void {
    this.loops.push(++this.loopId);
    body();
    this.loops.pop();
  }

  private params(params: Param[]): void {
    for (const p of params) {
      this.declare(p.name, undefined);
      if (p.defaultValue) this.expr(p.defaultValue, "value");
    }
  }

  private arrow(e: Extract<Expr, { k: "arrow" }>, inline: boolean): void {
    const body = (): void => {
      this.params(e.params);
      if (Array.isArray(e.body)) this.stmts(e.body);
      else this.expr(e.body, "value");
    };
    if (inline) this.loop(body);
    else {
      this.closures++;
      this.loop(body);
      this.closures--;
    }
  }

  expr(e: Expr, position: Position): void {
    switch (e.k) {
      case "lit":
      case "regex":
        return;
      case "id":
        if (position === "value") this.escape(e.name);
        else this.touch(e.name);
        return;
      case "tpl":
        for (const p of e.parts) if (typeof p !== "string") this.expr(p, "safe");
        return;
      case "member":
        this.expr(e.object, "safe");
        return;
      case "index":
        this.expr(e.object, "safe");
        this.expr(e.index, "safe");
        return;
      case "call": {
        const callback = callbackOf(e);
        const mutates = e.callee.k === "member" && MUTATING_METHODS.has(e.callee.prop);
        if (!mutates) this.expr(e.callee, "safe");
        for (const a of e.args) {
          if (a.value === callback && a.value.k === "arrow" && !runsLater(a.value)) this.arrow(a.value, true);
          else this.expr(a.value, a.spread ? "safe" : "value");
        }
        if (mutates && e.callee.k === "member") {
          this.write(e.callee.object);
          if (position === "value" && RETURNS_RECEIVER.has(e.callee.prop)) this.expr(e.callee.object, "value");
        }
        return;
      }
      case "new":
        this.expr(e.callee, "safe");
        for (const a of e.args) this.expr(a.value, "value");
        return;
      case "unary":
        if (e.op === "delete" && (e.arg.k === "member" || e.arg.k === "index")) this.write(e.arg.object);
        this.expr(e.arg, e.op === "await" ? position : "safe");
        return;
      case "binary": {
        const passes = e.op === "&&" || e.op === "||" || e.op === "??";
        this.expr(e.left, passes ? position : "safe");
        this.expr(e.right, passes ? position : "safe");
        return;
      }
      case "cond":
        this.expr(e.test, "safe");
        this.expr(e.then, position);
        this.expr(e.else, position);
        return;
      case "assign":
        this.expr(e.value, "value");
        if (e.target.k === "id") {
          const l = this.touch(e.target.name);
          if (!isFresh(e.value)) l.fresh = false;
          if (position === "value") this.escape(e.target.name);
        } else if (e.target.k === "member" || e.target.k === "index") {
          if (e.target.k === "index") this.expr(e.target.index, "safe");
          this.write(e.target.object);
        }
        return;
      case "update":
        if (e.target.k === "id") this.touch(e.target.name).fresh = false;
        else if (e.target.k === "member" || e.target.k === "index") this.write(e.target.object);
        return;
      case "array":
        for (const i of e.items) this.expr(i.value, i.spread ? "safe" : "value");
        return;
      case "object":
        for (const p of e.props) {
          if (p.computedKey) this.expr(p.computedKey, "safe");
          this.expr(p.value, p.spread ? "safe" : "value");
        }
        return;
      case "arrow":
        this.arrow(e, false);
        return;
      case "range":
        for (const a of e.args) this.expr(a, "safe");
        return;
    }
  }

  stmts(stmts: Stmt[]): void {
    for (const s of stmts) this.stmt(s);
  }

  private stmt(s: Stmt): void {
    switch (s.k) {
      case "expr":
        this.expr(s.expr, "safe");
        return;
      case "var":
        if (s.decl.kind === "computed") {
          this.closures++;
          if (s.decl.init) this.expr(s.decl.init, "value");
          this.closures--;
          this.declare(s.decl.name, undefined);
          return;
        }
        if (s.decl.init) this.expr(s.decl.init, "value");
        this.declare(s.decl.name, s.decl.init ?? (s.decl.type?.array ? { k: "array", items: [], loc: s.loc } : undefined));
        return;
      case "if":
        this.expr(s.test, "safe");
        this.stmts(s.then);
        if (s.else) this.stmts(s.else);
        return;
      case "for":
        this.expr(s.iter, "safe");
        this.loop(() => {
          for (const n of s.names) this.declare(n, undefined);
          if (s.filter) this.expr(s.filter, "safe");
          this.stmts(s.body);
        });
        return;
      case "while":
        this.loop(() => {
          this.expr(s.test, "safe");
          this.stmts(s.body);
        });
        return;
      case "try":
        this.stmts(s.body);
        if (s.param) this.declare(s.param, undefined);
        if (s.handler) this.stmts(s.handler);
        if (s.finalizer) this.stmts(s.finalizer);
        return;
      case "throw":
        this.expr(s.value, "value");
        return;
      case "return":
        if (s.value) this.expr(s.value, "return");
        return;
      case "break":
      case "continue":
        return;
    }
  }

  facts(params: Param[], body: Stmt[] | Expr): LocalFacts {
    this.params(params);
    if (Array.isArray(body)) this.stmts(body);
    else this.expr(body, "return");
    const owned = new Set<string>();
    for (const [name, l] of this.locals) {
      if (l.declared === 1 && l.fresh && !l.escapesInLoop && l.lastWrite < l.firstEscape && !this.captured.has(name)) owned.add(name);
    }
    return { owned, captured: this.captured, mutated: this.mutated };
  }
}

export function localFacts(params: Param[], body: Stmt[] | Expr): LocalFacts {
  return new LocalAnalysis().facts(params, body);
}

function eachExpr(value: unknown, visit: (e: Expr) => boolean): boolean {
  if (Array.isArray(value)) return value.every(item => eachExpr(item, visit));
  if (!value || typeof value !== "object") return true;
  const node = value as Record<string, unknown>;
  if (typeof node.k === "string" && !visit(node as unknown as Expr)) return false;
  return Object.entries(node).every(([key, item]) => key === "loc" || eachExpr(item, visit));
}

export function mentions(e: Expr, kind: Expr["k"]): boolean {
  return !eachExpr(e, x => x.k !== kind);
}

/** The names an expression takes from outside, without the parameters of its own functions. */
export function freeNames(value: unknown): string[] {
  const bound = new Set<string>();
  const names = new Set<string>();
  eachExpr(value, e => {
    if (e.k === "id") names.add(e.name);
    if (e.k === "arrow") for (const p of e.params) bound.add(p.name);
    if ((e as unknown as Stmt).k === "var") bound.add((e as unknown as Extract<Stmt, { k: "var" }>).decl.name);
    return true;
  });
  return [...names].filter(name => !bound.has(name));
}

/** Whether running `value` reads `name` at once, not later in a function it creates. */
export function readsNow(value: unknown, name: string): boolean {
  if (Array.isArray(value)) return value.some(item => readsNow(item, name));
  if (!value || typeof value !== "object") return false;
  const node = value as Expr;
  if (node.k === "id") return node.name === name;
  if (node.k === "arrow") return false;
  if (node.k === "call") {
    const callback = callbackOf(node);
    if (callback?.k === "arrow" && !runsLater(callback) && !callback.params.some(p => p.name === name) && readsNow(callback.body, name)) return true;
  }
  return Object.entries(node).some(([key, item]) => key !== "loc" && readsNow(item, name));
}

export function keepsArguments(f: FunctionDecl): boolean {
  const { owned } = localFacts(f.params, f.body);
  const isOwned = (e: Expr): boolean => (e.k === "id" && owned.has(e.name)) || isFresh(e);
  return eachExpr(f.body, e => {
    if (e.k === "assign" || e.k === "update") return (e.target.k !== "member" && e.target.k !== "index") || isOwned(e.target.object);
    if (e.k === "unary" && e.op === "delete") return false;
    if (e.k !== "call") return true;
    if (e.callee.k === "id") return JS_GLOBALS.has(e.callee.name) || e.callee.name === "range";
    if (e.callee.k !== "member") return false;
    if (MUTATING_METHODS.has(e.callee.prop)) return isOwned(e.callee.object);
    const callback = callbackOf(e);
    if (!isInlineCallback(callback) && !(callback?.k === "id" && isSteadyGlobal(callback.name))) return false;
    if (PURE_METHODS.has(e.callee.prop)) return true;
    return e.callee.object.k === "id" && isSteadyMember(e.callee.object.name, e.callee.prop);
  });
}
