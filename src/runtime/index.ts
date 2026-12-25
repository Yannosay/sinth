type Getter<T = unknown> = () => T;
type Cleanup = () => void;
type Render = (parent: ParentNode) => void;

export interface Source {
  v: number;
  subs?: Set<Effect>;
}

export type Deps = Source | 0 | 1 | readonly Deps[] | DepsThunk;

interface DepsThunk {
  (): Deps;
  all?: ReadonlySet<Source> | 0;
}

interface Effect {
  id: number;
  owner: Owner;
  fn: () => void;
  sources: readonly Source[] | null;
}

interface Owner {
  parent: Owner | null;
  effects: Effect[];
  children?: Set<Owner>;
  cleanups: Cleanup[];
  disposed: boolean;
  paused: boolean;
  caught?: (err: unknown) => void;
  provided?: Map<string, Provided>;
}

interface Provided {
  get: Getter;
  deps: Deps;
}

export interface LoopContext extends Source {
  item: unknown;
  index: number;
  key: unknown;
  place?: Source;
}

export interface Props {
  [name: string]: unknown;
}

export type Slots = Record<string, ((parent: ParentNode, values?: Props) => void) | undefined>;
export type Component = (parent: ParentNode, props: Props, slots: Slots, fallthrough?: (el: Element) => void) => void;

const SVG_NS = "http://www.w3.org/2000/svg";
// Browsers ignore control characters and whitespace inside a URL scheme ("java\tscript:"), so they are
// removed before the check. Keep in sync with isUnsafeUrl() in compiler/html.ts.
const BLOCKED_URL = /^(javascript:|vbscript:|data:(?!image\/(png|gif|jpe?g|webp|avif|svg\+xml)[;,]|video\/|audio\/))/i;
// eslint-disable-next-line no-control-regex
const URL_NOISE = /[\u0000- \u007f]/g;

const MAX_PASSES = 50;
const MAX_LAZY_ROUNDS = 10;
let rootOwner: Owner = createOwner(null);
const moduleOwner: Owner = createOwner(null);
let current: Owner = rootOwner;
let nextId = 0;
let devMode = false;
let handling = 0;
let scheduled = false;
let updating = false;
let uncached = false;
let evaluating = false;
let walking = false;
let everything = false;
let again = false;
let tail = false;
let epoch = 0;
let pausedOwners = 0;
let shadowed = false;
const queue = new Set<Effect>();
const always = new Set<Effect>();

function createOwner(parent: Owner | null): Owner {
  const owner: Owner = { parent, effects: [], children: undefined, cleanups: [], disposed: false, paused: false };
  if (parent) (parent.children ??= new Set()).add(owner);
  return owner;
}

function disposeOwner(owner: Owner): void {
  if (owner.disposed) return;
  setPaused(owner, false);
  owner.disposed = true;
  if (owner.children) for (const child of owner.children) disposeOwner(child);
  for (const fn of owner.cleanups) {
    try {
      fn();
    } catch (err) {
      reportError(err);
    }
  }
  for (const e of owner.effects) {
    if (e.sources) for (const s of e.sources) s.subs?.delete(e);
    else always.delete(e);
  }
  owner.children = undefined;
  owner.effects.length = 0;
  owner.cleanups.length = 0;
  owner.parent?.children?.delete(owner);
}

function setPaused(owner: Owner, paused: boolean): void {
  if (owner.paused === paused) return;
  owner.paused = paused;
  pausedOwners += paused ? 1 : -1;
}

function isPaused(owner: Owner | null): boolean {
  if (!pausedOwners) return false;
  for (let o = owner; o; o = o.parent) if (o.paused) return true;
  return false;
}

function withOwner<T>(owner: Owner, fn: () => T): T {
  const prev = current;
  current = owner;
  try {
    return fn();
  } finally {
    current = prev;
  }
}

function reportError(err: unknown): void {
  console.error("[sinth]", err);
  const hook = (globalThis as { __sinth_error__?: (e: unknown) => void }).__sinth_error__;
  if (hook) hook(err);
}

function fail(err: unknown, owner: Owner | null): void {
  for (let o = owner; o; o = o.parent) {
    if (!o.caught) continue;
    o.caught(err);
    return;
  }
  reportError(err);
}

function collect(deps: Deps, out: Set<Source>, seen: Set<DepsThunk>): boolean {
  if (deps === 0) return false;
  if (deps === 1) return true;
  if (typeof deps === "function") {
    if (deps.all === undefined) {
      if (seen.has(deps)) return true;
      if (seen.size) {
        seen.add(deps);
        return collect(deps(), out, seen);
      }
      const all = new Set<Source>();
      deps.all = collect(deps(), all, new Set([deps])) ? all : 0;
    }
    if (deps.all === 0) return false;
    for (const s of deps.all) out.add(s);
    return true;
  }
  if (Array.isArray(deps)) return (deps as readonly Deps[]).every(d => collect(d, out, seen));
  out.add(deps as Source);
  return true;
}

function sourcesOf(deps: Deps): readonly Source[] | null {
  if (deps === 0) return null;
  if (typeof deps === "object" && !Array.isArray(deps)) return [deps as Source];
  const out = new Set<Source>();
  return collect(deps, out, new Set()) ? [...out] : null;
}

function run(e: Effect): void {
  const outer = evaluating;
  evaluating = true;
  try {
    e.fn();
  } catch (err) {
    fail(err, e.owner);
  } finally {
    evaluating = outer;
  }
}

function effect(fn: () => void, deps: Deps = 0): void {
  const e: Effect = { id: ++nextId, owner: current, fn, sources: sourcesOf(deps) };
  if (e.sources) for (const s of e.sources) (s.subs ??= new Set()).add(e);
  else always.add(e);
  current.effects.push(e);
  run(e);
}

function runOwner(owner: Owner): void {
  if (owner.disposed || owner.paused) return;
  for (const e of owner.effects.slice()) {
    if (owner.disposed) return;
    run(e);
  }
  if (owner.children) for (const child of [...owner.children]) runOwner(child);
}

function pass(): void {
  again = false;
  if (everything) {
    everything = false;
    tail = false;
    queue.clear();
    epoch++;
    walking = true;
    try {
      runOwner(moduleOwner);
      runOwner(rootOwner);
    } finally {
      walking = false;
    }
    return;
  }
  const wave = [...queue, ...always].sort((a, b) => a.id - b.id);
  queue.clear();
  for (const e of wave) {
    queue.delete(e);
    if (!e.owner.disposed && !isPaused(e.owner)) run(e);
  }
}

function flush(): void {
  if (updating) {
    again = true;
    return;
  }
  updating = true;
  const outer = evaluating;
  evaluating = false;
  try {
    let passes = 0;
    do {
      pass();
      if (tail && !queue.size && !again) everything = true;
      if (++passes > MAX_PASSES) {
        console.warn(`[sinth] Updates keep changing state (possible infinite loop). Stopped after ${MAX_PASSES} passes.`);
        everything = tail = again = false;
        queue.clear();
      }
    } while (everything || again || queue.size);
  } finally {
    updating = false;
    evaluating = outer;
  }
}

export function update(): void {
  everything = true;
  flush();
}

function flushSoon(): void {
  if (scheduled) return;
  scheduled = true;
  queueMicrotask(() => {
    scheduled = false;
    flush();
  });
}

export function schedule(): void {
  everything = true;
  flushSoon();
}

function changing(all: boolean): void {
  if (evaluating && updating) {
    if (!walking) tail = true;
    return;
  }
  if (all || evaluating) everything = true;
  if (updating) again = true;
  else if (!handling || evaluating) flushSoon();
}

function mark(source: Source): void {
  source.v++;
  if (source.subs) for (const e of source.subs) queue.add(e);
}

function moved(source: Source): void {
  if (walking) source.v++;
  else mark(source);
}

export function src(): Source {
  return { v: 0 };
}

export function touch<T>(source: Source, value: T): T {
  if (evaluating) source.v++;
  else mark(source);
  changing(shadowed);
  return value;
}

export function changed<T>(value: T): T {
  epoch++;
  changing(true);
  return value;
}

export function o<T>(value: T): T {
  epoch++;
  if (!evaluating) changing(true);
  return value;
}

export function oc<T>(props: Props, name: string, value: T): T {
  return (props.$$d as Record<string, Deps> | undefined)?.[name] === 1 ? value : o(value);
}

export function own<T>(value: T): T {
  shadowed = true;
  return value;
}

export function fresh<T>(get: () => T): T {
  const outer = uncached;
  uncached = true;
  try {
    return get();
  } finally {
    uncached = outer;
  }
}

function detached<T>(get: () => T): T {
  const outer = evaluating;
  evaluating = false;
  try {
    return get();
  } finally {
    evaluating = outer;
  }
}

export function d(props: Props, name: string): Deps {
  const deps = props.$$d as Record<string, Deps> | undefined;
  return deps ? deps[name] ?? 1 : 0;
}

export function pset<T>(props: Props, name: string, value: T): T {
  const own = Object.getOwnPropertyDescriptor(props, name);
  if (own?.get && !own.set) {
    if (devMode) console.warn(`[sinth] '${name}' was passed a value that cannot be assigned. Pass a variable to bind it.`);
    return value;
  }
  props[name] = value;
  return own?.set ? value : changed(value);
}

export function computed<T>(get: () => T, deps: Deps): (direct?: 1) => T {
  let sources: readonly Source[] | null | undefined;
  let at = -1;
  let version = -1;
  let value: T;
  return direct => {
    if (direct || !evaluating || uncached) return get();
    if (sources === undefined) sources = sourcesOf(deps);
    if (!sources) return get();
    let v = 0;
    for (const s of sources) v += s.v;
    if (at !== epoch || version !== v) {
      value = get();
      at = epoch;
      version = v;
    }
    return value;
  };
}

function settle(result: unknown): void {
  if (result && typeof (result as Promise<unknown>).then === "function") {
    (result as Promise<unknown>).then(schedule, (err: unknown) => {
      reportError(err);
      schedule();
    });
  }
}

export function toText(value: unknown): string {
  if (value === null || value === undefined || value === false) return "";
  if (typeof value === "function" || typeof value === "symbol") return "";
  if (typeof value === "string") return value;
  if (typeof value === "number") return String(value);
  if (Array.isArray(value)) return value.map(toText).join(", ");
  if (value instanceof Date) return value.toLocaleString();
  if (typeof value === "object") {
    try {
      return JSON.stringify(value);
    } catch {
      return String(value);
    }
  }
  return String(value);
}

/** A heading level from a variable: a whole number from 1 to 6, 2 when it is not a number. */
export function headingLevel(value: unknown): number {
  const n = Math.round(Number(value));
  return Number.isFinite(n) ? Math.min(6, Math.max(1, n)) : 2;
}

export function el(tag: string): HTMLElement {
  return document.createElement(tag);
}

/**
 * Browsers only honor `autofocus` while the page loads. Elements that appear later (inside `if`
 * or `for`, or when a page hydrates) are focused once they are in the document.
 */
export function autofocus(node: HTMLElement): void {
  let tries = 0;
  const run = (): void => {
    if (!node.isConnected) {
      if (++tries < 3) requestAnimationFrame(run);
      return;
    }
    if (document.activeElement !== node) node.focus();
  };
  queueMicrotask(run);
}

export function svg(tag: string): Element {
  return document.createElementNS(SVG_NS, tag);
}

const templateCache = new Map<string, HTMLTemplateElement>();

export function tpl(html: string, svgContext = false): DocumentFragment {
  let t = templateCache.get(html);
  if (!t) {
    t = document.createElement("template");
    t.innerHTML = svgContext ? `<svg>${html}</svg>` : html;
    templateCache.set(html, t);
  }
  const clone = t.content.cloneNode(true) as DocumentFragment;
  if (svgContext) {
    const frag = document.createDocumentFragment();
    const wrapper = clone.firstChild as Element;
    while (wrapper.firstChild) frag.appendChild(wrapper.firstChild);
    return frag;
  }
  return clone;
}

export function text(parent: ParentNode, get: Getter, deps?: Deps): void {
  const node = document.createTextNode("");
  parent.appendChild(node);
  let last: string | undefined;
  effect(() => {
    const value = toText(get());
    if (value !== last) {
      last = value;
      node.data = value;
    }
  }, deps);
}

export function sanitizeUrl(value: string): string {
  if (BLOCKED_URL.test(value.replace(URL_NOISE, ""))) {
    if (devMode) console.warn(`[sinth] Blocked unsafe URL: ${value.slice(0, 64)}`);
    return "about:blank#blocked";
  }
  return value;
}

const URL_ATTRS = new Set(["href", "src", "action", "formaction", "poster", "cite", "background", "xlink:href", "data"]);
const ENUMERATED_ATTR = /^(aria-.+|draggable|spellcheck|contenteditable)$/;

function setAttr(node: Element, name: string, value: unknown): void {
  if (typeof value === "boolean" && ENUMERATED_ATTR.test(name)) value = String(value);
  if (value === null || value === undefined || value === false) {
    node.removeAttribute(name);
    return;
  }
  if (value === true) {
    node.setAttribute(name, "");
    return;
  }
  const str = typeof value === "object" ? JSON.stringify(value) : String(value);
  node.setAttribute(name, URL_ATTRS.has(name) ? sanitizeUrl(str) : str);
}

export function attr(node: Element, name: string, get: Getter, deps?: Deps): void {
  if (/^on/i.test(name)) throw new Error(`[sinth] Refusing to bind event attribute '${name}' as a string`);
  let last: unknown = {};
  effect(() => {
    const value = get();
    if (value !== last) {
      last = value;
      setAttr(node, name, value);
    }
  }, deps);
}

export function prop(node: Element, name: string, get: Getter, deps?: Deps): void {
  const target = node as unknown as Record<string, unknown>;
  effect(() => {
    const value = get();
    if (target[name] !== value) target[name] = value;
  }, deps);
}

export function classValue(value: unknown): string {
  if (!value) return "";
  if (typeof value === "string") return value;
  if (Array.isArray(value)) return value.map(classValue).filter(Boolean).join(" ");
  if (typeof value === "object") {
    return Object.entries(value as Record<string, unknown>).filter(([, on]) => !!on).map(([k]) => k).join(" ");
  }
  return String(value);
}

export function cls(node: Element, get: Getter, deps?: Deps): void {
  let applied: string[] = [];
  effect(() => {
    const next = classValue(get()).split(/\s+/).filter(Boolean);
    for (const c of applied) if (!next.includes(c)) node.classList.remove(c);
    for (const c of next) if (!applied.includes(c)) node.classList.add(c);
    applied = next;
  }, deps);
}

function kebab(name: string): string {
  if (name.startsWith("--")) return name;
  return name.replace(/^(Webkit|Moz|Ms)/, m => "-" + m.toLowerCase()).replace(/[A-Z]/g, m => "-" + m.toLowerCase());
}

function styleText(value: unknown): string {
  if (value === null || value === undefined || value === false) return "";
  if (typeof value === "number") return String(value);
  return String(value);
}

export function style(node: HTMLElement | SVGElement, get: Getter, deps?: Deps): void {
  let applied = new Set<string>();
  effect(() => {
    const value = get();
    if (typeof value === "string" || value === null || value === undefined) {
      const css = value ?? "";
      if (node.style.cssText !== css) node.style.cssText = css;
      applied = new Set();
      return;
    }
    const next = new Set<string>();
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      const name = kebab(k);
      next.add(name);
      const str = styleText(v);
      if (node.style.getPropertyValue(name) !== str) node.style.setProperty(name, str);
    }
    for (const name of applied) if (!next.has(name)) node.style.removeProperty(name);
    applied = next;
  }, deps);
}

export function styleProp(node: HTMLElement | SVGElement, name: string, get: Getter, deps?: Deps): void {
  const prop = kebab(name);
  effect(() => {
    const str = styleText(get());
    if (node.style.getPropertyValue(prop) !== str) {
      if (str) node.style.setProperty(prop, str);
      else node.style.removeProperty(prop);
    }
  }, deps);
}

export function cssVars(nodes: (Element | null)[], vars: Record<string, Getter>, deps?: Deps): void {
  for (const node of nodes) {
    if (!node || !("style" in node)) continue;
    for (const [name, get] of Object.entries(vars)) styleProp(node as HTMLElement, name, get, deps);
  }
}

export function show(node: HTMLElement | SVGElement, get: Getter, deps?: Deps): void {
  let initial: string | null = null;
  effect(() => {
    const visible = !!get();
    if (initial === null) initial = node.style.display === "none" ? "" : node.style.display;
    const next = visible ? initial : "none";
    if (node.style.display !== next) node.style.display = next;
  }, deps);
}

const KEY_ALIASES: Record<string, string[]> = {
  enter: ["Enter"], esc: ["Escape"], escape: ["Escape"], space: [" ", "Spacebar"], tab: ["Tab"],
  up: ["ArrowUp"], down: ["ArrowDown"], left: ["ArrowLeft"], right: ["ArrowRight"], delete: ["Delete", "Backspace"],
  backspace: ["Backspace"],
};

const LISTENER_OPTIONS = new Set(["capture", "passive", "once"]);

interface Guard {
  options: AddEventListenerOptions;
  accepts(e: Event): boolean;
}

export function only(modifiers: string[]): Guard {
  const keys = modifiers.filter(m => KEY_ALIASES[m] || /^key[A-Z0-9]/.test(m));
  const systemKeys = modifiers.filter(m => m === "ctrl" || m === "shift" || m === "alt" || m === "meta");
  const options: AddEventListenerOptions = {};
  for (const m of modifiers) if (LISTENER_OPTIONS.has(m)) options[m as "capture"] = true;
  return {
    options,
    accepts(e) {
      if (modifiers.includes("self") && e.target !== e.currentTarget) return false;
      if (keys.length) {
        const key = (e as KeyboardEvent).key;
        const ok = keys.some(k => (KEY_ALIASES[k] ? KEY_ALIASES[k].includes(key) : key.toLowerCase() === k.slice(3).toLowerCase()));
        if (!ok) return false;
      }
      for (const sk of systemKeys) if (!(e as KeyboardEvent)[`${sk}Key` as "ctrlKey"]) return false;
      if (modifiers.includes("prevent")) e.preventDefault();
      if (modifiers.includes("stop")) e.stopPropagation();
      return true;
    },
  };
}

export function on(node: EventTarget, event: string, handler: (e: Event) => unknown, guard?: Guard): void {
  const listener = (e: Event): void => {
    if (guard && !guard.accepts(e)) return;
    let result: unknown;
    const outer = evaluating;
    evaluating = false;
    handling++;
    try {
      result = handler(e);
    } catch (err) {
      reportError(err);
    } finally {
      handling--;
      evaluating = outer;
    }
    flush();
    settle(result);
  };
  node.addEventListener(event, listener, guard?.options);
  if (node === window || node === document) current.cleanups.push(() => node.removeEventListener(event, listener, guard?.options));
}

type Binding = (node: HTMLElement, get: Getter, set: (v: unknown) => void, numeric?: boolean, deps?: Deps) => void;

export const checked: Binding = (node, get, set, numeric, deps) => {
  const input = node as HTMLInputElement;
  const radio = input.type === "radio";
  effect(() => {
    const v = get();
    const ticked = radio ? String(v) === input.value : Array.isArray(v) ? v.includes(input.value) : !!v;
    if (input.checked !== ticked) input.checked = ticked;
  }, deps);
  on(node, "change", () => {
    if (radio) {
      if (input.checked) set(numeric ? Number(input.value) : input.value);
      return;
    }
    const v = get();
    if (!Array.isArray(v)) {
      set(input.checked);
      return;
    }
    const next = v.filter(x => x !== input.value);
    if (input.checked) next.push(input.value);
    set(next);
  });
};

export const picked: Binding = (node, get, set, numeric, deps) => {
  const select = node as HTMLSelectElement;
  if (select.multiple) {
    effect(() => {
      const v = get();
      const values = Array.isArray(v) ? v.map(String) : [];
      for (const opt of Array.from(select.options)) opt.selected = values.includes(opt.value);
    }, deps);
    on(node, "change", () => set(Array.from(select.selectedOptions).map(o => (numeric ? Number(o.value) : o.value))));
    return;
  }
  const synced = typed(node, get, set, numeric, deps);
  // Options rendered by a loop, or loaded later, can appear after the value was applied: select the
  // bound value again once an option for it exists.
  if (typeof MutationObserver !== "undefined") new MutationObserver(() => {
    const str = toField(synced());
    if (select.value !== str && Array.from(select.options).some(o => o.value === str)) select.value = str;
  }).observe(select, { childList: true, subtree: true, attributes: true, attributeFilter: ["value"] });
};

function toField(value: unknown): string {
  return value === null || value === undefined ? "" : String(value);
}

export function typed(node: HTMLElement, get: Getter, set: (v: unknown) => void, numeric = false, deps?: Deps): () => unknown {
  const input = node as HTMLInputElement;
  const { type } = input;
  const isNumber = numeric || type === "number" || type === "range";
  // The value last written to or read from the field. The field is only overwritten when the bound
  // value changes from it, so typing (an empty number field, "1." on the way to "1.5") is not undone.
  let synced: unknown = input;
  effect(() => {
    const v = get();
    if (Object.is(v, synced)) return;
    synced = v;
    const str = toField(v);
    if (input.value !== str && !(isNumber && Number(input.value) === v && input.value !== "")) input.value = str;
  }, deps);
  on(node, /^(select-one|color|date|file)$/.test(type) ? "change" : "input", () => {
    if (isNumber && (input.value === "" || Number.isNaN(Number(input.value)))) return;
    synced = isNumber ? Number(input.value) : input.value;
    set(synced);
  });
  return () => synced;
}

export const model: Binding = (node, get, set, numeric, deps) => {
  const { type } = node as HTMLInputElement;
  (type === "checkbox" || type === "radio" ? checked : node.tagName === "SELECT" ? picked : typed)(node, get, set, numeric, deps);
};

export function ref(node: Element, set: (el: Element | null, old: Element) => void, source?: Source): void {
  const apply = (el: Element | null): void => {
    set(el, node);
    if (source) mark(source);
    else everything = true;
  };
  apply(node);
  current.cleanups.push(() => apply(null));
}

function makeRange(parent: ParentNode, label: string): [Comment, Comment] {
  const start = document.createComment(devMode ? label : "");
  const end = document.createComment(devMode ? "/" + label : "");
  parent.appendChild(start);
  parent.appendChild(end);
  return [start, end];
}

function clearRange(start: Node, end: Node): void {
  const parent = end.parentNode;
  if (!parent) return;
  if (!start.previousSibling && !end.nextSibling && parent.childNodes.length > 2) {
    parent.replaceChildren(start, end);
    return;
  }
  while (start.nextSibling && start.nextSibling !== end) parent.removeChild(start.nextSibling);
}

function takeRange(start: Node, end: Node): DocumentFragment {
  const frag = document.createDocumentFragment();
  while (start.nextSibling && start.nextSibling !== end) frag.appendChild(start.nextSibling);
  return frag;
}

function renderInto(owner: Owner, render: Render): DocumentFragment {
  const frag = document.createDocumentFragment();
  withOwner(owner, () => render(frag));
  return frag;
}

interface Motion {
  initial?: boolean;
  enter(nodes: Node[]): void;
  leave(nodes: Node[]): number;
  follow?(nodes: Element[]): () => void;
}

const EASE = "cubic-bezier(0.2, 0.8, 0.2, 1)";
const HIDDEN: Record<string, Keyframe> = {
  move: { opacity: 0, transform: "translateY(8px)", filter: "blur(6px)" },
  fade: { opacity: 0 },
  blur: { opacity: 0, filter: "blur(8px)" },
  scale: { opacity: 0, transform: "scale(0.96)" },
};

function elementsOf(nodes: Node[]): HTMLElement[] {
  return nodes.filter((n): n is HTMLElement => n instanceof Element);
}

function canAnimate(): boolean {
  return typeof Element.prototype.animate === "function" && !document.hidden && !matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export function motion(name: string, time?: Getter): Motion {
  const duration = (fallback: number): number => Math.max(0, Number(time?.() ?? fallback) || 0);
  const collapsed: Keyframe = { opacity: 0, height: "0px", paddingTop: "0px", paddingBottom: "0px", marginTop: "0px", marginBottom: "0px", overflow: "hidden" };
  const full = (el: HTMLElement): Keyframe => {
    const { height, paddingTop, paddingBottom, marginTop, marginBottom } = getComputedStyle(el);
    return { opacity: 1, height, paddingTop, paddingBottom, marginTop, marginBottom, overflow: "hidden" };
  };
  const play = (el: HTMLElement, leaving: boolean): void => {
    const hidden = name === "slide" ? collapsed : HIDDEN[name];
    const shown = name === "slide" ? full(el) : {};
    el.animate(leaving ? [shown, hidden] : [hidden, shown], { duration: duration(leaving ? 160 : 240), easing: EASE, fill: leaving ? "forwards" : "none" });
  };
  return {
    enter: nodes => {
      if (canAnimate()) for (const el of elementsOf(nodes)) play(el, false);
    },
    leave: nodes => {
      const els = elementsOf(nodes);
      if (!els.length || !canAnimate()) return 0;
      const boxes = els.map(el => [el.offsetLeft, el.offsetTop, el.offsetWidth, el.offsetHeight]);
      els.forEach((el, i) => {
        el.inert = true;
        el.setAttribute("aria-hidden", "true");
        if (name !== "slide" && boxes[i][2] !== undefined && !getComputedStyle(el).display.startsWith("table")) {
          const [left, top, width, height] = boxes[i];
          Object.assign(el.style, { position: "absolute", boxSizing: "border-box", margin: "0", left: `${left}px`, top: `${top}px`, width: `${width}px`, height: `${height}px` });
        }
        play(el, true);
      });
      return duration(160) || 1;
    },
    follow: els => {
      if (!canAnimate()) return () => undefined;
      const before = els.map(el => el.getBoundingClientRect());
      return () => {
        els.forEach((el, i) => {
          if (!el.isConnected) return;
          const now = el.getBoundingClientRect();
          const x = before[i].left - now.left;
          const y = before[i].top - now.top;
          const near = (r: DOMRect): boolean => r.bottom > -200 && r.top < innerHeight + 200;
          if ((x || y) && (near(now) || near(before[i]))) el.animate([{ transform: `translate(${x}px, ${y}px)` }, { transform: "none" }], { duration: duration(240), easing: EASE });
        });
      };
    },
  };
}

export function classes(name: string, time?: Getter): Motion {
  return {
    initial: true,
    enter: nodes => {
      for (const el of elementsOf(nodes)) {
        el.classList.add(`${name}-enter`);
        requestAnimationFrame(() => requestAnimationFrame(() => el.classList.remove(`${name}-enter`)));
      }
    },
    leave: nodes => {
      for (const el of elementsOf(nodes)) {
        el.classList.add(`${name}-leave`);
        el.setAttribute("inert", "");
      }
      return Number(time?.()) || 200;
    },
  };
}

function between(start: Node, end: Node): Node[] {
  const nodes: Node[] = [];
  for (let n = start.nextSibling; n && n !== end; n = n.nextSibling) nodes.push(n);
  return nodes;
}

interface Exit {
  enter?(nodes: Node[], appearing: boolean): void;
  remove(owner: Owner, index: number, start: Node, end: Node): boolean;
  restore?(index: number, end: Node): Owner | undefined;
}

export function leaving(motion: Motion | undefined, delay?: Getter): Exit {
  return {
    enter(nodes, appearing) {
      if (appearing || motion?.initial) motion?.enter(nodes);
    },
    remove(owner, _index, start, end) {
      const nodes = between(start, end);
      const time = motion ? motion.leave(nodes) : Number(delay?.());
      if (!(time > 0)) return false;
      setPaused(owner, true);
      for (const n of nodes) start.parentNode?.insertBefore(n, start);
      setTimeout(() => {
        for (const n of nodes) n.parentNode?.removeChild(n);
        disposeOwner(owner);
      }, time);
      return true;
    },
  };
}

export function kept(exit?: Exit): Exit {
  const hidden = new Map<number, [Owner, DocumentFragment]>();
  return {
    enter: exit?.enter,
    remove(owner, index, start, end) {
      setPaused(owner, true);
      hidden.set(index, [owner, takeRange(start, end)]);
      return true;
    },
    restore(index, end) {
      const found = hidden.get(index);
      if (!found) return undefined;
      const [owner, content] = found;
      const nodes = Array.from(content.childNodes);
      hidden.delete(index);
      setPaused(owner, false);
      end.parentNode?.insertBefore(content, end);
      exit?.enter?.(nodes, true);
      return owner;
    },
  };
}

export function when(parent: ParentNode, branches: [Getter | null, Render][], deps?: Deps, exit?: Exit): void {
  const [start, end] = makeRange(parent, "if");
  const owner = current;
  let active = -2;
  let shown: Owner | undefined;

  effect(() => {
    const next = branches.findIndex(([test]) => test === null || test());
    if (next === active) return;
    const last = active;
    active = next;
    if (shown && !exit?.remove(shown, last, start, end)) {
      clearRange(start, end);
      disposeOwner(shown);
    }
    shown = undefined;
    if (next === -1) return;
    shown = exit?.restore?.(next, end);
    if (shown) {
      if (!walking) runOwner(shown);
      return;
    }
    shown = createOwner(owner);
    const frag = renderInto(shown, branches[next][1]);
    const nodes = exit ? Array.from(frag.childNodes) : [];
    end.parentNode?.insertBefore(frag, end);
    exit?.enter?.(nodes, last !== -2);
  }, deps);
}

interface Row {
  ctx: LoopContext;
  owner: Owner;
  start: Comment;
  end: Comment;
}

interface RowMotion {
  begin(rows: Iterable<Row>): (added: Row[]) => void;
  remove(row: Row): boolean;
  leaving(node: Node): boolean;
}

export function rows(motion: Motion): RowMotion {
  const leaving = new Set<Node>();
  const nodesOf = (list: Iterable<Row>): Node[] => Array.from(list).flatMap(row => between(row.start, row.end));
  return {
    leaving: node => leaving.has(node),
    begin(list) {
      const settle = motion.follow?.(elementsOf(nodesOf(list)));
      return added => {
        settle?.();
        motion.enter(nodesOf(added));
      };
    },
    remove(row) {
      const nodes = nodesOf([row]);
      const time = motion.leave(nodes);
      if (!(time > 0)) return false;
      for (const n of nodes) leaving.add(n);
      setPaused(row.owner, true);
      setTimeout(() => {
        for (const n of nodes) {
          leaving.delete(n);
          n.parentNode?.removeChild(n);
        }
        disposeOwner(row.owner);
      }, time);
      return true;
    },
  };
}

export function at(ctx: LoopContext): Source {
  return (ctx.place ??= src());
}

function entry(item: unknown, index: number, key: unknown): LoopContext {
  return { v: 0, item, index, key };
}

export function iterate(value: unknown): LoopContext[] {
  if (value === null || value === undefined || value === false) return [];
  if (typeof value === "number") return range(value).map((n, i) => entry(n, i, i));
  if (Array.isArray(value)) return value.map((item, index) => entry(item, index, index));
  if (value instanceof Map) return Array.from(value.entries()).map(([key, item], index) => entry(item, index, key));
  if (typeof value === "string" || typeof (value as Iterable<unknown>)[Symbol.iterator] === "function") {
    return Array.from(value as Iterable<unknown>).map((item, index) => entry(item, index, index));
  }
  if (typeof value === "object") {
    return Object.entries(value as Record<string, unknown>).map(([key, item], index) => entry(item, index, key));
  }
  return [];
}

export function each(
  parent: ParentNode,
  list: Getter,
  render: (parent: ParentNode, ctx: LoopContext) => void,
  deps?: Deps,
  keyOf?: (ctx: LoopContext) => unknown,
  filter?: (ctx: LoopContext) => unknown,
  empty?: Render,
  motion?: RowMotion,
): void {
  const [start, end] = makeRange(parent, "for");
  const after = (node: Node): Node | null => {
    let n = node.nextSibling;
    while (n && motion?.leaving(n)) n = n.nextSibling;
    return n;
  };
  let first = true;
  const owner = current;
  let rows = new Map<unknown, Row>();
  let empty$: { owner: Owner; start: Comment; end: Comment } | null = null;

  effect(() => {
    const added: Row[] = [];
    const finish = first ? undefined : motion?.begin(rows.values());
    let entries = iterate(list());
    if (filter) entries = entries.filter(ctx => !!filter(ctx));
    const next = new Map<unknown, Row>();
    const order: Row[] = [];
    entries.forEach((ctx, position) => {
      ctx.index = position;
      let key = keyOf ? keyOf(ctx) : typeof ctx.item === "object" && ctx.item !== null ? ctx.item : ctx.key;
      if (next.has(key)) {
        if (devMode) console.warn("[sinth] Duplicate key in for loop:", key);
        key = { duplicate: key, position };
      }
      let row = rows.get(key);
      if (row) {
        const { ctx: old } = row;
        if (!Object.is(old.item, ctx.item)) {
          old.item = ctx.item;
          moved(old);
        }
        if (old.index !== ctx.index || !Object.is(old.key, ctx.key)) {
          old.index = ctx.index;
          old.key = ctx.key;
          if (old.place) moved(old.place);
        }
        rows.delete(key);
      } else {
        const childOwner = createOwner(owner);
        const rowStart = document.createComment("");
        const rowEnd = document.createComment("");
        const frag = document.createDocumentFragment();
        frag.appendChild(rowStart);
        try {
          withOwner(childOwner, () => render(frag, ctx));
        } catch (err) {
          fail(err, childOwner);
        }
        frag.appendChild(rowEnd);
        row = { ctx, owner: childOwner, start: rowStart, end: rowEnd };
        added.push(row);
        end.parentNode?.insertBefore(frag, end);
      }
      next.set(key, row);
      order.push(row);
    });
    const sweep = !motion && !order.length && rows.size > 0;
    if (sweep) clearRange(start, end);
    for (const row of rows.values()) {
      if (sweep) {
        disposeOwner(row.owner);
        continue;
      }
      if (!motion?.remove(row)) {
        clearRange(row.start, row.end);
        disposeOwner(row.owner);
      }
      row.start.remove();
      row.end.remove();
    }
    rows = next;
    const host = end.parentNode;
    if (host) {
      let prev: Node = start;
      for (const row of order) {
        if (after(prev) !== row.start) {
          const frag = document.createDocumentFragment();
          let n: Node | null = row.start;
          while (n) {
            const following: Node | null = n.nextSibling;
            frag.appendChild(n);
            if (n === row.end) break;
            n = following;
          }
          host.insertBefore(frag, prev.nextSibling);
        }
        prev = row.end;
      }
    }
    if (empty) {
      if (order.length === 0 && !empty$) {
        const emptyOwner = createOwner(owner);
        const frag = renderInto(emptyOwner, empty);
        const emptyStart = document.createComment("");
        const emptyEnd = document.createComment("");
        frag.insertBefore(emptyStart, frag.firstChild);
        frag.appendChild(emptyEnd);
        end.parentNode?.insertBefore(frag, end);
        empty$ = { owner: emptyOwner, start: emptyStart, end: emptyEnd };
      } else if (order.length > 0 && empty$) {
        disposeOwner(empty$.owner);
        clearRange(empty$.start, empty$.end);
        empty$.start.remove();
        empty$.end.remove();
        empty$ = null;
      }
    }
    finish?.(added);
    first = false;
  }, deps);
}

export function html(parent: ParentNode, get: Getter<unknown>, deps?: Deps): void {
  const [start, end] = makeRange(parent, "html");
  let last: string | undefined;
  effect(() => {
    const value = toText(get());
    if (value === last) return;
    last = value;
    clearRange(start, end);
    const t = document.createElement("template");
    t.innerHTML = value;
    end.parentNode?.insertBefore(t.content, end);
  }, deps);
}

export function component(parent: ParentNode, comp: Component, props: Props, slots: Slots, fallthrough?: (el: Element) => void): Element | null {
  const before = parent.lastChild;
  const owner = createOwner(current);
  try {
    withOwner(owner, () => comp(parent, props, slots, fallthrough));
  } catch (err) {
    fail(err, owner);
  }
  let n = before ? before.nextSibling : parent.firstChild;
  while (n && n.nodeType !== 1) n = n.nextSibling;
  return n as Element | null;
}

let arriving: Promise<unknown>[] | undefined;
let discarding = false;

export function lazy(load: () => Promise<unknown>, name: string): Component {
  let ready: Component | undefined;
  let pending: Promise<Component> | undefined;
  const get = (): Promise<Component> => pending ??= load().then(
    module => (ready = (module as Record<string, Component>)[name]),
    (err: unknown) => {
      pending = undefined;
      throw err;
    },
  );
  return (parent, props, slots, fallthrough) => {
    if (ready) {
      ready(parent, props, slots, fallthrough);
      return;
    }
    const [, end] = makeRange(parent, "lazy");
    const owner = current;
    const loading = get();
    arriving?.push(loading);
    loading.then(comp => {
      if (owner.disposed) return;
      end.parentNode?.insertBefore(renderInto(owner, frag => comp(frag, props, slots, fallthrough)), end);
    }).catch((err: unknown) => {
      if (!owner.disposed) fail(err, owner);
    });
  };
}

export function slot(parent: ParentNode, slots: Slots, name: string, fallback?: Render, values?: Props): void {
  const fill = slots[name];
  if (fill) fill(parent, values);
  else if (fallback) fallback(parent);
}

export function provide(name: string, get: Getter, deps: Deps = 0): void {
  (current.provided ??= new Map<string, Provided>()).set(name, { get, deps });
}

export function inject(name: string, fallback?: Getter, deps: Deps = 0): Provided {
  for (let owner: Owner | null = current; owner; owner = owner.parent) {
    const found = owner.provided?.get(name);
    if (found) return found;
  }
  if (fallback) return { get: fallback, deps };
  throw new Error(`'${name}' is not provided by any component or page above. Add: provide ${name} = ..., or give it a default: inject ${name} = ...`);
}

type CatchRender = (parent: ParentNode, box: LoopContext, retry: () => void) => void;

interface Region {
  show(render: Render, caught?: (err: unknown) => void): void;
}

function region(parent: ParentNode, label: string): Region {
  const [start, end] = makeRange(parent, label);
  const host = current;
  let shown: Owner | null = null;
  const show = (render: Render, caught?: (err: unknown) => void): void => {
    if (host.disposed) return;
    if (shown) disposeOwner(shown);
    clearRange(start, end);
    const owner = shown = createOwner(host);
    let rendering = true;
    let problem: { err: unknown } | undefined;
    if (caught) {
      owner.caught = err => {
        if (devMode) console.warn("[sinth] Caught by a catch block:", err);
        if (rendering) problem ??= { err };
        else if (shown === owner) caught(err);
      };
    }
    let frag: DocumentFragment | undefined;
    try {
      frag = renderInto(owner, render);
    } catch (err) {
      fail(err, owner);
    }
    rendering = false;
    if (problem && caught) caught(problem.err);
    else if (frag && shown === owner) end.parentNode?.insertBefore(frag, end);
  };
  return { show };
}

export function attempt(parent: ParentNode, body: Render, handler: CatchRender): void {
  const { show } = region(parent, "try");
  const start = (): void => show(body, err => show(frag => handler(frag, entry(err, 0, 0), start)));
  start();
}

export function wait(
  parent: ParentNode,
  inputs: () => unknown[],
  load: Getter,
  deps: Deps,
  pending: Render | null,
  done: (parent: ParentNode, box: LoopContext) => void,
  failed: CatchRender | null,
): void {
  const { show } = region(parent, "await");
  const owner = current;
  let latest = 0;
  let last: unknown[] | undefined;
  const start = (): void => {
    const id = ++latest;
    const settled = (render: () => void): void => {
      if (id === latest && !owner.disposed) render();
    };
    const succeed = (value: unknown): void => settled(() => show(frag => done(frag, entry(value, 0, 0))));
    const reject = (err: unknown): void => settled(() => {
      if (failed) show(frag => failed(frag, entry(err, 0, 0), start));
      else {
        show(() => undefined);
        fail(err, owner);
      }
    });
    let result: unknown;
    try {
      result = detached(load);
    } catch (err) {
      reject(err);
      return;
    }
    if (result === null || typeof (result as Promise<unknown> | undefined)?.then !== "function") {
      succeed(result);
      return;
    }
    show(pending ?? (() => undefined));
    (result as Promise<unknown>).then(succeed, reject);
  };
  effect(() => {
    const next = inputs();
    if (last && last.length === next.length && next.every((value, i) => Object.is(value, last?.[i]))) return;
    last = next;
    start();
  }, deps);
}

export function portal(parent: ParentNode, to: Getter | null, render: Render): void {
  parent.appendChild(document.createComment(devMode ? "portal" : ""));
  const owner = createOwner(current);
  const start = document.createComment("");
  const end = document.createComment("");
  const frag = renderInto(owner, render);
  frag.prepend(start);
  frag.append(end);
  owner.cleanups.push(() => {
    clearRange(start, end);
    start.remove();
    end.remove();
  });
  queueMicrotask(() => {
    if (owner.disposed) return;
    const wanted = to?.();
    const target = typeof wanted === "string" ? document.querySelector(wanted) : wanted;
    if (to && !(target instanceof Element)) console.error(`[sinth] Portal found no element for ${String(wanted)}; its content was added to the end of the page`);
    (target instanceof Element ? target : document.body).appendChild(frag);
  });
}

export function onMount(fn: () => unknown): void {
  // The callback runs after the current render, when `current` is no longer this component's
  // owner, so the owner is captured now. A returned cleanup runs when the component is removed.
  const owner = current;
  queueMicrotask(() => {
    if (owner.disposed) return;
    handling++;
    try {
      const register = (cleanup: unknown): void => {
        if (typeof cleanup !== "function") return;
        if (owner.disposed) (cleanup as Cleanup)();
        else owner.cleanups.push(cleanup as Cleanup);
      };
      const result = withOwner(owner, fn);
      if (result && typeof (result as Promise<unknown>).then === "function") settle((result as Promise<unknown>).then(register));
      else register(result);
    } catch (err) {
      reportError(err);
    } finally {
      handling--;
    }
    flush();
  });
}

export function onDestroy(fn: Cleanup): void {
  current.cleanups.push(() => {
    if (!discarding) fn();
  });
}

function collections(_key: string, value: unknown): unknown {
  if (value instanceof Map) return { map: Array.from(value) };
  if (value instanceof Set) return { set: Array.from(value) };
  return value;
}

function snapshot(value: unknown): unknown {
  if (value === null || typeof value !== "object") return value;
  try {
    return JSON.stringify(value, collections);
  } catch {
    return value;
  }
}

export function watch(get: Getter, fn: (value: unknown, previous: unknown) => unknown, deps?: Deps): void {
  let first = true;
  let last: unknown;
  let lastValue: unknown;
  effect(() => {
    const value = get();
    const snap = snapshot(value);
    if (first) {
      first = false;
      last = snap;
      lastValue = value;
      return;
    }
    if (Object.is(snap, last)) return;
    const prev = lastValue;
    last = snap;
    lastValue = value;
    settle(detached(() => fn(value, prev)));
  }, deps);
}

export function persisted<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw === null ? fallback : (JSON.parse(raw) as T);
  } catch {
    return fallback;
  }
}

function persister(key: string, get: Getter, set: (value: unknown) => void): { save(): void; sync(e: StorageEvent): void } {
  const read = (): string | undefined => {
    try {
      return JSON.stringify(get());
    } catch {
      return undefined;
    }
  };
  let last = read();
  return {
    save() {
      const raw = read();
      if (raw === undefined || raw === last) return;
      last = raw;
      try {
        localStorage.setItem(key, raw);
      } catch {
        return;
      }
    },
    sync(e) {
      if (e.key !== key || e.newValue === null || e.newValue === last) return;
      try {
        set(JSON.parse(e.newValue));
      } catch {
        return;
      }
      last = e.newValue;
      schedule();
    },
  };
}

/** Saves a page or component variable to localStorage and follows changes made in other tabs. */
export function persist(key: string, get: Getter, set: (value: unknown) => void, deps?: Deps): void {
  const { save, sync } = persister(key, get, set);
  effect(save, deps);
  if (typeof window === "undefined") return;
  window.addEventListener("storage", sync);
  current.cleanups.push(() => window.removeEventListener("storage", sync));
}

export function moduleVars(vars: Record<string, Getter>, deps?: Deps): void {
  if (typeof document !== "undefined") withOwner(moduleOwner, () => cssVars([document.documentElement], vars, deps));
}

/** Like persist(), for variables of a store module, which outlive the page that imported them. */
export function persistModule(key: string, get: Getter, set: (value: unknown) => void, deps?: Deps): void {
  const { save, sync } = persister(key, get, set);
  withOwner(moduleOwner, () => effect(save, deps));
  if (typeof window !== "undefined") window.addEventListener("storage", sync);
}

const memoCache = new Map<string, Map<string, unknown>>();
/** Results kept per memoized function; the oldest are dropped beyond this. */
const MEMO_LIMIT = 500;

export function memo<T>(site: string, fn: () => T, args: unknown[]): T {
  let cache = memoCache.get(site);
  if (!cache) {
    cache = new Map();
    memoCache.set(site, cache);
  }
  let key: string;
  try {
    key = JSON.stringify(args);
  } catch {
    return fn();
  }
  if (cache.has(key)) return cache.get(key) as T;
  const value = fn();
  if (cache.size >= MEMO_LIMIT) cache.delete(cache.keys().next().value as string);
  cache.set(key, value);
  return value;
}

/** Decimal places of a number, so range(0, 1, 0.1) counts 0.1, 0.2, 0.3 without rounding errors. */
function decimals(n: number): number {
  const [mantissa, exponent] = String(n).split("e");
  return Math.min(20, Math.max(0, (mantissa.split(".")[1]?.length ?? 0) - Number(exponent ?? 0)));
}

export function range(a: number, b?: number, step = 1): number[] {
  const startN = b === undefined ? 0 : a;
  const endN = b === undefined ? a : b;
  if (step === 0) throw new Error("range() step cannot be 0");
  if (!Number.isFinite(startN) || !Number.isFinite(endN) || !Number.isFinite(step)) throw new Error("range() needs finite numbers");
  const out: number[] = [];
  const digits = Math.max(decimals(startN), decimals(step));
  for (let i = 0; ; i++) {
    const n = digits ? Number((startN + i * step).toFixed(digits)) : startN + i * step;
    if (step > 0 ? n >= endN : n <= endN) return out;
    out.push(n);
  }
}

export function iter(value: unknown): [unknown, number, unknown][] {
  return iterate(value).map(ctx => [ctx.item, ctx.index, ctx.key]);
}

export function injectCss(id: string, css: string): void {
  if (typeof document === "undefined" || document.getElementById(id)) return;
  const tag = document.createElement("style");
  tag.id = id;
  tag.textContent = css;
  document.head.appendChild(tag);
}

export interface MountedApp {
  update(): void;
  dispose(): void;
}

export interface PageModule {
  render: Render;
  state?: () => Record<string, unknown>;
  restore?: (state: Record<string, unknown>) => void;
  dev?: boolean;
  keep?: (target: Element) => () => () => void;
  look?: (target: Element, content: DocumentFragment) => () => void;
}

export function mount(target: Element, render: Render): MountedApp {
  const owner = createOwner(rootOwner);
  const frag = renderInto(owner, render);
  target.replaceChildren(frag);
  return {
    update,
    dispose: () => {
      disposeOwner(owner);
      target.replaceChildren();
    },
  };
}

type Restore = (to: Element) => void;

function announce(node: Element): void {
  for (const name of ["input", "change"]) node.dispatchEvent(new Event(name, { bubbles: true }));
}

function editOf(node: Element): Restore | undefined {
  if (node instanceof HTMLDetailsElement) {
    const { open } = node;
    return to => { (to as HTMLDetailsElement).open = open; };
  }
  if (node instanceof HTMLSelectElement) {
    const options = Array.from(node.options);
    const chosen = options.map(option => option.selected);
    const preset = options.some(option => option.defaultSelected);
    const untouched = preset || node.multiple ? options.every(option => option.selected === option.defaultSelected) : node.selectedIndex <= 0;
    if (untouched) return undefined;
    return to => {
      Array.from((to as HTMLSelectElement).options).forEach((option, i) => { option.selected = chosen[i] ?? false; });
      announce(to);
    };
  }
  if (node instanceof HTMLInputElement && (node.type === "checkbox" || node.type === "radio")) {
    const { checked } = node;
    if (checked === node.defaultChecked) return undefined;
    return to => {
      (to as HTMLInputElement).checked = checked;
      announce(to);
    };
  }
  if (!(node instanceof HTMLInputElement || node instanceof HTMLTextAreaElement)) return undefined;
  const { value } = node;
  if (node.type === "file" || value === node.defaultValue) return undefined;
  return to => {
    (to as HTMLInputElement).value = value;
    announce(to);
  };
}

function twinIn(target: Element, node: Element): () => Element | undefined {
  const peers = (): Element[] => Array.from(target.querySelectorAll(node.tagName));
  const before = peers();
  const at = before.indexOf(node);
  return () => {
    const after = peers();
    return after.length === before.length ? after[at] : undefined;
  };
}

export function keepEdits(target: Element): () => () => void {
  const edits: [() => Element | undefined, Restore][] = [];
  for (const node of Array.from(target.querySelectorAll("input,textarea,select,details"))) {
    const restore = editOf(node);
    if (restore) edits.push([twinIn(target, node), restore]);
  }
  const field = document.activeElement as HTMLInputElement | null;
  const from = field?.selectionStart ?? null;
  const to = field?.selectionEnd ?? null;
  return () => {
    for (const [find, restore] of edits) {
      const node = find();
      if (node) restore(node);
    }
    return () => {
      const now = document.activeElement as HTMLInputElement | null;
      if (from !== null && now?.tagName === field?.tagName) now?.setSelectionRange(from, to);
    };
  };
}

function childPath(node: Element, top: Element): number[] | undefined {
  const path: number[] = [];
  for (let at = node; at !== top;) {
    const parent = at.parentElement;
    if (!parent) return undefined;
    path.unshift(Array.prototype.indexOf.call(parent.children, at));
    at = parent;
  }
  return path;
}

function styleAnimations(): { animation: CSSAnimation; target: Element; id: string }[] {
  if (typeof CSSAnimation === "undefined" || !document.getAnimations) return [];
  return document.getAnimations().flatMap(animation => {
    const effect = animation.effect as KeyframeEffect | null;
    if (!(animation instanceof CSSAnimation) || animation.timeline !== document.timeline || !effect?.target) return [];
    return [{ animation, target: effect.target, id: `${effect.pseudoElement ?? ""} ${animation.animationName}` }];
  });
}

export function keepLook(target: Element, content: DocumentFragment): () => void {
  const drawn = new Set(Array.from(target.querySelectorAll("img"), img => (img.complete ? img.src : "")));
  for (const img of Array.from(content.querySelectorAll("img"))) if (drawn.has(img.src)) img.decoding = "sync";
  const before = new Map<Element, Map<string, Animation>>();
  for (const { animation, target: node, id } of styleAnimations()) {
    if (!before.has(node)) before.set(node, new Map());
    before.get(node)!.set(id, animation);
  }
  const times = new Map(Array.from(before, ([node, own]) => [node, new Map(Array.from(own, ([id, a]) => [id, a.currentTime]))]));
  const top = Array.from(target.children);
  return () => {
    for (const { animation, target: node, id } of styleAnimations()) {
      const [first, ...rest] = childPath(node, target) ?? [];
      if (first === undefined) continue;
      const twin = rest.reduce<Element | undefined>((at, i) => at?.children[i], top[first]);
      if (!twin || twin.tagName !== node.tagName || twin.getAttribute("class") !== node.getAttribute("class")) continue;
      const time = times.get(twin)?.get(id);
      if (time !== undefined) animation.currentTime = time;
      else if (animation.effect?.getTiming().iterations !== Infinity) animation.finish();
    }
  };
}

function replaceBody(content: DocumentFragment, { keep, look }: PageModule): void {
  const { body, activeElement } = document;
  const restore = keep?.(body);
  const settle = look?.(body, content);
  const find = activeElement && activeElement !== body ? twinIn(body, activeElement) : undefined;
  body.replaceChildren(content);
  settle?.();
  (globalThis as unknown as HotGlobal).__sinth_shown__?.();
  const select = restore?.();
  const twin = find?.();
  if (!twin) return;
  if (document.activeElement !== twin) (twin as HTMLElement).focus({ preventScroll: true });
  select?.();
}

interface HotGlobal {
  __sinth_app__?: { dispose(keepState?: boolean): void };
  __sinth_hmr_state__?: Record<string, unknown>;
  __sinth_shown__?: () => void;
  sinthRender?: () => void;
  sinth?: { update(): void; schedule(): void; navigate(to: string, options?: { replace?: boolean }): void };
}

function navigate(to: string, options?: { replace?: boolean }): void {
  const link = document.createElement("a");
  link.href = sanitizeUrl(to);
  if (options?.replace) link.dataset.replace = "";
  document.body.append(link);
  link.click();
  link.remove();
}

export function boot(page: PageModule): void {
  devMode = !!page.dev;
  routeParams = undefined;
  const g = globalThis as unknown as HotGlobal;
  if (g.__sinth_hmr_state__ && page.restore) {
    page.restore(g.__sinth_hmr_state__);
    g.__sinth_hmr_state__ = undefined;
  }
  g.sinthRender = update;
  g.sinth = { update, schedule, navigate };
  const start = (): void => {
    let left = false;
    let app: Owner | undefined;
    const show = (rounds: number): void => {
      if (left) return;
      const waiting: Promise<unknown>[] = [];
      arriving = rounds > 0 ? waiting : undefined;
      const owner = createOwner(rootOwner);
      let frag: DocumentFragment;
      try {
        frag = renderInto(owner, page.render);
      } finally {
        arriving = undefined;
      }
      if (!waiting.length) {
        app = owner;
        replaceBody(frag, page);
        return;
      }
      discarding = true;
      disposeOwner(owner);
      discarding = false;
      Promise.all(waiting).then(() => show(rounds - 1), () => show(0));
    };
    show(MAX_LAZY_ROUNDS);
    g.__sinth_app__ = {
      dispose: (keepState = true) => {
        left = true;
        if (keepState && page.state) g.__sinth_hmr_state__ = page.state();
        if (app) disposeOwner(app);
        document.body.replaceChildren();
        rootOwner = createOwner(null);
        current = rootOwner;
      },
    };
  };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start, { once: true });
  else start();
}

export function defineElement(tag: string, comp: Component, params: [string, string][], css?: [string, string]): void {
  if (typeof customElements === "undefined" || customElements.get(tag)) return;
  const kinds = new Map(params);
  const attrNames = params.map(([name]) => kebab(name));
  class SinthElement extends HTMLElement {
    private app: MountedApp | null = null;
    private readonly values: Record<string, unknown> = {};

    static get observedAttributes(): string[] {
      return attrNames;
    }

    connectedCallback(): void {
      if (css) injectCss(css[0], css[1]);
      if (this.app) return;
      for (const name of kinds.keys()) {
        const own = (this as unknown as Record<string, unknown>)[name];
        if (own !== undefined) this.values[name] = own;
        const attrValue = this.getAttribute(kebab(name));
        if (attrValue !== null) this.values[name] = coerce(attrValue, kinds.get(name));
        Object.defineProperty(this, name, {
          get: () => this.values[name],
          set: (v: unknown) => {
            this.values[name] = v;
            update();
          },
          configurable: true,
        });
      }
      const props: Props = {};
      for (const name of kinds.keys()) Object.defineProperty(props, name, { get: () => this.values[name], enumerable: true });
      const slots: Slots = {};
      const light = Array.from(this.childNodes);
      if (light.length) slots.default = (p: ParentNode): void => light.forEach(n => p.appendChild(n));
      this.app = mount(this, (p: ParentNode) => component(p, comp, props, slots));
    }

    disconnectedCallback(): void {
      this.app?.dispose();
      this.app = null;
    }

    attributeChangedCallback(name: string, _old: string | null, value: string | null): void {
      const key = params.find(([n]) => kebab(n) === name)?.[0];
      if (!key) return;
      this.values[key] = value === null ? undefined : coerce(value, kinds.get(key));
      update();
    }
  }
  customElements.define(tag, SinthElement);
}

function coerce(value: string, kind: string | undefined): unknown {
  if (kind === "num" || kind === "int") return Number(value);
  if (kind === "bool") return value !== "false";
  if (kind === "obj" || (kind && kind.endsWith("[]"))) {
    try {
      return JSON.parse(value);
    } catch {
      return value;
    }
  }
  return value;
}

let routeParams: Record<string, unknown> | undefined;

function pageParams(): Record<string, unknown> {
  if (!routeParams) {
    const node = typeof document !== "undefined" ? document.getElementById("sinth-params") : null;
    try {
      routeParams = node?.textContent ? (JSON.parse(node.textContent) as Record<string, unknown>) : {};
    } catch {
      routeParams = {};
    }
  }
  return routeParams;
}

/** Reads a route parameter of a dynamic page (`pages/blog/[slug].sinth`). */
export function param(name: string): string {
  return (pageParams()[name] as string | undefined) ?? "";
}

/** A page constant whose value was computed at build time. */
export function data(name: string): unknown {
  return (pageParams()[""] as Record<string, unknown> | undefined)?.[name];
}
