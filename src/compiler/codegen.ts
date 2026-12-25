import {
  Arg, Attr, AwaitNode, CatchBranch, ComponentDecl, ElementNode, Expr, ForNode, FunctionDecl, IfNode, ImportDecl, ImportSpecifier, Inject, MatchCases,
  Node, Param, Provide, SinthFile, Stmt, Transition, TryNode, TypeDecl, TypeRef, VarDecl,
} from "./ast";
import { DiagnosticBag, levenshtein, Loc, mangleName, SinthError, suggest } from "./diagnostics";
import { attrNameToHtml, bareValueRef, BOOLEAN_ATTRS, ELEMENTS, ENUMERATED_ATTR, INLINE_STYLE_PROPS, SPECIAL_ELEMENTS, VOID_TAGS } from "./elements";
import { callbackOf, isCollection, isFresh, isInlineCallback, isSteadyGlobal, isSteadyMember, INERT_METHODS, keepsArguments, localFacts, LocalFacts, mentions, MUTATING_METHODS, PURE_METHODS, readsCollection, readsNow, runsLater, writesArgument } from "./flow";
import { JS_GLOBALS, RUNTIME_GLOBALS } from "./globals";
import { isStatementExpr, Parser } from "./parser";
import { tokenize } from "./lexer";
import { analyzeScript } from "./script-analysis";
import { compileStyle, ScssCompiler } from "./style";
import { escapeAttr, escapeHtml, hashString } from "./html";
import { extractMap, mark, SourceMap } from "./source-map";
import { definition, fieldOf, fits, itemType, linkTypes, listType, maybe, misfit, plainTypeName, present, startValue, typeName } from "./types";

export interface ComponentSig {
  name: string;
  params: Param[];
  customTag?: string;
  slots?: ReadonlyMap<string, ReadonlySet<string>>;
}

function slotValues(body: Node[]): Map<string, Set<string>> {
  const found = new Map<string, Set<string>>();
  const visit = (part: unknown): void => {
    if (Array.isArray(part)) part.forEach(visit);
    else if (typeof part === "object" && part !== null) {
      const node = part as Extract<Node, { k: "slot" }>;
      if (node.k === "slot" && typeof node.name === "string") {
        const names = found.get(node.name) ?? new Set<string>();
        found.set(node.name, names);
        for (const v of node.values ?? []) names.add(v.name);
      }
      for (const [key, value] of Object.entries(part)) if (key !== "loc" && key !== "type") visit(value);
    }
  };
  visit(body);
  return found;
}

export interface FunctionSig {
  name: string;
  params: Param[];
  returnType?: TypeRef;
  ui: boolean;
  keepsArguments: boolean;
}

export interface VarSig {
  name: string;
  kind: VarDecl["kind"];
  type?: TypeRef;
  arrow: boolean;
  foreign: boolean;
  collection: boolean;
}

export interface ModuleExports {
  components: Map<string, ComponentSig>;
  functions: Map<string, FunctionSig>;
  vars: Map<string, VarSig>;
  types: Map<string, TypeDecl>;
  hidden?: ReadonlySet<string>;
  defaultComponent?: string;
}

export interface ResolvedImport {
  decl: ImportDecl;
  kind: "sinth" | "style" | "module" | "script" | "font" | "json";
  specifier: string;
  exports?: ModuleExports;
  json?: unknown;
}

export interface CodegenOptions {
  runtime: string;
  dev: boolean;
  scss?: ScssCompiler;
  persistPrefix: string;
  lazy?: boolean;
  plain?: boolean;
  sourcemap?: boolean;
  /** JavaScript for page constants whose value is known at build time, replacing their expression. */
  pageData?: ReadonlyMap<string, string>;
}

export interface InteractivityInfo {
  interactive: boolean;
  uses: string[];
}

export interface ModuleOutput {
  js: string;
  map?: SourceMap;
  css: string;
  exports: ModuleExports;
  interactive: boolean;
  base: boolean;
  components: Record<string, InteractivityInfo>;
  page?: InteractivityInfo;
  usesState: boolean;
  diagnostics: DiagnosticBag;
}

export type Known = Map<string, Binding>;

type BindingKind = "local" | "loop" | "param" | "state" | "computed" | "const" | "function" | "component" | "global" | "import" | "namespace" | "type";

interface Binding {
  kind: BindingKind;
  js: string;
  type?: TypeRef;
  fn?: FunctionSig;
  comp?: ComponentSig;
  defaultValue?: Expr;
  fallback?: { js: string; deps: string; used: boolean };
  bindable?: boolean;
  ref?: string;
  loc?: Loc;
  members?: { source: string; specifier: string; exports: ModuleExports };
  source?: string;
  deps?: string;
  prop?: string;
  arrow?: boolean;
  owned?: boolean;
  captured?: boolean;
  foreign?: boolean;
  formatter?: boolean;
  collection?: boolean;
  lazy?: boolean;
}

interface Reads {
  atoms: Set<string>;
  opaque: boolean;
}

type Impact = "none" | "changed" | "opaque";
type CallKind = Impact | "sinth" | "param";
type Level = "module" | "component" | "markup" | "function";

function depsJs(reads: Reads): string {
  if (reads.opaque) return "0";
  if (!reads.atoms.size) return "1";
  return reads.atoms.size === 1 ? [...reads.atoms][0] : `[${[...reads.atoms].join(", ")}]`;
}

function trailing(deps: string): string {
  return deps === "0" ? "" : `, ${deps}`;
}

function functionSig(f: FunctionDecl): FunctionSig {
  return { name: f.name, params: f.params, returnType: f.returnType, ui: f.returnType?.base === "ui", keepsArguments: keepsArguments(f) };
}

function isFormatter(e: Expr | undefined): boolean {
  return e?.k === "new" && e.callee.k === "member" && e.callee.object.k === "id" && e.callee.object.name === "Intl";
}

function sourceRoot(e: Expr): string | undefined {
  let at = e;
  while (at.k === "member" || at.k === "index" || at.k === "call" || at.k === "new") at = at.k === "call" || at.k === "new" ? at.callee : at.object;
  return at.k === "id" ? at.name : undefined;
}

function pruneUnused(code: string): string {
  const declaration = /^[ \t]*const (\$\$[cd]_[\w$]+) = .*;\n?/gm;
  let out = code;
  for (;;) {
    const unused = [...out.matchAll(declaration)].filter(m => {
      const name = m[1].replace(/[\\$]/g, "\\$&");
      return (out.match(new RegExp(`${name}(?![\\w$])`, "g")) ?? []).length === 1;
    });
    if (!unused.length) return out;
    for (const m of unused) out = out.replace(m[0], () => "");
  }
}

class Scope {
  private readonly names = new Map<string, Binding>();

  constructor(readonly parent: Scope | null, readonly kind: "module" | "component" | "function" | "block" | "loop" = "block") {}

  define(name: string, b: Binding): void {
    this.names.set(name, b);
  }

  has(name: string): boolean {
    return this.names.has(name);
  }

  lookup(name: string): Binding | undefined {
    return this.names.get(name) ?? this.parent?.lookup(name);
  }

  all(): string[] {
    const out = new Set(this.names.keys());
    if (this.parent) for (const n of this.parent.all()) out.add(n);
    return [...out];
  }

  inComponent(): boolean {
    return this.kind === "component" || !!this.parent?.inComponent();
  }
}

const T = (base: TypeRef["base"], array = 0): TypeRef => ({ base, array, nullable: false });

function jsonType(value: unknown): TypeRef {
  if (Array.isArray(value)) return T(value.every(item => item !== null && typeof item === "object" && !Array.isArray(item)) ? "obj" : "any", 1);
  return T(typeof value === "string" ? "str" : "obj");
}

function sameKind(a: TypeRef, b: TypeRef): boolean {
  const norm = (t: TypeRef): string => (t.base === "int" ? "num" : t.base);
  if (a.base === "any" || b.base === "any") return true;
  if (a.array !== b.array) return a.base === "obj" && !a.name && a.array === 0 && b.array > 0;
  if (!fits(a, b, sameKind)) return false;
  if (norm(a) === norm(b)) return true;
  if (a.base === "obj" && b.base === "obj") return true;
  if (a.base === "fn" || b.base === "fn") return a.base === b.base;
  return false;
}

export function collectExports(file: SinthFile): ModuleExports {
  const hidden = new Set([...(file.hidden ?? []), ...file.components.filter(c => !c.exported).map(c => c.name)]);
  const exports: ModuleExports = { components: new Map(), functions: new Map(), vars: new Map(), types: new Map(file.types.filter(t => !hidden.has(t.name)).map(t => [t.name, t])), hidden };
  for (const c of file.components) {
    if (c.exported) exports.components.set(c.name, { name: c.name, params: c.params, customTag: c.customTag, slots: slotValues(c.body) });
  }
  for (const f of file.functions) {
    if (!hidden.has(f.name)) exports.functions.set(f.name, functionSig(f));
  }
  const own = new Set([...file.vars, ...file.functions, ...file.components].map(d => d.name).concat(file.params ?? [], "data"));
  for (const i of file.imports) {
    if (i.kind === "module" || i.kind === "script") continue;
    for (const name of [i.defaultName, i.namespace, ...i.named.map(n => n.alias)]) if (name) own.add(name);
  }
  for (const v of file.vars) {
    if (hidden.has(v.name)) continue;
    const root = v.init && sourceRoot(v.init);
    const foreign = !!root && !own.has(root) && !JS_GLOBALS.has(root) && !RUNTIME_GLOBALS.has(root);
    exports.vars.set(v.name, { name: v.name, kind: v.kind, type: v.type ?? undefined, arrow: v.kind === "const" && v.init?.k === "arrow", foreign, collection: isCollection(v.init) });
  }
  const base = file.path.replace(/\\/g, "/").split("/").pop()?.replace(/\.sinth$/, "") ?? "";
  const named = file.components.find(c => c.name === base || c.name.toLowerCase() === base.toLowerCase());
  exports.defaultComponent = named?.name ?? (file.components.length === 1 ? file.components[0].name : undefined);
  return exports;
}

function bindingFor(tag: string, node: ElementNode): "checked" | "picked" | "typed" | "model" {
  if (tag === "select") return "picked";
  if (tag === "textarea") return "typed";
  const own = node.attrs.find(a => a.name === "type")?.value;
  if (tag !== "input" || (own && own.k !== "lit")) return "model";
  return /^(checkbox|radio)$/i.test(String(own?.value ?? ELEMENTS[node.name]?.attrs?.type)) ? "checked" : "typed";
}

const EVENT_NAME_MAP: Record<string, string> = { doubleclick: "dblclick", dblclick: "dblclick" };

/** Common DOM events, used to suggest a fix for typos like onClik. Other names still work as custom events. */
export const KNOWN_EVENTS = [
  "Click", "DoubleClick", "Dblclick", "ContextMenu", "MouseDown", "MouseUp", "MouseMove", "MouseEnter", "MouseLeave", "MouseOver", "MouseOut",
  "PointerDown", "PointerUp", "PointerMove", "PointerEnter", "PointerLeave", "PointerCancel", "TouchStart", "TouchEnd", "TouchMove",
  "KeyDown", "KeyUp", "KeyPress", "Input", "Change", "Submit", "Reset", "Focus", "Blur", "FocusIn", "FocusOut", "Scroll", "Wheel",
  "DragStart", "Drag", "DragEnd", "DragEnter", "DragLeave", "DragOver", "Drop", "Load", "Error", "Resize", "Select", "Invalid",
  "Play", "Pause", "Ended", "TimeUpdate", "Toggle", "Close", "Cancel", "AnimationEnd", "TransitionEnd", "Copy", "Cut", "Paste",
].map(e => "on" + e);
const KNOWN_EVENT_SET = new Set(KNOWN_EVENTS.map(e => e.toLowerCase()));

function eventName(attr: string): string {
  const raw = attr.slice(2).toLowerCase();
  return EVENT_NAME_MAP[raw] ?? raw;
}

const ITEM_CALLBACKS = new Set(["map", "filter", "find", "findLast", "findIndex", "findLastIndex", "some", "every", "forEach", "flatMap"]);
const SAME_LIST = new Set(["filter", "slice", "sort", "toSorted", "reverse", "toReversed", "concat", "with", "toSpliced", "splice"]);
const ONE_ITEM = new Set(["find", "findLast", "at", "pop", "shift"]);

function usesTypes(ex: ModuleExports): boolean {
  if (ex.types.size) return true;
  const params = [...ex.components.values(), ...ex.functions.values()].flatMap(c => c.params.map(p => p.type));
  return [...params, ...[...ex.functions.values()].map(f => f.returnType), ...[...ex.vars.values()].map(v => v.type)].some(t => t?.name);
}

function awaitInputs(e: Expr, out: Expr[], reactive: (name: string) => boolean): void {
  switch (e.k) {
    case "id":
      if (reactive(e.name)) out.push(e);
      return;
    case "member":
    case "index": {
      const root = sourceRoot(e);
      if (root && reactive(root) && !containsCall(e)) out.push(e);
      else {
        awaitInputs(e.object, out, reactive);
        if (e.k === "index") awaitInputs(e.index, out, reactive);
      }
      return;
    }
    case "call":
      if (e.callee.k === "member") awaitInputs(e.callee.object, out, reactive);
      else if (e.callee.k !== "id") awaitInputs(e.callee, out, reactive);
      for (const a of e.args) awaitInputs(a.value, out, reactive);
      return;
    case "new":
      for (const a of e.args) awaitInputs(a.value, out, reactive);
      return;
    case "unary":
      awaitInputs(e.arg, out, reactive);
      return;
    case "binary":
      awaitInputs(e.left, out, reactive);
      awaitInputs(e.right, out, reactive);
      return;
    case "cond":
      for (const part of [e.test, e.then, e.else]) awaitInputs(part, out, reactive);
      return;
    case "tpl":
      for (const part of e.parts) if (typeof part !== "string") awaitInputs(part, out, reactive);
      return;
    case "array":
      for (const item of e.items) awaitInputs(item.value, out, reactive);
      return;
    case "object":
      for (const p of e.props) awaitInputs(p.value, out, reactive);
      return;
    default:
      return;
  }
}

function containsCall(e: Expr): boolean {
  if (e.k === "call" || e.k === "new") return true;
  if (e.k === "member") return containsCall(e.object);
  return e.k === "index" && (containsCall(e.object) || containsCall(e.index));
}

const PROGRAM_GLOBALS = new Map([["print", "console.log"], ["args", "process.argv.slice(2)"], ["process", "process"], ["Buffer", "Buffer"]]);

const SIZE_ATTR_TAGS = new Set(["img", "video", "canvas", "iframe", "svg", "embed", "object", "source", "input", "rect", "image", "td", "th", "col", "table"]);
const DIRECTIVE_ATTRS = new Set(["model", "bind", "ref", "hide", "show", "html", "delay", "key", "..."]);
const PROP_ATTRS = new Set(["value", "checked", "selected", "indeterminate", "muted", "volume", "currentTime"]);

interface RenderCtx {
  scope: Scope;
  comp?: ComponentDecl;
  scopeClass?: string;
  slotsVar?: string;
  svg: boolean;
  rootHook?: (roots: string[]) => string;
}

class ModuleCompiler {
  private readonly css: string[] = [];
  private uid = 0;
  private interactive = false;
  private uses = new Set<string>();
  private readonly componentInfo: Record<string, InteractivityInfo> = {};
  private usesState = false;
  readonly diagnostics = new DiagnosticBag();
  private readonly moduleScope = new Scope(null, "module");
  private readonly importLines: string[] = [];
  /** Components of sinth:ui named like an element that this file did not import, although it imports others. */
  private readonly libraryNames = new Set<string>();
  private readonly exportsInfo: ModuleExports;
  private readonly fileHash: string;
  private readonly pageCssVars: [string, Expr][] = [];
  private reads: Reads = { atoms: new Set(), opaque: false };
  private mode: "setup" | "effect" | "code" = "setup";
  private facts: LocalFacts | null = null;
  private risky = 0;
  private inHandler = false;
  private readonly typed: boolean;
  private readonly callbackTypes = new WeakMap<Expr, (TypeRef | undefined)[]>();

  constructor(private readonly file: SinthFile, private readonly imports: ResolvedImport[], private readonly opts: CodegenOptions) {
    this.exportsInfo = collectExports(file);
    const sources = imports.flatMap(({ decl: d, exports: ex }) => (ex ? [{ named: d.named, namespace: d.namespace, all: d.sideEffect || (!d.named.length && !d.defaultName && !d.namespace), types: ex.types }] : []));
    linkTypes(file, sources);
    this.typed = file.types.length > 0 || file.typeRefs.length > 0 || imports.some(i => i.exports && usesTypes(i.exports));
    this.fileHash = hashString(file.id).slice(0, 6);
  }

  private id(prefix: string): string {
    return `$$${prefix}${++this.uid}`;
  }

  private fail(code: string, message: string, loc?: Loc, hint?: string): never {
    throw new SinthError(code, message, loc, hint);
  }

  private track(generate: () => string, mode: "effect" | "code" = "effect"): { js: string; reads: Reads; deps: string } {
    const outer = { reads: this.reads, mode: this.mode };
    const reads: Reads = { atoms: new Set(), opaque: false };
    this.reads = reads;
    this.mode = mode;
    try {
      const js = generate();
      return { js, reads, deps: depsJs(reads) };
    } finally {
      this.reads = outer.reads;
      this.mode = outer.mode;
    }
  }

  private body<R>(facts: LocalFacts | null, generate: () => R, inHandler = false): R {
    const outer = { facts: this.facts, mode: this.mode, inHandler: this.inHandler };
    this.facts = facts;
    this.mode = "code";
    this.inHandler = inHandler;
    try {
      return generate();
    } finally {
      this.facts = outer.facts;
      this.mode = outer.mode;
      this.inHandler = outer.inHandler;
    }
  }

  private effectExpr(e: Expr, scope: Scope): { js: string; reads: Reads; deps: string } {
    return this.track(() => this.expr(e, scope));
  }

  private cssVars(nodes: string, vars: [string, Expr][], scope: Scope): string {
    const { js, deps } = this.track(() => vars.map(([k, e]) => `${JSON.stringify(k)}: () => ${this.expr(e, scope)}`).join(", "));
    return nodes ? `$$.cssVars([${nodes}], { ${js} }${trailing(deps)});` : `$$.moduleVars({ ${js} }${trailing(deps)});`;
  }

  private varies(vars: [string, Expr][], scope: Scope): boolean {
    return vars.length > 0 && this.track(() => vars.map(([, e]) => this.expr(e, scope)).join()).deps !== "1";
  }

  compile(): ModuleOutput {
    const file = this.file;
    this.importLines.push(`import * as $$ from ${JSON.stringify(this.opts.runtime)};`);
    this.declareImports();
    for (const ext of file.externs) this.moduleScope.define(ext.name, { kind: "global", js: ext.name });
    for (const p of file.params ?? []) this.moduleScope.define(p, { kind: "const", js: p, type: T("str") });
    if (file.server) this.moduleScope.define("data", { kind: "const", js: "data", type: T("any") });
    for (const c of file.components) this.defineComponent(this.moduleScope, c.name, c.name, { name: c.name, params: c.params, customTag: c.customTag, slots: slotValues(c.body) }, `${file.path}#${c.name}`, c.loc);
    for (const f of file.functions) {
      this.moduleScope.define(f.name, { kind: "function", js: f.name, fn: functionSig(f), deps: `$$d_${f.name}`, loc: f.loc });
    }
    const scriptNames: string[] = [];
    for (const s of file.scripts) scriptNames.push(...analyzeScript(s.raw, s.loc, false).declared);
    for (const n of scriptNames) if (!this.moduleScope.has(n)) this.moduleScope.define(n, { kind: "global", js: n });
    if (file.scripts.length) this.interactive = true;

    const body: string[] = [];
    /** A changed start value changes the key, so hot reload does not bring the old value back. */
    const stateKeys = new Map<string, string>();
    for (const p of file.params ?? []) body.push(`const ${p} = $$.param(${JSON.stringify(p)});`);
    if (file.server) body.push(`const data = $$.data("data");`);
    const provided = file.provides[0] ?? file.injects[0];
    if (provided && !file.isPage) this.fail("E0205", "'provide' and 'inject' belong to a page or component", provided.loc, "Shared state for every page goes into a variable of this file instead");
    if (file.injects.length) this.fail("E0205", "A page has nothing above it to inject from", file.injects[0].loc, "Use 'provide' in the page and 'inject' in a component inside it");
    for (const v of file.vars) {
      this.checkDuplicate(this.moduleScope, v.name, v.loc);
      const code = this.genVarDecl(v, this.moduleScope, "module");
      stateKeys.set(v.name, JSON.stringify(`${v.name}:${hashString(code).slice(0, 6)}`));
      const known = this.opts.pageData?.get(v.name);
      body.push(known === undefined ? code : `const ${v.name} = ${known};`);
    }
    for (const s of file.scripts) body.push(s.raw.trim());
    for (const f of file.functions) body.push(this.genFunction(f, this.moduleScope, true));
    const base = this.interactive;
    for (const c of file.components) {
      this.interactive = false;
      this.uses = new Set();
      body.push(this.genComponent(c));
      this.componentInfo[c.name] = { interactive: this.interactive, uses: [...this.uses] };
    }
    // Page styles are compiled before render() so their reactive values (pageCssVars) get wired up there.
    let moduleBase = base;
    for (const s of file.styles) {
      this.interactive = false;
      this.pageCssVars.push(...Object.entries(this.addStyle(s, undefined, this.moduleScope, file.isPage ? "page" : "module")));
      if (this.interactive) moduleBase = true;
    }
    const changingStyles = this.varies(this.pageCssVars, this.moduleScope);
    if (changingStyles) moduleBase = true;
    this.interactive = changingStyles && file.isPage;
    this.uses = new Set();

    const stateVars = file.vars.filter(v => v.kind === "var");
    if (file.vars.length) {
      const accessors = file.vars.map(v => v.kind === "computed"
        ? `get ${v.name}() { return ${v.name}(); }`
        : v.kind === "const"
          ? `get ${v.name}() { return ${v.name}; }`
          : `get ${v.name}() { return ${v.name}; }, set ${v.name}($$v) { ${v.name} = $$v; }`);
      body.push(`export const $$vars = { ${accessors.join(", ")} };`);
    }

    if (!file.isPage && this.pageCssVars.length) body.push(this.cssVars("", this.pageCssVars, this.moduleScope));
    if (!file.isPage) for (const v of stateVars) if (v.persist) body.push(this.genPersist("persistModule", this.persistKey(v.name), v.name));
    if (file.isPage) {
      const ctx: RenderCtx = { scope: new Scope(this.moduleScope, "function"), svg: false };
      const renderBody: string[] = [];
      for (const v of stateVars) if (v.persist) renderBody.push(this.genPersist("persist", this.persistKey(v.name), v.name));
      renderBody.push(...this.genProvides(file.provides, ctx.scope));
      renderBody.push(...this.genLifecycle(file.lifecycle, file.watchers, ctx.scope));
      renderBody.push(this.genNodes(file.body, "$$root", ctx));
      body.push(`export function render($$root) {\n${indent(pruneUnused(renderBody.filter(Boolean).join("\n")))}\n}`);
      body.push(`export function state() { return { ${stateVars.map(v => `${stateKeys.get(v.name)}: ${v.name}`).join(", ")} }; }`);
      const restore = stateVars.map(v => `if (${stateKeys.get(v.name)} in $$s) ${v.name} = $$s[${stateKeys.get(v.name)}];`);
      body.push(`export function restore($$s) {${restore.length ? "\n" + indent(restore.join("\n")) + "\n" : " "}}`);
      if (stateVars.length || file.lifecycle.length || file.watchers.length) this.usesState = true;
      if (stateVars.some(v => v.persist) || file.lifecycle.length || file.watchers.length) this.interactive = true;
    } else if (file.body.length) {
      const first = file.body[0];
      this.diagnostics.warn("W0101", "Markup outside a component in a non-page file is ignored", first.loc, "Move the file into pages/ to make it a page, or wrap the markup in a component");
    }

    for (const c of file.components) {
      if (!c.customTag) continue;
      const params = c.params.map(p => `[${JSON.stringify(p.name)}, ${JSON.stringify(p.type ? plainTypeName(p.type) : "str")}]`).join(", ");
      body.push(`$$.defineElement(${JSON.stringify(c.customTag)}, ${c.name}, [${params}]);`);
      this.interactive = true;
    }

    const pageInfo: InteractivityInfo | undefined = file.isPage ? { interactive: this.interactive, uses: [...this.uses] } : undefined;
    if (file.components.some(c => c.customTag)) moduleBase = true;
    if (this.css.length) this.importLines.push(`import ${JSON.stringify("sinth-css:" + this.file.path)};`);
    const marked = [...this.importLines, "", ...body].join("\n") + "\n";
    const { js, map } = this.opts.sourcemap ? extractMap(marked, file.path, file.source) : { js: marked, map: undefined };
    const anyInteractive = moduleBase || !!pageInfo?.interactive || Object.values(this.componentInfo).some(i => i.interactive);
    return {
      js, map, css: this.css.join("\n\n"), exports: this.exportsInfo, interactive: anyInteractive, base: moduleBase,
      components: this.componentInfo, page: pageInfo, usesState: this.usesState, diagnostics: this.diagnostics,
    };
  }

  readonly keptImports: string[] = [];

  compileProgram(known?: Known): string {
    const { file } = this;
    this.importLines.push(`import * as $$ from ${JSON.stringify(this.opts.runtime)};`);
    this.declareImports();
    const imported = this.imports.flatMap(i => [i.decl.defaultName, i.decl.namespace, ...i.decl.named.map(s => s.alias), ...(i.kind === "sinth" && !i.decl.named.length && !i.decl.defaultName && !i.decl.namespace ? i.exports?.components.keys() ?? [] : [])]);
    const names = new Set([...file.functions, ...file.components].map(d => d.name));
    for (const s of file.program ?? []) if (s.k === "var") names.add(s.decl.name);
    if (known) for (const [name, binding] of known) if (!names.has(name) && !this.moduleScope.has(name)) this.moduleScope.define(name, binding);
    for (const [name, js] of PROGRAM_GLOBALS) if (!names.has(name) && !this.moduleScope.has(name)) this.moduleScope.define(name, { kind: "const", js });
    for (const c of file.components) this.defineComponent(this.moduleScope, c.name, c.name, { name: c.name, params: c.params, slots: slotValues(c.body) }, `${file.path}#${c.name}`, c.loc);
    const keep = (name: string, js = `$$known.${name}`): void => {
      const b = this.moduleScope.lookup(name);
      if (!known || !b) return;
      const binding = { ...b, js, loc: undefined };
      this.moduleScope.define(name, binding);
      known.set(name, binding);
    };
    if (known && this.imports.length) {
      const names = [...new Set(imported)].filter((n): n is string => !!n && this.moduleScope.has(n));
      this.keptImports.push(...this.importLines, `export const $$kept = { ${names.map(n => `get ${n}() { return ${this.moduleScope.lookup(n)?.js}; }`).join(", ")} };`);
      for (const n of names) keep(n);
    }
    for (const f of file.functions) {
      if (f.view) this.fail("E0614", `'${f.name}' returns markup, which a program cannot show`, f.loc, "Move it into a .sinth file of a site");
      this.checkDuplicate(this.moduleScope, f.name, f.loc);
      this.moduleScope.define(f.name, { kind: "function", js: f.name, fn: functionSig(f), loc: f.loc });
      keep(f.name);
    }
    const lines: string[] = [];
    const program = file.program ?? [];
    program.forEach((s, i) => {
      if (known && i === program.length - 1 && s.k === "expr") {
        lines.push(`return ${this.body(null, () => this.expr(s.expr, this.moduleScope))};`);
        return;
      }
      lines.push((known ? "" : mark(s.loc)) + this.body(null, () => this.stmt(s, this.moduleScope)));
      if (known && s.k === "var") {
        lines.push(`$$known.${s.decl.name} = ${s.decl.name};`);
        keep(s.decl.name, `$$known.${s.decl.name}${s.decl.kind === "computed" ? "()" : ""}`);
      }
    });
    const functions = file.functions.map(f => {
      const js = this.genFunction(f, this.moduleScope).replace(/^const \$\$d_.*\n/, "");
      return known ? `$$known.${f.name} = ${js};` : js;
    });
    const components = file.components.map(c => this.genComponent(c).replace(/^export /, ""));
    return [...(known ? [] : [...this.importLines, ""]), ...components, ...functions, ...lines].join("\n") + "\n";
  }

  private genPersist(fn: "persist" | "persistModule", key: string, name: string): string {
    return `$$.${fn}(${JSON.stringify(key)}, () => ${name}, $$v => { ${name} = $$v; }, $$c_${name});`;
  }

  private persistKey(name: string): string {
    return `${this.opts.persistPrefix}:${name}`;
  }

  private checkDuplicate(scope: Scope, name: string, loc: Loc): void {
    if (scope.has(name)) this.fail("E0202", `'${name}' is already declared in this scope`, loc);
  }

  private defineComponent(scope: Scope, name: string, js: string, sig: ComponentSig, ref: string, loc?: Loc): void {
    scope.define(name, { kind: "component", js, comp: sig, ref, loc });
  }

  private declareImports(): void {
    this.findLibraryNames();
    let n = 0;
    for (const imp of this.imports) {
      const d = imp.decl;
      const spec = JSON.stringify(imp.specifier);
      if (d.lazy && imp.kind !== "sinth") this.fail("E0613", "'import lazy' loads Sinth components", d.loc, `Load other modules when you need them: const module = await import(${JSON.stringify(d.source)})`);
      if (d.lazy && imp.exports && this.opts.lazy !== false) {
        this.declareLazy(d, imp.exports, imp.specifier);
        continue;
      }
      switch (imp.kind) {
        case "style":
          if (!/^(https?:)?\/\//.test(imp.specifier)) this.importLines.push(`import ${spec};`);
          break;
        case "script":
        case "font":
          if (d.namespace) this.moduleScope.define(d.namespace, { kind: "global", js: d.namespace });
          for (const s of d.named) this.moduleScope.define(s.alias, { kind: "global", js: s.alias });
          break;
        case "json": {
          const name = d.defaultName ?? d.namespace;
          const problem = d.type && misfit(imp.json, d.type);
          if (problem) this.fail("E0619", `${d.source} does not fit ${typeName(d.type as TypeRef)}: ${problem}`, d.loc, "Correct the data, or mark the field as optional with '?'");
          if (name) {
            this.importLines.push(`const ${name} = ${JSON.stringify(imp.json)};`);
            this.moduleScope.define(name, { kind: "const", js: name, type: d.type ?? jsonType(imp.json) });
          } else if (d.named.length) {
            const data = (imp.json ?? {}) as Record<string, unknown>;
            for (const s of d.named) {
              if (!(s.name in data)) this.fail("E0603", `'${s.name}' does not exist in ${d.source}`, s.loc);
              this.importLines.push(`const ${s.alias} = ${JSON.stringify(data[s.name])};`);
              this.moduleScope.define(s.alias, { kind: "const", js: s.alias });
            }
          }
          break;
        }
        case "module": {
          this.interactive = true;
          const parts: string[] = [];
          if (d.defaultName) parts.push(d.defaultName);
          if (d.namespace) parts.push(`* as ${d.namespace}`);
          if (d.named.length) parts.push(`{ ${d.named.map(s => (s.name === s.alias ? s.name : `${s.name} as ${s.alias}`)).join(", ")} }`);
          this.importLines.push(parts.length ? `import ${parts.join(", ")} from ${spec};` : `import ${spec};`);
          for (const name of [d.defaultName, d.namespace, ...d.named.map(s => s.alias)]) {
            if (name) this.moduleScope.define(name, { kind: "import", js: name });
          }
          break;
        }
        case "sinth": {
          const ex = imp.exports;
          if (!ex) break;
          const ns = `$$m${++n}`;
          this.importLines.push(`import * as ${ns} from ${spec};`);
          const bindAll = d.sideEffect || (!d.named.length && !d.defaultName && !d.namespace);
          const members = { source: d.source, specifier: imp.specifier, exports: ex };
          const bindName = (name: string, alias: string, loc: Loc): void => {
            this.moduleScope.define(alias, { ...this.exportBinding(ns, members, name, loc), loc });
          };
          if (bindAll) {
            for (const name of ex.components.keys()) bindName(name, name, d.loc);
          }
          if (d.defaultName) {
            if (!ex.defaultComponent) this.fail("E0604", `'${d.source}' has no default component`, d.loc, "Name the component like the file, or use: import { Name } from \"...\"");
            bindName(ex.defaultComponent, d.defaultName, d.loc);
          }
          if (d.namespace) {
            this.checkDuplicate(this.moduleScope, d.namespace, d.loc);
            if (d.namespace === "Html") this.fail("E0611", "'Html' is reserved for built-in elements like Html.Button", d.loc, `Use another name: import * as UI from "${d.source}"`);
            this.moduleScope.define(d.namespace, { kind: "namespace", js: ns, members });
          }
          for (const s of d.named) bindName(s.name, s.alias, s.loc);
          break;
        }
      }
    }
  }

  private declareLazy(d: ImportDecl, ex: ModuleExports, specifier: string): void {
    this.interactive = true;
    if (d.defaultName && !ex.defaultComponent) this.fail("E0604", `'${d.source}' has no default component`, d.loc, "Use: import lazy { Name } from \"...\"");
    const wanted = [...d.named, ...(d.defaultName ? [{ name: ex.defaultComponent as string, alias: d.defaultName, loc: d.loc }] : [])];
    for (const { name, alias, loc } of wanted) {
      const comp = ex.components.get(name);
      if (!comp) {
        const close = suggest(name, [...ex.components.keys()]);
        this.fail("E0613", ex.functions.has(name) || ex.vars.has(name) || ex.types.has(name) ? `'${name}' is not a component, so it cannot be loaded later` : `'${d.source}' has no component named '${name}'`, loc, close ? `Did you mean '${close}'?` : "Import functions, variables and types without 'lazy'");
      }
      const js = `$$z_${alias}`;
      this.importLines.push(`const ${js} = $$.lazy(() => import(${JSON.stringify(specifier)}), ${JSON.stringify(name)});`);
      this.moduleScope.define(alias, { kind: "component", js, comp, ref: `${specifier}#${name}`, loc, lazy: true });
    }
  }

  private findLibraryNames(): void {
    const library = this.imports.filter(i => i.decl.source === "sinth:ui" && i.exports);
    const named = new Set(library.flatMap(i => i.decl.named.map(s => s.name)));
    const components = library[0]?.exports?.components;
    if (!components || library.some(i => i.decl.namespace) || ![...named].some(n => components.has(n))) return;
    for (const name of components.keys()) if (ELEMENTS[name] && !named.has(name)) this.libraryNames.add(name);
  }

  private hintLibraryName(node: ElementNode): void {
    if (node.builtin || !this.libraryNames.delete(node.name)) return;
    this.diagnostics.hint("W0311", `${node.name} is the plain HTML element here, not the component from sinth:ui`, node.loc, `Add ${node.name} to the import from "sinth:ui", or write Html.${node.name} to keep the plain element`);
  }

  /** The binding of one export of a Sinth module that is imported as `ns` in the generated code. */
  private exportBinding(ns: string, members: NonNullable<Binding["members"]>, name: string, loc: Loc, prefix = ""): Binding {
    const { source, specifier, exports: ex } = members;
    const comp = ex.components.get(name);
    if (comp) return { kind: "component", js: `${ns}.${name}`, comp, ref: `${specifier}#${name}` };
    const fn = ex.functions.get(name);
    if (fn) return { kind: "function", js: `${ns}.${name}`, fn, deps: `${ns}.$$d_${name}` };
    const v = ex.vars.get(name);
    if (!v && ex.types.has(name)) return { kind: "type", js: name };
    if (v) {
      const binding = { js: `${ns}.$$vars.${name}`, type: v.type, foreign: v.foreign, collection: v.collection };
      if (v.kind === "var") return { ...binding, kind: "state", source: `${ns}.$$c_${name}` };
      return { ...binding, kind: v.kind, arrow: v.arrow, deps: v.kind === "computed" || v.arrow ? `${ns}.$$d_${name}` : undefined };
    }
    if (ex.hidden?.has(name)) this.fail("E0602", `'${name}' is private to '${source}'`, loc, source.startsWith("sinth:") ? "It is an internal part of the library and can change at any time" : `Remove 'private' in front of it to use it in other files`);
    const all = [...ex.components.keys(), ...ex.functions.keys(), ...ex.vars.keys(), ...ex.types.keys()];
    const s = suggest(name, all);
    return this.fail("E0602", `'${source}' has no export named '${name}'`, loc, s ? `Did you mean '${prefix}${s}'?` : all.length ? `Available: ${all.join(", ")}` : undefined);
  }

  private resolveNamespaced(name: string, loc: Loc): Binding | undefined {
    const [ns, member, ...rest] = name.split(".");
    const b = this.moduleScope.lookup(ns);
    if (b?.kind !== "namespace" || !b.members || !member || rest.length) return undefined;
    return this.exportBinding(b.js, b.members, member, loc, ns + ".");
  }

  /** The export behind `UI.name`, when `UI` is a namespace import of a Sinth module. */
  private namespaceMember(e: Expr, scope: Scope): Binding | undefined {
    if (e.k !== "member" || e.object.k !== "id") return undefined;
    const b = scope.lookup(e.object.name);
    if (b?.kind !== "namespace" || !b.members) return undefined;
    return this.exportBinding(b.js, b.members, e.prop, e.loc, e.object.name + ".");
  }

  private namespaceAsValue(name: string, loc: Loc): never {
    this.fail("E0610", `'${name}' is a namespace, not a value`, loc, `Use one of its exports, like ${name}.Name, so that only what you use is built in`);
  }

  private isForeign(init: Expr | undefined, scope: Scope): boolean {
    const root = init && sourceRoot(init);
    const b = root ? scope.lookup(root) : undefined;
    return !!b && (b.kind === "import" || b.kind === "global" || !!b.foreign);
  }

  private genVarDecl(v: VarDecl, scope: Scope, level: Level): string {
    const type = v.type ?? (v.init ? this.inferType(v.init, scope) : undefined);
    if (v.type?.base === "int") {
      this.diagnostics.warn("W0201", "'int' is deprecated; use 'num'", v.loc);
    }
    if (v.type && v.init) this.checkAssignable(v.type, v.init, scope, v.loc, `'${v.name}'`);
    const shared = level !== "function";
    const exported = level === "module" ? "export " : "";
    const thunk = `$$d_${v.name}`;
    const isArrow = v.kind === "const" && v.init?.k === "arrow";
    const binding: Binding = {
      kind: v.kind === "const" ? "const" : v.kind === "computed" ? "computed" : level === "module" ? "state" : "local",
      js: v.kind === "computed" ? `${v.name}()` : v.name,
      type,
    };
    if (shared) {
      if (v.kind === "var") binding.source = `$$c_${v.name}`;
      else if (v.kind === "computed" || isArrow) binding.deps = thunk;
      if (v.kind !== "computed" && !isArrow) binding.foreign = this.isForeign(v.init, scope);
    } else {
      binding.owned = !!this.facts?.owned.has(v.name);
      binding.captured = this.facts ? this.facts.captured.has(v.name) : true;
    }
    if (isArrow) binding.arrow = true;
    if (v.kind === "const" && isFormatter(v.init)) binding.formatter = true;
    if (v.kind !== "computed" && isCollection(v.init)) binding.collection = true;
    const outer = scope.lookup(v.name);
    if (!readsNow(v.init, v.name)) {
      // A function inside the value may use the name, such as a timer that clears itself.
      if (v.init && mentions(v.init, "arrow")) scope.define(v.name, binding);
    } else if (outer && (outer.js === v.name || outer.js === `${v.name}()`)) {
      this.fail("E0204", `'${v.name}' is used before it has a value`, v.loc, `Inside its own declaration, the name already means the new variable. Give the new one another name`);
    }
    if (v.kind === "computed") {
      if (!shared) {
        const init = v.init ? this.expr(v.init, scope) : defaultFor(v.type);
        scope.define(v.name, binding);
        return `const ${v.name} = () => ${init};`;
      }
      const { js, deps } = this.track(() => (v.init ? this.expr(v.init, scope) : defaultFor(v.type)));
      scope.define(v.name, binding);
      return `${exported}const ${thunk} = () => ${deps};\nconst ${v.name} = ${deps === "0" ? `() => ${js}` : `$$.computed(() => ${js}, ${thunk})`};`;
    }
    if (isArrow && shared && v.init) {
      const { js, deps } = this.track(() => this.expr(v.init as Expr, scope), "code");
      return `${exported}const ${thunk} = () => ${deps};\nconst ${v.name} = ${js};`;
    }
    let init = v.init ? this.expr(v.init, scope) : defaultFor(v.type);
    if (!shared && v.init && this.facts?.mutated.has(v.name) && this.mayAliasComputed(v.init, scope)) init = `$$.fresh(() => ${init})`;
    if (v.kind === "const") {
      scope.define(v.name, binding);
      return `const ${v.name} = ${init};`;
    }
    if (v.persist) {
      if (level !== "module" && !scope.inComponent()) this.fail("E0210", "'persist' is only allowed on page or component variables", v.loc);
      init = `$$.persisted(${JSON.stringify(this.persistKey(v.name))}, ${init})`;
      this.interactive = true;
    }
    scope.define(v.name, binding);
    return `${shared ? `${exported}const $$c_${v.name} = /* @__PURE__ */ $$.src();\n` : ""}let ${v.name} = ${init};`;
  }

  private mayAliasComputed(e: Expr, scope: Scope): boolean {
    switch (e.k) {
      case "id": {
        const kind = scope.lookup(e.name)?.kind;
        return kind === "computed" || kind === "param";
      }
      case "member":
        return this.namespaceMember(e, scope)?.kind === "computed" || this.mayAliasComputed(e.object, scope);
      case "index":
        return this.mayAliasComputed(e.object, scope);
      case "cond":
        return this.mayAliasComputed(e.then, scope) || this.mayAliasComputed(e.else, scope);
      case "binary":
        return this.mayAliasComputed(e.left, scope) || this.mayAliasComputed(e.right, scope);
      default:
        return false;
    }
  }

  private genFunction(f: FunctionDecl, parent: Scope, exported = false): string {
    const scope = new Scope(parent, "function");
    const prefix = exported ? "export " : "";
    if (f.view) {
      const view = f.view;
      return this.body(null, () => {
        const params = this.genParams(f.params, scope);
        const ctx: RenderCtx = { scope, svg: false, scopeClass: undefined };
        const locals = f.body.map(s => this.stmt(s, scope)).join("\n");
        this.mode = "setup";
        const nodes = this.genNodes(view, "$$parent", ctx);
        return `${prefix}function ${f.name}($$parent${params ? ", " + params : ""}) {\n${indent([locals, nodes].filter(Boolean).join("\n"))}\n}`;
      });
    }
    const { js, deps } = this.track(() => this.body(localFacts(f.params, f.body), () => {
      const params = this.genParams(f.params, scope);
      const body = this.stmts(f.body, scope, f.returnType);
      return `${prefix}${f.async || containsAwait(f.body) ? "async " : ""}function ${f.name}(${params}) {\n${indent(body)}\n}`;
    }), "code");
    return `${prefix}const $$d_${f.name} = () => ${deps};\n${js}`;
  }

  private genParams(params: Param[], scope: Scope, types: (TypeRef | undefined)[] = []): string {
    return params.map((p, i) => {
      scope.define(p.name, { kind: "local", js: p.name, type: p.type ?? types[i], captured: this.facts ? this.facts.captured.has(p.name) : true });
      if (p.rest) return `...${p.name}`;
      this.checkDefault(p, scope);
      return p.defaultValue ? `${p.name} = ${this.expr(p.defaultValue, scope)}` : p.name;
    }).join(", ");
  }

  private genComponent(c: ComponentDecl): string {
    const scope = new Scope(this.moduleScope, "component");
    const scopeClass = `s-${hashString(`${this.file.id}#${c.name}`).slice(0, 7)}`;
    for (const p of c.params) {
      this.checkDuplicate(scope, p.name, p.loc);
      scope.define(p.name, { kind: "param", js: `$$p.${p.name}`, type: p.type, defaultValue: p.defaultValue, bindable: p.bindable, prop: p.name });
      if (p.defaultValue && mentions(p.defaultValue, "id")) (scope.lookup(p.name) as Binding).fallback = { js: `$$v_${p.name}`, deps: `$$d_${p.name}`, used: false };
    }
    for (const f of c.functions) {
      scope.define(f.name, { kind: "function", js: f.name, fn: functionSig(f), deps: `$$d_${f.name}` });
    }
    const lines: string[] = [];
    for (const i of c.injects) lines.push(this.genInject(i, scope));
    for (const v of c.vars) {
      this.checkDuplicate(scope, v.name, v.loc);
      lines.push(this.genVarDecl(v, scope, "component"));
      if (v.persist) lines.push(this.genPersist("persist", this.persistKey(c.name + "." + v.name), v.name));
    }
    for (const s of c.scripts) {
      const info = analyzeScript(s.raw, s.loc, true);
      if (info.hasImports) this.fail("E0501", "Component script blocks cannot contain 'import' statements", s.loc, "Use a top-level 'import' in the .sinth file instead");
      for (const n of info.declared) if (!scope.has(n)) scope.define(n, { kind: "local", js: n, foreign: true });
      this.interactive = true;
    }
    for (const f of c.functions) lines.push(this.genFunction(f, scope));
    for (const s of c.scripts) lines.push(s.raw.trim());
    lines.push(...this.genProvides(c.provides, scope));
    if (c.lifecycle.length || c.watchers.length) this.interactive = true;
    lines.push(...this.genLifecycle(c.lifecycle, c.watchers, scope));

    const styleVars: Record<string, Expr> = {};
    const rootVars: Record<string, Expr> = {};
    for (const s of c.styles) Object.assign(s.global ? rootVars : styleVars, this.addStyle(s, s.global ? undefined : scopeClass, scope, c.name));

    const rootEntries = Object.entries(rootVars);
    if (rootEntries.length) lines.push(this.cssVars("document.documentElement", rootEntries, scope));
    if (this.varies(rootEntries, scope)) this.interactive = true;
    const varEntries = Object.entries(styleVars);
    const rootHook = (roots: string[]): string => {
      const out: string[] = [];
      if (roots[0]) out.push(`if ($$a) $$a(${roots[0]});`);
      const present = roots.filter(Boolean);
      if (varEntries.length && present.length) {
        out.push(this.cssVars(present.join(", "), varEntries, scope));
      }
      return out.join("\n");
    };
    const ctx: RenderCtx = { scope, comp: c, scopeClass, slotsVar: "$$s", svg: false, rootHook };
    const roots: string[] = [];
    lines.push(this.genNodes(c.body, "$$parent", ctx, roots));
    lines.push(rootHook(roots));
    lines.unshift(...this.genDefaults(c.params, scope));
    return `export function ${c.name}($$parent, $$p, $$s, $$a) {\n${indent(pruneUnused(lines.filter(Boolean).join("\n")))}\n}`;
  }

  private checkDefault(p: Param, scope: Scope): void {
    const value = p.defaultValue;
    if (!p.type || !value || (value.k === "lit" && value.value === null)) return;
    try {
      this.checkAssignable(p.type, value, scope, value.loc, `'${p.name}'`);
    } catch (err) {
      if (!(err instanceof SinthError) || p.type.name) throw err;
      this.diagnostics.warn("W0403", `The default of '${p.name}' does not fit its type ${typeName(p.type)}`, value.loc, err.diagnostic.hint);
    }
  }

  private genDefaults(params: Param[], scope: Scope): string[] {
    const accessors = params.map(p => {
      if (!p.defaultValue) return [];
      const value = p.defaultValue;
      this.checkDefault(p, scope);
      const { js, deps } = this.track(() => this.expr(value, scope), mentions(value, "arrow") ? "code" : "effect");
      const b = scope.lookup(p.name) as Binding;
      return [b, [`const $$d_${p.name} = () => ${deps};`, `const $$v_${p.name} = () => (${b.js} === undefined ? ${js} : ${b.js});`]] as const;
    });
    return accessors.flatMap(([b, code]) => (b?.fallback?.used ? code : []));
  }

  private genInject(i: Inject, scope: Scope): string {
    this.checkDuplicate(scope, i.name, i.loc);
    if (i.type && i.fallback) this.checkAssignable(i.type, i.fallback, scope, i.loc, `'${i.name}'`);
    const fallback = i.fallback ? this.effectExpr(i.fallback, scope) : i.type?.nullable ? { js: "null", deps: "1" } : undefined;
    const js = `$$i_${i.name}`;
    scope.define(i.name, { kind: "computed", js: `${js}.get()`, type: i.type, deps: `${js}.deps`, loc: i.loc });
    return `const ${js} = $$.inject(${JSON.stringify(i.name)}${fallback ? `, () => ${fallback.js}, ${fallback.deps}` : ""});`;
  }

  private genProvides(provides: Provide[], scope: Scope): string[] {
    const names = new Set<string>();
    return provides.map(p => {
      if (names.has(p.name)) this.fail("E0202", `'${p.name}' is provided twice here`, p.loc);
      names.add(p.name);
      const { js, deps } = this.effectExpr(p.value, scope);
      return `$$.provide(${JSON.stringify(p.name)}, () => ${js}${trailing(deps)});`;
    });
  }

  private genLifecycle(lifecycle: ComponentDecl["lifecycle"], watchers: ComponentDecl["watchers"], scope: Scope): string[] {
    const out: string[] = [];
    for (const l of lifecycle) {
      const inner = new Scope(scope, "function");
      const body = this.body(localFacts([], l.body), () => this.stmts(l.body, inner), true);
      const asyncKw = containsAwait(l.body) ? "async " : "";
      out.push(l.kind === "mount" ? `$$.onMount(${asyncKw}() => {\n${indent(body)}\n});` : `$$.onDestroy(() => {\n${indent(body)}\n});`);
    }
    for (const w of watchers) {
      const inner = new Scope(scope, "function");
      inner.define("value", { kind: "local", js: "value" });
      inner.define("previous", { kind: "local", js: "previous" });
      const asyncKw = containsAwait(w.body) ? "async " : "";
      const { js, deps } = this.effectExpr(w.expr, scope);
      const body = this.body(localFacts([], w.body), () => this.stmts(w.body, inner), true);
      out.push(`$$.watch(() => ${js}, ${asyncKw}(value, previous) => {\n${indent(body)}\n}${trailing(deps)});`);
    }
    return out;
  }

  private addStyle(s: SinthFile["styles"][number], scopeClass: string | undefined, scope: Scope, label: string): Record<string, Expr> {
    const reactiveNames = new Set(scope.all().filter(n => {
      const b = scope.lookup(n);
      return b && (b.kind === "param" || b.kind === "state" || b.kind === "computed" || b.kind === "local" || b.kind === "const");
    }));
    const varPrefix = `--sv-${hashString(this.file.id + label).slice(0, 5)}-`;
    const result = compileStyle(s.raw, s.lang, { scope: scopeClass, reactiveNames, varPrefix, loc: s.loc, sinthSyntax: s.lang === "sinth" }, this.opts.scss);
    if (result.css.trim()) this.css.push(`/* ${label} */\n${result.css}`);
    const vars: Record<string, Expr> = {};
    for (const e of result.expressions) {
      const sub = parseInlineExpr(e.source, { file: s.loc.file, line: e.line, col: 1 });
      this.expr(sub, scope);
      vars[e.cssVar] = sub;
    }
    return vars;
  }

  private genNodes(nodes: Node[], parent: string, ctx: RenderCtx, roots?: string[]): string {
    const out: string[] = [];
    if (this.pageCssVars.length && parent === "$$root") {
      out.push(this.cssVars("document.documentElement", this.pageCssVars, ctx.scope));
    }
    for (const node of nodes) {
      const code = this.genNode(node, parent, ctx, roots);
      if (code) out.push(this.opts.sourcemap ? mark(node.loc) + code : code);
    }
    return out.filter(Boolean).join("\n");
  }

  private genNode(node: Node, parent: string, ctx: RenderCtx, roots?: string[]): string {
    switch (node.k) {
      case "text":
        return this.genText(node.expr, parent, ctx);
      case "element": {
        const value = bareValueRef(node, n => { const b = n.includes(".") ? this.resolveNamespaced(n, node.loc) : ctx.scope.lookup(n); return !!b && b.kind !== "component"; });
        return value ? this.genText(value, parent, ctx) : this.genElement(node, parent, ctx, roots);
      }
      case "if":
        return this.genIf(node, parent, ctx, !!roots);
      case "for":
        return this.genFor(node, parent, ctx, !!roots);
      case "try":
        return this.genTry(node, parent, ctx, !!roots);
      case "await":
        return this.genAwait(node, parent, ctx, !!roots);
      case "slot": {
        if (!ctx.slotsVar) this.fail("E0310", "'$slot' can only be used inside a component", node.loc);
        const fb = node.fallback.length ? `, ($$f) => {\n${indent(this.genNodes(node.fallback, "$$f", ctx))}\n}` : "";
        const given = (node.values ?? []).map(v => ({ name: JSON.stringify(v.name), ...this.givenValue(v.value, ctx.scope) }));
        const values = given.length ? `${fb ? "" : ", undefined"}, { ${given.map(v => `get ${v.name}() { return ${v.js}; }`).join(", ")}, $$d: { ${given.map(v => `${v.name}: ${v.deps}`).join(", ")} } }` : "";
        return `$$.slot(${parent}, ${ctx.slotsVar}, ${JSON.stringify(node.name)}${fb}${values});`;
      }
      case "stmt":
            return this.stmt(node.stmt, ctx.scope);
      case "var":
        this.checkDuplicate(ctx.scope, node.decl.name, node.loc);
        return this.genVarDecl(node.decl, ctx.scope, "markup");
    }
  }

  /** A declared function used where its value would become text: myFunction instead of myFunction(). */
  private rejectFunctionAsText(expr: Expr, scope: Scope): void {
    const b = this.calleeBinding(expr, scope);
    if (b?.kind !== "function" || !b.fn) return;
    const name = expr.k === "member" && expr.object.k === "id" ? `${expr.object.name}.${expr.prop}` : b.fn.name;
    const params = b.fn.params.filter(p => !p.optional && !p.rest && !p.defaultValue).map(p => p.name).join(", ");
    this.fail("E0372", b.fn.ui
      ? `'${name}' is a UI function; call it to show its markup`
      : `'${name}' is a function, so it has no text to show`, expr.loc, `Call it: ${name}(${params})`);
  }

  private genText(expr: Expr, parent: string, ctx: RenderCtx): string {
    this.rejectFunctionAsText(expr, ctx.scope);
    if (expr.k === "lit") return expr.value === null ? "" : `${parent}.append(${JSON.stringify(String(expr.value))});`;
    if (expr.k === "call") {
      const b = this.calleeBinding(expr.callee, ctx.scope);
      if (b?.fn?.ui) return this.genUiCall(expr, b, parent, ctx);
    }
    const { js, deps } = this.effectExpr(expr, ctx.scope);
    if (this.isConstantExpr(expr, ctx.scope)) return `${parent}.append($$.toText(${js}));`;
    return `$$.text(${parent}, () => ${js}${trailing(deps)});`;
  }

  private genUiCall(expr: Extract<Expr, { k: "call" }>, b: Binding, parent: string, ctx: RenderCtx): string {
    const fn = b.fn as FunctionSig;
    const args = this.genCallArgs(expr.args, fn, ctx.scope, expr.loc);
    return `${b.js}(${parent}${args ? ", " + args : ""});`;
  }

  private isConstantExpr(expr: Expr, scope: Scope): boolean {
    switch (expr.k) {
      case "lit": return true;
      case "id": {
        const b = scope.lookup(expr.name);
        return b?.kind === "const" && !b.js.includes(".");
      }
      case "binary": return this.isConstantExpr(expr.left, scope) && this.isConstantExpr(expr.right, scope);
      case "unary": return expr.op !== "await" && expr.op !== "delete" && this.isConstantExpr(expr.arg, scope);
      case "tpl": return expr.parts.every(p => typeof p === "string" || this.isConstantExpr(p, scope));
      case "cond": return this.isConstantExpr(expr.test, scope) && this.isConstantExpr(expr.then, scope) && this.isConstantExpr(expr.else, scope);
      default: return false;
    }
  }

  private isStaticNode(node: Node, ctx: RenderCtx): boolean {
    if (node.k === "text") return node.expr.k === "lit";
    if (node.k !== "element") return false;
    if (SPECIAL_ELEMENTS.has(node.name)) return false;
    if (!ELEMENTS[node.name] || (!node.builtin && ctx.scope.lookup(node.name)?.kind === "component" && ctx.comp?.name !== node.name)) return false;
    if (node.slots.length) return false;
    for (const a of node.attrs) {
      if (a.handler || a.name === "..." || a.name === "model" || a.name === "bind" || a.name === "ref" || a.name === "hide" || a.name === "show" || a.name === "html" || a.name === "delay") return false;
      if (a.value && !(a.value.k === "lit" || (a.name === "style" && isLiteralObject(a.value)))) return false;
      if (a.name === "level" && a.value && a.value.k !== "lit") return false;
    }
    return node.children.every(c => this.isStaticNode(c, ctx));
  }

  /**
   * Void elements (Input, Img, ...) cannot have children. Static markup used to drop them silently,
   * so there it stays a warning to keep existing builds working; dynamic elements were always an error.
   */
  private checkVoidChildren(node: ElementNode, ctx: RenderCtx, strict: boolean): void {
    if (!node.children.length || !VOID_TAGS.has(this.elementShape(node, ctx).tag)) return;
    const message = `${node.name} is a void element and cannot have children`;
    const hint = node.name === "Input" || node.name === "Checkbox" || node.name === "Radio" ? "Put the text in a Label next to it, e.g. Label { Checkbox(model: done) \" Done\" }" : undefined;
    if (strict) this.fail("E0331", message, node.loc, hint);
    this.diagnostics.warn("W0331", message + " (they are ignored)", node.loc, hint);
  }

  private staticHtml(node: Node, ctx: RenderCtx): string {
    if (node.k === "text") return node.expr.k === "lit" && node.expr.value !== null ? escapeHtml(String(node.expr.value)) : "";
    if (node.k !== "element") return "";
    this.hintLibraryName(node);
    this.checkVoidChildren(node, ctx, false);
    const { tag, attrs } = this.elementShape(node, ctx);
    const attrStr = Object.entries(attrs).map(([k, v]) => (v === "" && BOOLEAN_ATTRS.has(k) ? ` ${k}` : ` ${k}="${escapeAttr(v)}"`)).join("");
    if (VOID_TAGS.has(tag)) return `<${tag}${attrStr}>`;
    return `<${tag}${attrStr}>${node.children.map(c => this.staticHtml(c, ctx)).join("")}</${tag}>`;
  }

  private headingTag(node: ElementNode): string {
    const level = node.attrs.find(a => a.name === "level");
    if (!level || !level.value) return ELEMENTS[node.name]?.tag ?? "h1";
    if (level.value.k !== "lit") return "h2";
    if (typeof level.value.value !== "number") this.fail("E0320", "Heading 'level' must be a number from 1 to 6", level.loc);
    const n = level.value.value;
    if (!Number.isInteger(n) || n < 1 || n > 6) this.fail("E0320", `Heading level must be between 1 and 6, got ${n}`, level.loc);
    return `h${n}`;
  }

  private elementShape(node: ElementNode, ctx: RenderCtx): { tag: string; attrs: Record<string, string>; svg: boolean } {
    const info = ELEMENTS[node.name];
    const tag = node.name === "Heading" ? this.headingTag(node) : info.tag;
    const attrs: Record<string, string> = { ...(info.attrs ?? {}) };
    const classes: string[] = [];
    if (info.className) classes.push(info.className);
    if (ctx.scopeClass) classes.push(ctx.scopeClass);
    const styles: string[] = [];
    for (const a of node.attrs) {
      if (a.name === "level" && node.name === "Heading") continue;
      if (a.handler || DIRECTIVE_ATTRS.has(a.name)) continue;
      if (/^on[a-z]+$/.test(a.name)) {
        this.fail("E0334", `Inline event attribute '${a.name}' is not allowed`, a.loc, `Use '${"on" + a.name[2].toUpperCase() + a.name.slice(3)}: ...' with a Sinth handler instead`);
      }
      if (a.value === null) {
        attrs[attrNameToHtml(a.name)] = attrText(attrNameToHtml(a.name), true) ?? "";
        continue;
      }
      if (a.name === "class" && a.value.k === "lit") {
        if (a.value.value) classes.push(String(a.value.value));
        continue;
      }
      if (a.name === "style" && isLiteralObject(a.value)) {
        styles.push(literalObjectToCss(a.value));
        continue;
      }
      if (a.value.k !== "lit") continue;
      if (this.isStyleProp(a.name, tag)) {
        if (a.value.value !== null && a.value.value !== false) styles.push(`${kebabCss(a.name)}: ${a.value.value}`);
        continue;
      }
      const v = attrText(attrNameToHtml(a.name), a.value.value);
      if (v !== null) attrs[attrNameToHtml(a.name)] = v;
    }
    if (classes.length) attrs.class = classes.join(" ");
    if (styles.length) attrs.style = [attrs.style, ...styles].filter(Boolean).join("; ");
    return { tag, attrs, svg: !!info.svg };
  }

  private isStyleProp(name: string, tag: string): boolean {
    if (!INLINE_STYLE_PROPS.has(name)) return false;
    if ((name === "width" || name === "height") && SIZE_ATTR_TAGS.has(tag)) return false;
    return true;
  }

  private genElement(node: ElementNode, parent: string, ctx: RenderCtx, roots?: string[]): string {
    const binding = node.builtin ? undefined : node.name.includes(".") ? this.resolveNamespaced(node.name, node.loc) : ctx.scope.lookup(node.name);
    const selfWrapsBuiltin = ctx.comp?.name === node.name && !!ELEMENTS[node.name];
    if (binding?.kind === "component" && binding.comp && !selfWrapsBuiltin) return this.genComponentUse(node, binding, parent, ctx, roots);
    if (node.name === "Fragment") return this.genNodes(node.children, parent, ctx);
    if (node.name === "Portal") return this.genPortal(node, parent, ctx);
    if (node.name === "RawHTML" || node.name === "Html") return this.genRawHtml(node, parent, ctx);
    const info = ELEMENTS[node.name];
    if (!info && node.builtin) this.fail("E0303", `'Html.${node.name}' is not a built-in element`, node.loc, "Html. only prefixes built-in elements, like Html.Button or Html.Input");
    if (!info) {
      const candidates = [...Object.keys(ELEMENTS), ...ctx.scope.all().filter(n => /^[A-Z]/.test(n))];
      const s = suggest(node.name, candidates);
      const [ns, member] = node.name.split(".");
      if (member) {
        this.fail("E0301", `Unknown component '${node.name}'`, node.loc, ctx.scope.lookup(ns) ? `Components of a namespace are used as ${ns}.Name` : `Import the namespace first: import * as ${ns} from "sinth:ui"`);
      }
      this.fail("E0301", `Unknown component '${node.name}'`, node.loc, s ? `Did you mean '${s}'?` : "Import it, e.g. import { " + node.name + " } from \"./components/" + node.name + ".sinth\"");
    }
    this.hintLibraryName(node);
    if (node.takes) this.fail("E0317", `'${node.name}' is an element and gives no values`, node.takes[0].loc, "'with' takes values from a component that writes $slot(name: value)");
    if (node.slots.length) this.fail("E0311", "slot(...) fills can only be used inside components that declare $slot", node.slots[0].loc);
    if (!this.isStaticNode(node, ctx)) this.checkVoidChildren(node, ctx, true);

    if (this.isStaticNode(node, ctx)) {
      const html = this.staticHtml(node, ctx);
      if (roots) {
        const v = this.id("e");
        roots.push(v);
        return `const ${v} = $$.tpl(${JSON.stringify(html)}${info.svg ? ", true" : ""}).firstChild;\n${parent}.appendChild(${v});`;
      }
      return `${parent}.appendChild($$.tpl(${JSON.stringify(html)}${info.svg || ctx.svg ? ", true" : ""}));`;
    }

    const { tag, attrs } = this.elementShape(node, ctx);
    const v = this.id("e");
    roots?.push(v);
    const lines: string[] = [];
    const isSvg = !!info.svg || ctx.svg;
    const levelAttr = node.name === "Heading" ? node.attrs.find(a => a.name === "level" && a.value && a.value.k !== "lit") : undefined;
    // A level from a variable or parameter is read when the heading is created (h1 to h6, h2 when invalid).
    const tagExpr = levelAttr?.value ? `"h" + $$.headingLevel(${this.expr(levelAttr.value, ctx.scope)})` : JSON.stringify(tag);
    lines.push(`const ${v} = ${isSvg ? `$$.svg(${JSON.stringify(tag)})` : `$$.el(${tagExpr})`};`);
    for (const [k, val] of Object.entries(attrs)) lines.push(`${v}.setAttribute(${JSON.stringify(k)}, ${JSON.stringify(val)});`);
    const dynamic = this.genDynamicAttrs(node, v, tag, ctx);
    // A <select>'s value can only be set once its options exist, so it is bound after the children.
    const afterChildren = tag === "select" ? dynamic.filter(l => l.startsWith("$$.picked(") || l.startsWith(`$$.prop(${v}, "value"`)) : [];
    lines.push(...dynamic.filter(l => !afterChildren.includes(l)));
    const childCtx: RenderCtx = { ...ctx, svg: isSvg && tag !== "foreignObject" };
    const htmlAttr = node.attrs.find(a => a.name === "html");
    if (htmlAttr && node.children.length) this.fail("E0330", "An element with 'html' cannot also have children", htmlAttr.loc);
    if (node.children.length) lines.push(this.genNodes(node.children, v, childCtx));
    lines.push(...afterChildren);
    lines.push(`${parent}.appendChild(${v});`);
    return lines.filter(Boolean).join("\n");
  }

  private genRawHtml(node: ElementNode, parent: string, ctx: RenderCtx): string {
    const content = node.attrs.find(a => a.name === "content" || a.name === "html");
    if (!content?.value) this.fail("E0332", `${node.name} requires a 'content' attribute`, node.loc);
    if (content.value.k !== "lit") {
      this.diagnostics.warn("W0301", `${node.name} renders dynamic content as unescaped HTML. Only use it with trusted content`, content.loc);
    }
    const { js, deps } = this.effectExpr(content.value, ctx.scope);
    return `$$.html(${parent}, () => ${js}${trailing(deps)});`;
  }

  private genDynamicAttrs(node: ElementNode, v: string, tag: string, ctx: RenderCtx): string[] {
    const lines: string[] = [];
    const scope = ctx.scope;
    const focus = node.attrs.find(a => a.name === "autofocus" && !a.handler);
    if (focus && (focus.value === null || (focus.value.k === "lit" && focus.value.value === true))) lines.push(`$$.autofocus(${v});`);
    for (const a of node.attrs) {
      if (a.name === "level" && node.name === "Heading") continue;
      if (a.handler) {
        this.interactive = true;
        if (!KNOWN_EVENT_SET.has(a.name.toLowerCase())) {
          const s = suggest(a.name, KNOWN_EVENTS);
          if (s) this.diagnostics.warn("W0302", `Unknown event '${a.name}'`, a.loc, `Did you mean '${s}'? Other names listen for custom events`);
        }
        lines.push(`$$.on(${v}, ${JSON.stringify(eventName(a.name))}, ${this.genHandler(a, scope)}${a.modifiers.length ? `, $$.only(${JSON.stringify(a.modifiers)})` : ""});`);
        continue;
      }
      if (a.name === "...") this.fail("E0333", "Spread attributes are only supported on components", a.loc);
      if (a.value === null) continue;
      const val = a.value;
      switch (a.name) {
        case "model":
        case "bind": {
          this.interactive = true;
          if (val.k !== "id" && val.k !== "member" && val.k !== "index") this.fail("E0340", `'${a.name}' needs a variable to bind to`, a.loc);
          const { js: get, deps } = this.effectExpr(val, scope);
          const write = this.body(null, () => this.write(val, "=", "$$v", scope, a.loc));
          const t = this.inferType(val, scope);
          const numeric = !!t && (t.base === "num" || t.base === "int") && t.array === 0;
          lines.push(`$$.${bindingFor(tag, node)}(${v}, () => ${get}, ($$v) => { ${write}; }${numeric ? ", true" : deps === "0" ? "" : ", false"}${trailing(deps)});`);
          continue;
        }
        case "ref":
          this.interactive = true;
          if (val.k !== "id" && val.k !== "member") this.fail("E0341", "'ref' needs a variable to store the element in", a.loc);
          {
            const source = this.calleeBinding(val, scope)?.source;
            const target = this.assignTarget(val, scope, a.loc);
            lines.push(`$$.ref(${v}, ($$v, $$old) => { if ($$v || ${target} === $$old) ${target} = $$v; }${source ? ", " + source : ""});`);
          }
          continue;
        case "hide":
          lines.push(this.effectLine("show", v, val, scope, js => `!(${js})`));
          continue;
        case "show":
          lines.push(this.effectLine("show", v, val, scope));
          continue;
        case "html":
          if (val.k !== "lit") this.diagnostics.warn("W0301", "'html' renders dynamic content as unescaped HTML. Only use it with trusted content", a.loc);
          lines.push(this.effectLine("html", v, val, scope));
          continue;
        case "delay":
          lines.push(`${v}.style.display = "none";`, `setTimeout(() => { ${v}.style.display = ""; }, Number(${this.expr(val, scope)}) || 0);`);
          this.interactive = true;
          continue;
        case "key":
          continue;
        default:
          break;
      }
      if (val.k === "lit") continue;
      if (a.name === "style" && isLiteralObject(val)) continue;
      if (a.name === "class") lines.push(this.effectLine("cls", v, val, scope));
      else if (a.name === "style") lines.push(this.effectLine("style", v, val, scope));
      else if (this.isStyleProp(a.name, tag)) lines.push(this.effectLine("styleProp", `${v}, ${JSON.stringify(a.name)}`, val, scope));
      else if (PROP_ATTRS.has(a.name)) lines.push(this.effectLine("prop", `${v}, ${JSON.stringify(a.name)}`, val, scope));
      else lines.push(this.effectLine("attr", `${v}, ${JSON.stringify(attrNameToHtml(a.name))}`, val, scope));
    }
    return lines;
  }

  private effectLine(helper: string, target: string, value: Expr, scope: Scope, wrap = (js: string): string => js): string {
    const { js, deps } = this.effectExpr(value, scope);
    return `$$.${helper}(${target}, () => ${wrap(js)}${trailing(deps)});`;
  }

  private genHandler(a: Attr, scope: Scope): string {
    const stmts = a.handler as Stmt[];
    return this.track(() => this.body(localFacts([], stmts), () => this.handlerCode(a, stmts, scope), true), "code").js;
  }

  private handlerCode(a: Attr, stmts: Stmt[], scope: Scope): string {
    const inner = new Scope(scope, "function");
    inner.define("e", { kind: "local", js: "e" });
    inner.define("event", { kind: "local", js: "e" });
    if (stmts.length === 1 && stmts[0].k === "expr") {
      const ex = stmts[0].expr;
      if (ex.k === "arrow") return this.expr(ex, scope);
      if (ex.k === "lit" && typeof ex.value !== "string") {
        this.fail("E0352", `Event handlers must be code, not ${ex.value === null ? "null" : typeof ex.value}`, ex.loc, `Write the handler as code, e.g. ${a.name}: count += 1`);
      }
      if (ex.k === "lit" || ex.k === "tpl") {
        const raw = ex.k === "lit" ? String(ex.value) : "";
        const name = raw.replace(/\(\s*\)\s*;?$/, "");
        this.fail("E0351", "Event handlers cannot be strings", ex.loc, /^[A-Za-z_$][\w$]*$/.test(name) ? `Write ${a.name}: ${name}() instead of ${a.name}: "${raw}"` : `Write the handler as code, e.g. ${a.name}: count += 1`);
      }
      if (ex.k === "id" || ex.k === "member") {
        const b = this.calleeBinding(ex, scope);
        if (ex.k === "id" && !b) this.unknownName(ex.name, ex.loc, scope);
        if (b && (b.kind === "state" || b.kind === "local" || b.kind === "param") && b.type && b.type.base !== "fn" && b.type.base !== "any") {
          this.fail("E0350", `'${ex.k === "id" ? ex.name : ex.prop}' is a ${typeName(b.type)}, not a function, so it cannot be used as an event handler`, ex.loc);
        }
        if (b?.fn) {
          const first = b.fn.params[0];
          if (first && (first.name === "e" || first.name === "event")) return `(e) => ${b.js}(e)`;
          const missing = b.fn.params.find(p => !p.optional && !p.rest);
          if (missing) this.fail("E0315", `Missing argument '${missing.name}' for function '${b.fn.name}'`, ex.loc, `Call it with arguments, e.g. onClick: ${b.fn.name}(...)`);
          return `() => ${b.js}()`;
        }
        const call: Expr = { k: "call", callee: ex, args: [{ value: { k: "id", name: "e", loc: ex.loc }, spread: false, loc: ex.loc }], optional: false, memo: false, loc: ex.loc };
        return `(e) => ${this.expr(call, inner)}`;
      }
    }
    const body = this.stmts(stmts, inner);
    return `${containsAwait(stmts) ? "async " : ""}(e) => {\n${indent(body)}\n}`;
  }

  private isFunctionValue(value: Expr, scope: Scope): boolean {
    return value.k === "arrow" || (value.k === "id" && this.isSinthFunction(scope.lookup(value.name)));
  }

  private givenValue(value: Expr, scope: Scope): { js: string; deps: string } {
    const { js, deps } = this.effectExpr(value, scope);
    return { js, deps: this.isFunctionValue(value, scope) ? "1" : deps };
  }

  private genComponentUse(node: ElementNode, b: Binding, parent: string, ctx: RenderCtx, roots?: string[]): string {
    const sig = b.comp as ComponentSig;
    if (b.ref) this.uses.add(b.ref);
    const scope = ctx.scope;
    const props: string[] = [];
    const propDeps: string[] = [];
    const passed = new Set<string>();
    const fallthrough: Attr[] = [];
    for (const a of node.attrs) {
      if (a.name === "...") {
        props.push(`...${this.expr(a.value as Expr, scope)}`);
        continue;
      }
      const param = sig.params.find(p => p.name === a.name || p.name === mangleName(a.name));
      if (!param) {
        const s = suggest(a.name, sig.params.map(p => p.name));
        if (s && !a.handler && !["class", "style", "id"].includes(a.name)) {
          this.diagnostics.warn("W0310", `'${node.name}' has no parameter '${a.name}'; it is passed to the root element instead`, a.loc, `Did you mean '${s}'?`);
        }
        fallthrough.push(a);
        continue;
      }
      passed.add(param.name);
      if (a.handler) {
        props.push(`${JSON.stringify(param.name)}: ${this.genHandler(a, scope)}`);
        propDeps.push(`${JSON.stringify(param.name)}: 1`);
        continue;
      }
      const value: Expr = a.value ?? { k: "lit", value: true, loc: a.loc };
      if (param.type) this.checkAssignable(param.type, value, scope, a.loc, `parameter '${param.name}' of '${node.name}'`);
      const { js, deps } = this.givenValue(value, scope);
      if (deps !== "1" || this.isFunctionValue(value, scope)) propDeps.push(`${JSON.stringify(param.name)}: ${deps}`);
      if (param.bindable && (value.k === "id" || value.k === "member" || value.k === "index")) {
        const write = this.body(null, () => this.write(value, "=", "$$v", scope, a.loc));
        props.push(`get ${JSON.stringify(param.name)}() { return ${js}; }, set ${JSON.stringify(param.name)}($$v) { ${write}; }`);
        continue;
      }
      props.push(this.isConstantExpr(value, scope) ? `${JSON.stringify(param.name)}: ${js}` : `get ${JSON.stringify(param.name)}() { return ${js}; }`);
    }
    for (const p of sig.params) {
      if (!passed.has(p.name) && !p.optional && !p.rest) {
        this.fail("E0360", `Missing required parameter '${p.name}' for component '${node.name}'`, node.loc, `Pass it like: ${node.name}(${p.name}: ...)`);
      }
    }
    const slotEntries: string[] = [];
    const fill = (name: string, children: Node[], takes: ImportSpecifier[] | undefined, inner: RenderCtx): void => {
      const box = takes ? this.id("q") : "";
      const own = takes ? new Scope(inner.scope, "loop") : inner.scope;
      const known = sig.slots?.get(name);
      for (const t of takes ?? []) {
        if (sig.slots && !known?.has(t.name)) {
          const near = suggest(t.name, known ?? []);
          this.fail("E0317", `'${node.name}' gives no '${t.name}' to ${name === "default" ? "its content" : `the slot '${name}'`}`, t.loc, near ? `Did you mean '${near}'?` : known?.size ? `It gives: ${[...known].join(", ")}` : `In the component, write $slot(${name === "default" ? "" : `name: "${name}", `}${t.name}: ...)`);
        }
        this.checkDuplicate(own, t.alias, t.loc);
        own.define(t.alias, { kind: "loop", js: `${box}.${t.name}`, deps: `$$.d(${box}, ${JSON.stringify(t.name)})`, loc: t.loc });
      }
      slotEntries.push(`${name === "default" ? name : JSON.stringify(name)}: ($$f${box && `, ${box}`}) => {\n${indent(this.genNodes(children, "$$f", { ...inner, scope: own }))}\n}`);
    };
    if (node.children.length) fill("default", node.children, node.takes, { ...ctx, svg: false });
    for (const sf of node.slots) fill(sf.name, sf.children, sf.takes, ctx);
    let ft = "";
    if (fallthrough.length) {
      const fv = "$$t";
      const fake: ElementNode = { ...node, attrs: fallthrough, name: "Div" };
      const lines = this.genDynamicAttrs(fake, fv, "div", ctx);
      for (const a of fallthrough) {
        if (a.handler || !a.value || a.value.k !== "lit") continue;
        if (a.name === "class") lines.push(`${fv}.classList.add(...${JSON.stringify(String(a.value.value).split(/\s+/).filter(Boolean))});`);
        else {
          const value = attrText(attrNameToHtml(a.name), a.value.value);
          if (value !== null) lines.push(`${fv}.setAttribute(${JSON.stringify(attrNameToHtml(a.name))}, ${JSON.stringify(value)});`);
        }
      }
      for (const a of fallthrough) if (a.value === null && !a.handler) lines.push(`${fv}.setAttribute(${JSON.stringify(attrNameToHtml(a.name))}, ${JSON.stringify(attrText(attrNameToHtml(a.name), true) ?? "")});`);
      ft = `, (${fv}) => {\n${indent(lines.join("\n"))}\n}`;
    }
    if (roots) {
      const root = this.id("t");
      const hook = ctx.rootHook?.(roots.length ? ["", root] : [root]);
      if (hook && !ft && hook === `if ($$a) $$a(${root});`) ft = ", $$a";
      else if (hook) ft = `, (${root}) => {\n${indent([ft && `(${ft.slice(2)})(${root});`, hook].filter(Boolean).join("\n"))}\n}`;
      roots.push("");
    }
    if (sig.params.length && !node.attrs.some(a => a.name === "...")) props.push(`$$d: {${propDeps.length ? ` ${propDeps.join(", ")} ` : ""}}`);
    const call = `$$.component(${parent}, ${b.js}, { ${props.join(", ")} }, { ${slotEntries.join(", ")} }${ft});`;
    return call;
  }

  private genIf(node: IfNode, parent: string, ctx: RenderCtx, topLevel = false): string {
    this.checkCases(node.cases, ctx.scope);
    const tests: string[] = [];
    const { deps } = this.track(() => {
      for (const br of node.branches) tests.push(br.test ? `() => ${this.expr(br.test, ctx.scope)}` : "null");
      return "";
    });
    const branches = node.branches.map((br, i) => {
      const test = tests[i];
      const inner: RenderCtx = { ...ctx, scope: new Scope(ctx.scope, "block") };
      const p = this.id("b");
      const branchRoots: string[] = [];
      const body = this.genNodes(br.body, p, inner, topLevel ? branchRoots : undefined);
      const hook = topLevel && ctx.rootHook ? ctx.rootHook(branchRoots) : "";
      return `[${test}, (${p}) => {\n${indent([body, hook].filter(Boolean).join("\n"))}\n}]`;
    });
    const leaving = node.transition ? `$$.leaving(${this.motion(node.transition, ctx.scope, node.delay)})` : node.delay ? `$$.leaving(undefined, () => ${this.expr(node.delay, ctx.scope)})` : "";
    const exit = node.persist ? `$$.kept(${leaving})` : leaving;
    return `$$.when(${parent}, [\n${indent(branches.join(",\n"))}\n]${exit ? `, ${deps}, ${exit}` : trailing(deps)});`;
  }

  private genBlock(nodes: Node[], ctx: RenderCtx, scope: Scope, topLevel: boolean, params = ""): string {
    const p = this.id("b");
    const roots: string[] = [];
    const body = this.genNodes(nodes, p, { ...ctx, scope }, topLevel ? roots : undefined);
    const hook = topLevel && ctx.rootHook ? ctx.rootHook(roots) : "";
    return `(${p}${params}) => {\n${indent([body, hook].filter(Boolean).join("\n"))}\n}`;
  }

  private genCatch(handler: CatchBranch, ctx: RenderCtx, topLevel: boolean): string {
    const scope = new Scope(ctx.scope, "loop");
    const box = this.id("x");
    const retry = this.id("r");
    if (handler.name) scope.define(handler.name, { kind: "loop", js: `${box}.item`, source: box });
    if (handler.retry) scope.define(handler.retry, { kind: "local", js: retry, type: T("fn") });
    return this.genBlock(handler.body, ctx, scope, topLevel, `, ${box}, ${retry}`);
  }

  private genTry(node: TryNode, parent: string, ctx: RenderCtx, topLevel: boolean): string {
    this.interactive = true;
    return `$$.attempt(${parent}, ${this.genBlock(node.body, ctx, new Scope(ctx.scope, "block"), topLevel)}, ${this.genCatch(node.handler, ctx, topLevel)});`;
  }

  private genAwait(node: AwaitNode, parent: string, ctx: RenderCtx, topLevel: boolean): string {
    this.interactive = true;
    const inputs: Expr[] = [];
    awaitInputs(node.value, inputs, name => {
      const kind = ctx.scope.lookup(name)?.kind;
      return kind !== undefined && !["function", "import", "global", "namespace", "component", "const"].includes(kind);
    });
    const { js: key, deps } = this.track(() => inputs.map(e => this.expr(e, ctx.scope)).join(", "));
    const load = this.body(null, () => this.expr(node.value, ctx.scope));
    const scope = new Scope(ctx.scope, "loop");
    const box = this.id("x");
    if (node.name) {
      const type = this.inferType(node.value, ctx.scope);
      scope.define(node.name, { kind: "loop", js: `${box}.item`, source: box, type });
    }
    const pending = node.pending.length ? this.genBlock(node.pending, ctx, new Scope(ctx.scope, "block"), topLevel) : "null";
    const done = this.genBlock(node.body, ctx, scope, topLevel, `, ${box}`);
    const failed = node.handler ? this.genCatch(node.handler, ctx, topLevel) : "null";
    return `$$.wait(${parent}, () => [${key}], () => ${load}, ${deps}, ${pending}, ${done}, ${failed});`;
  }

  private genPortal(node: ElementNode, parent: string, ctx: RenderCtx): string {
    this.interactive = true;
    const extra = node.attrs.find(a => a.name !== "to");
    if (extra) this.fail("E0336", `Portal has no attribute '${extra.name}'`, extra.loc, 'Portal only takes to: Portal(to: "#overlays") { ... }. Put other attributes on an element inside it');
    const to = node.attrs[0]?.value;
    return `$$.portal(${parent}, ${to ? `() => ${this.effectExpr(to, ctx.scope).js}` : "null"}, ${this.genBlock(node.children, ctx, new Scope(ctx.scope, "block"), false)});`;
  }

  private checkCases(cases: MatchCases | undefined, scope: Scope): void {
    if (!cases || cases.complete || !this.typed) return;
    const type = this.inferType(cases.subject, scope);
    const values = type?.array ? undefined : definition(type)?.values;
    if (!type || !values) return;
    const given = new Set(cases.values.map(v => (v.k === "lit" ? v.value : undefined)));
    const missing = values.filter(v => !given.has(v)).map(v => JSON.stringify(v));
    if (type.nullable && !given.has(null)) missing.push("null");
    if (missing.length) this.diagnostics.warn("W0402", `This match does not cover ${missing.join(", ")} of ${typeName(type)}`, cases.loc, `Add an arm for ${missing.length === 1 ? "it" : "each"}, or an else arm`);
  }

  private motion(t: Transition, scope: Scope, fallback?: Expr): string {
    const time = t.duration ?? fallback;
    return `$$.${t.builtin ? "motion" : "classes"}(${JSON.stringify(t.name)}${time ? `, () => ${this.effectExpr(time, scope).js}` : ""})`;
  }

  private genFor(node: ForNode, parent: string, ctx: RenderCtx, topLevel = false): string {
    const list = this.effectExpr(node.iter, ctx.scope);
    const l = this.id("l");
    const loopScope = new Scope(ctx.scope, "loop");
    const fields = ["item", "index", "key"];
    node.names.forEach((n, i) => {
      const iterType = this.inferType(node.iter, ctx.scope);
      const type = i === 1 ? T("num") : i === 0 && iterType && iterType.array > 0 ? itemType(iterType) : undefined;
      loopScope.define(n, { kind: "loop", js: `${l}.${fields[i]}`, type, source: i === 0 ? l : `$$.at(${l})`, foreign: list.reads.opaque && this.isForeign(node.iter, ctx.scope) });
    });
    const p = this.id("b");
    const itemRoots: string[] = [];
    const body = this.genNodes(node.body, p, { ...ctx, scope: loopScope }, topLevel ? itemRoots : undefined) + (topLevel && ctx.rootHook ? "\n" + ctx.rootHook(itemRoots) : "");
    let keyFn = "undefined";
    let filterFn = "undefined";
    const fns = this.track(() => {
      if (node.keyExpr) keyFn = `(${l}) => ${this.expr(node.keyExpr, loopScope)}`;
      if (node.filter) filterFn = `(${l}) => ${this.expr(node.filter, loopScope)}`;
      return "";
    });
    const reads: Reads = { atoms: new Set([...list.reads.atoms, ...fns.reads.atoms].filter(atom => atom !== l && atom !== `$$.at(${l})`)), opaque: list.reads.opaque || fns.reads.opaque };
    const empty = node.empty ? `($$f) => {\n${indent(this.genNodes(node.empty, "$$f", ctx))}\n}` : "undefined";
    const extra = [depsJs(reads), keyFn, filterFn, empty, node.transition ? `$$.rows(${this.motion(node.transition, ctx.scope)})` : "undefined"];
    while (extra.length && (extra[extra.length - 1] === "undefined" || (extra.length === 1 && extra[0] === "0"))) extra.pop();
    return `$$.each(${parent}, () => ${list.js}, (${p}, ${l}) => {\n${indent(body)}\n}${extra.length ? ", " + extra.join(", ") : ""});`;
  }

  private stmts(stmts: Stmt[], scope: Scope, returnType?: TypeRef): string {
    return stmts.map(s => (this.opts.sourcemap ? mark(s.loc) : "") + this.stmt(s, scope, returnType)).filter(Boolean).join("\n");
  }

  private stmt(s: Stmt, scope: Scope, returnType?: TypeRef): string {
    switch (s.k) {
      case "expr": {
        if (s.expr.k === "call") {
          const b = this.calleeBinding(s.expr.callee, scope);
          if (b?.fn?.ui) this.fail("E0370", `'${b.fn.name}' returns UI and can only be used inside markup`, s.loc);
        }
        return `${this.expr(s.expr, scope)};`;
      }
      case "var":
        this.checkDuplicate(scope, s.decl.name, s.loc);
        return this.genVarDecl(s.decl, scope, "function");
      case "if": {
        this.checkCases(s.cases, scope);
        const thenScope = new Scope(scope);
        let code = `if (${this.expr(s.test, scope)}) {\n${indent(this.stmts(s.then, thenScope, returnType))}\n}`;
        if (s.else) {
          const elseScope = new Scope(scope);
          if (s.else.length === 1 && s.else[0].k === "if") code += ` else ${this.stmt(s.else[0], elseScope, returnType)}`;
          else code += ` else {\n${indent(this.stmts(s.else, elseScope, returnType))}\n}`;
        }
        return code;
      }
      case "for": {
        const inner = new Scope(scope, "block");
        for (const n of s.names) inner.define(n, { kind: "local", js: n, captured: true });
        const pattern = `[${s.names.join(", ")}]`;
        const filter = s.filter ? `if (!(${this.expr(s.filter, inner)})) continue;\n` : "";
        return `for (const ${pattern} of $$.iter(${this.expr(s.iter, scope)})) {\n${indent(filter + this.stmts(s.body, inner, returnType))}\n}`;
      }
      case "while":
        return `while (${this.expr(s.test, scope)}) {\n${indent(this.stmts(s.body, new Scope(scope), returnType))}\n}`;
      case "try": {
        const before = this.risky;
        const body = this.stmts(s.body, new Scope(scope), returnType);
        const settled = this.risky > before && this.mode === "code" && !this.opts.plain ? "$$.o(0);\n" : "";
        let code = `try {\n${indent(body)}\n}`;
        if (s.handler) {
          const inner = new Scope(scope);
          if (s.param) inner.define(s.param, { kind: "local", js: s.param, captured: true });
          code += ` catch${s.param ? ` (${s.param})` : ""} {\n${indent(settled + this.stmts(s.handler, inner, returnType))}\n}`;
        }
        if (s.finalizer) code += ` finally {\n${indent(settled + this.stmts(s.finalizer, new Scope(scope), returnType))}\n}`;
        return code;
      }
      case "throw":
        return `throw ${this.expr(s.value, scope)};`;
      case "return":
        if (s.value && returnType && returnType.base !== "any") {
          if (returnType.base === "void") this.fail("E0380", "This function is declared '-> void' and cannot return a value", s.loc);
          this.checkAssignable(returnType, s.value, scope, s.loc, "the return value");
        }
        return s.value ? `return ${this.expr(s.value, scope)};` : "return;";
      case "break":
        return "break;";
      case "continue":
        return "continue;";
    }
  }

  private isSinthFunction(b: Binding | undefined): boolean {
    return !!b && (!!b.fn || !!b.arrow);
  }

  private impact(e: Expr, scope: Scope, direct: boolean): Impact {
    switch (e.k) {
      case "id": {
        const b = scope.lookup(e.name);
        if (!b) return e.name === "window" || e.name === "globalThis" ? "opaque" : "none";
        if (b.owned && direct) return "none";
        if (b.kind === "import" || b.kind === "global" || (b.kind === "local" && b.foreign)) return "opaque";
        return b.kind === "function" || b.kind === "component" ? "none" : "changed";
      }
      case "member":
      case "index":
        return this.namespaceMember(e, scope) ? "changed" : this.impact(e.object, scope, false);
      case "call": {
        if (direct && isFresh(e)) return "none";
        const target = e.callee.k === "member" ? e.callee.object : e.callee;
        if (target.k === "id" && this.isSinthFunction(scope.lookup(target.name))) return "changed";
        const impact = this.impact(target, scope, false);
        return impact === "none" && e.args.some(a => a.value.k !== "lit") ? "changed" : impact;
      }
      case "lit":
      case "tpl":
        return "none";
      case "array":
      case "object":
      case "new":
        return direct ? "none" : "changed";
      default:
        return "changed";
    }
  }

  private marked(js: string, impact: Impact): string {
    if (this.opts.plain) return js;
    if (impact === "changed") return `$$.changed(${js})`;
    if (impact === "none") return js;
    this.reads.opaque = true;
    if (this.mode !== "code") return js;
    this.risky++;
    return `$$.o(${js})`;
  }

  private receiver(e: Expr, scope: Scope): string {
    const js = this.expr(e, scope);
    return !this.opts.plain && !this.inHandler && this.mayAliasComputed(e, scope) ? `$$.fresh(() => ${js})` : js;
  }

  private callKind(e: Extract<Expr, { k: "call" }>, scope: Scope): CallKind {
    const { callee } = e;
    const b = this.calleeBinding(callee, scope);
    if (this.isSinthFunction(b) || callee.k === "arrow") return "sinth";
    if (b?.kind === "param") return "param";
    if (callee.k === "id") return b ? "opaque" : "none";
    if (b || callee.k !== "member") return "opaque";
    const { object, prop } = callee;
    if (MUTATING_METHODS.has(prop)) return this.impact(object, scope, true);
    const root = sourceRoot(object);
    const rootBinding = root ? scope.lookup(root) : undefined;
    if (object.k === "id" && !rootBinding && writesArgument(object.name, prop, e.args[0]?.value)) return this.impact(e.args[0].value, scope, true);
    if (rootBinding && (rootBinding.kind === "import" || rootBinding.kind === "global" || rootBinding.foreign)) return "opaque";
    if (this.callbackIsUnknown(callbackOf(e), scope)) return "opaque";
    if (object.k === "id" && !rootBinding) return "none";
    if (PURE_METHODS.has(prop)) return "none";
    if (readsCollection(prop) && (isCollection(object) || this.calleeBinding(object, scope)?.collection)) return "none";
    if (prop.startsWith("format") && (isFormatter(object) || rootBinding?.formatter)) return "none";
    if (this.mode === "code" && INERT_METHODS.has(prop)) return "none";
    return !rootBinding && root && root !== "window" && root !== "globalThis" && this.mode === "code" ? "none" : "opaque";
  }

  private callbackIsUnknown(value: Expr | undefined, scope: Scope): boolean {
    if (!value || isInlineCallback(value)) return false;
    if (value.k === "id" && (this.isSinthFunction(scope.lookup(value.name)) || (!scope.lookup(value.name) && isSteadyGlobal(value.name)))) return false;
    const type = this.inferType(value, scope);
    return !type || type.base === "fn" || type.base === "any" || type.base === "obj";
  }

  private write(target: Expr, op: string, value: string, scope: Scope, loc: Loc, read?: () => string): string {
    const js = this.assignTarget(target, scope, loc);
    const b = target.k === "id" ? scope.lookup(target.name) : this.namespaceMember(target, scope);
    if (target.k === "id" || b) {
      if (b?.kind === "param") {
        const next = op === "=" ? value : `${read ? read() : js} ${op.slice(0, -1)} (${value})`;
        return `$$.pset($$p, ${JSON.stringify(b.prop)}, ${next})`;
      }
      const assignment = `${js} ${op} ${value}`;
      if (!b) return assignment;
      if (b.source) return `$$.touch(${b.source}, ${assignment})`;
      if (b.kind === "global" || b.foreign) return this.marked(assignment, "opaque");
      return b.captured && !this.opts.plain ? `$$.changed(${assignment})` : assignment;
    }
    const object = target.k === "member" || target.k === "index" ? target.object : target;
    return this.marked(`${js} ${op} ${value}`, this.impact(object, scope, true));
  }

  private calleeBinding(callee: Expr, scope: Scope): Binding | undefined {
    if (callee.k === "id") return scope.lookup(callee.name);
    return this.namespaceMember(callee, scope);
  }

  private unknownName(name: string, loc: Loc, scope: Scope): never {
    if (name === "slot") this.fail("E0302", "Unknown name 'slot'", loc, "Inside a component, the content of the caller is $slot, and a named part of it $slot(name: \"footer\")");
    const s = suggest(name, scope.all()) ?? [...JS_GLOBALS].find(g => g.toLowerCase() === name.toLowerCase() || levenshtein(g, name) === 1);
    this.fail("E0302", `Unknown name '${name}'`, loc, s ? `Did you mean '${s}'?` : `Declare it with 'var', import it, or declare a browser global with 'extern ${name}'`);
  }

  private resolveId(name: string, loc: Loc, scope: Scope): Binding {
    const b = scope.lookup(name);
    if (b?.kind === "type") this.fail("E0302", `'${name}' is a type and has no value`, loc, `Use it in a declaration: var ${name} item = { ... }`);
    if (b) return b;
    const rt = RUNTIME_GLOBALS.get(name);
    if (rt) return { kind: "global", js: rt };
    if (JS_GLOBALS.has(name)) return { kind: "global", js: name };
    return this.unknownName(name, loc, scope);
  }

  private bindingJs(b: Binding, scope: Scope): string {
    if (b.foreign || b.kind === "import") this.reads.opaque = true;
    if (b.kind === "param") this.reads.atoms.add(`$$.d($$p, ${JSON.stringify(b.prop)})`);
    else if (b.source ?? b.deps) this.reads.atoms.add((b.source ?? b.deps) as string);
    if (b.kind === "param" && b.fallback) {
      b.fallback.used = true;
      this.reads.atoms.add(b.fallback.deps);
      return `${b.fallback.js}()`;
    }
    if (b.kind === "param" && b.defaultValue) {
      const fallback = this.expr(b.defaultValue, scope);
      return fallback === "null" ? `(${b.js} ?? null)` : `(${b.js} === undefined ? ${fallback} : ${b.js})`;
    }
    if (b.kind === "state" || b.kind === "computed") this.usesState = true;
    return b.js;
  }

  private assignTarget(target: Expr, scope: Scope, loc: Loc): string {
    const member = this.namespaceMember(target, scope);
    if (target.k === "id" || member) {
      const name = target.k === "id" ? target.name : target.k === "member" ? target.prop : "";
      const b = member ?? this.resolveId(name, target.loc, scope);
      switch (b.kind) {
        case "param":
          if (b.bindable) return b.js;
          this.fail("E0390", `Cannot assign to parameter '${name}'; parameters are read-only`, loc, `Copy it into a variable (var ${name}Value = ${name}) or declare it as 'bind ${name}' for two-way binding`);
          break;
        case "const":
          this.fail("E0391", `Cannot assign to constant '${name}'`, loc);
          break;
        case "computed":
          this.fail("E0392", `Cannot assign to computed value '${name}'`, loc);
          break;
        case "function":
        case "component":
        case "namespace":
          this.fail("E0393", `Cannot assign to ${b.kind} '${name}'`, loc);
          break;
        case "loop":
          this.fail("E0394", `Cannot assign to loop variable '${name}'`, loc, "Change the list instead, e.g. items[index] = newValue");
          break;
        default:
          break;
      }
      if (b.kind === "state") this.usesState = true;
      return b.js;
    }
    return this.expr(target, scope);
  }

  private genCallArgs(args: Arg[], fn: FunctionSig, scope: Scope, loc: Loc): string {
    const params = fn.params;
    const ordered: (Expr | undefined)[] = [];
    let positional = 0;
    let sawNamed = false;
    const rest = params.find(p => p.rest);
    const restArgs: Expr[] = [];
    for (const a of args) {
      if (a.spread) return args.map(x => (x.spread ? "..." : "") + this.expr(x.value, scope)).join(", ");
      if (a.name) {
        sawNamed = true;
        const idx = params.findIndex(p => p.name === a.name);
        if (idx === -1) {
          const s = suggest(a.name, params.map(p => p.name));
          this.fail("E0311", `'${fn.name}' has no parameter named '${a.name}'`, a.loc, s ? `Did you mean '${s}'?` : undefined);
        }
        if (ordered[idx]) this.fail("E0312", `Parameter '${a.name}' was passed twice`, a.loc);
        ordered[idx] = a.value;
      } else {
        if (sawNamed) this.fail("E0313", "Positional arguments cannot follow named arguments", a.loc);
        if (positional >= params.length || params[positional].rest) {
          if (rest) {
            restArgs.push(a.value);
            continue;
          }
          this.fail("E0314", `Too many arguments for '${fn.name}': expected at most ${params.length}, got ${args.length}`, a.loc, `Expected: ${signatureOf(fn.name, params)}`);
        }
        ordered[positional++] = a.value;
      }
    }
    params.forEach((p, i) => {
      if (p.rest) return;
      const given = ordered[i];
      if (!given && !p.optional) {
        const example = exampleValue(p.type);
        this.fail("E0315", `Missing argument '${p.name}' for function '${fn.name}'`, loc,
          `Expected: ${signatureOf(fn.name, params)}. Pass it, or make it optional with a default: ${p.type ? typeName(p.type) + " " : ""}${p.name} = ${example}`);
      }
      if (given && p.type) this.checkAssignable(p.type, given, scope, given.loc, `argument '${p.name}' of '${fn.name}'`);
    });
    let last = ordered.length - 1;
    while (last >= 0 && !ordered[last]) last--;
    const out: string[] = [];
    const arg = (e: Expr): string => (fn.keepsArguments ? this.expr(e, scope) : this.receiver(e, scope));
    for (let i = 0; i <= last; i++) out.push(ordered[i] ? arg(ordered[i] as Expr) : "undefined");
    for (const r of restArgs) out.push(arg(r));
    return out.join(", ");
  }

  private slotTest(name: string, loc: Loc, scope: Scope): string {
    if (!scope.inComponent()) this.fail("E0310", "'$slot' can only be used inside a component", loc);
    return `(!!$$s[${JSON.stringify(name)}])`;
  }

  expr(e: Expr, scope: Scope): string {
    switch (e.k) {
      case "lit":
        return e.value === null ? "null" : JSON.stringify(e.value);
      case "tpl":
        for (const p of e.parts) if (typeof p !== "string") this.rejectFunctionAsText(p, scope);
        return "`" + e.parts.map(p => (typeof p === "string" ? p.replace(/[`\\$]/g, m => "\\" + m) : "${$$.toText(" + this.expr(p, scope) + ")}")).join("") + "`";
      case "id":
        if (e.name === "$slot") return this.slotTest("default", e.loc, scope);
        if (scope.lookup(e.name)?.kind === "namespace") this.namespaceAsValue(e.name, e.loc);
        if (scope.lookup(e.name)?.kind === "global" || (!scope.lookup(e.name) && !RUNTIME_GLOBALS.has(e.name) && !isSteadyGlobal(e.name))) this.reads.opaque = true;
        return this.bindingJs(this.resolveId(e.name, e.loc, scope), scope);
      case "member": {
        const member = this.namespaceMember(e, scope);
        if (member) return this.bindingJs(member, scope);
        if (e.object.k === "id" && !scope.lookup(e.object.name) && JS_GLOBALS.has(e.object.name)) {
          if (!isSteadyMember(e.object.name, e.prop)) this.reads.opaque = true;
          return `${e.object.name}${e.optional ? "?." : "."}${e.prop}`;
        }
        this.checkField(e, scope);
        return `${this.expr(e.object, scope)}${e.optional ? "?." : "."}${e.prop}`;
      }
      case "index":
        return `${this.expr(e.object, scope)}${e.optional ? "?.[" : "["}${this.expr(e.index, scope)}]`;
      case "call": {
        if (e.callee.k === "id" && e.callee.name === "$slot") {
          const arg = e.args[0];
          if (e.args.length !== 1 || (arg.name && arg.name !== "name") || arg.value.k !== "lit" || typeof arg.value.value !== "string") {
            this.fail("E0310", "'$slot(...)' in a condition takes the slot name as a string", e.loc, 'Write: if $slot(name: "footer") { ... }');
          }
          return this.slotTest(arg.value.value, e.loc, scope);
        }
        const b = this.calleeBinding(e.callee, scope);
        if (e.callee.k === "id" && !b) this.resolveId(e.callee.name, e.callee.loc, scope);
        if (b?.kind === "component") this.fail("E0371", `'${b.comp?.name ?? ""}' is a component; use it as markup, not as a function call`, e.loc);
        if (b?.fn?.ui) this.fail("E0370", `'${b.fn.name}' returns UI and can only be used inside markup`, e.loc);
        if (e.callee.k === "member" && e.callee.prop === "replace" && e.args[0]?.value.k === "lit" && typeof e.args[0].value.value === "string") {
          const find = JSON.stringify(e.args[0].value.value);
          this.diagnostics.warn("W0202", `replace(${find}, ...) changes only the first ${find}`, e.loc, `Use replaceAll(${find}, ...) to change every one. To change only the first on purpose, write a pattern without the g flag`);
        }
        this.typeCallbacks(e, scope);
        const kind = this.callKind(e, scope);
        const mutates = e.callee.k === "member" && MUTATING_METHODS.has(e.callee.prop) && !b;
        const callee = mutates && e.callee.k === "member" ? `${this.receiver(e.callee.object, scope)}${e.callee.optional ? "?." : "."}${e.callee.prop}` : this.expr(e.callee, scope);
        const shields = !b?.fn?.keepsArguments && !(e.callee.k === "member" && (PURE_METHODS.has(e.callee.prop) || kind === "none"));
        const args = b?.fn ? this.genCallArgs(e.args, b.fn, scope, e.loc) : e.args.map(a => (a.spread ? "..." : "") + this.callArg(e, a.value, scope, shields)).join(", ");
        if (!b?.fn && e.args.some(a => a.name)) this.fail("E0316", "Named arguments are only supported for Sinth functions", e.args.find(a => a.name)?.loc);
        const target = e.callee.k === "arrow" ? `(${callee})` : callee;
        const plain = `${target}${e.optional ? "?." : ""}(${args})`;
        const call = e.memo && !mutates ? `$$.memo(${JSON.stringify(this.fileHash + ":" + e.loc.line + ":" + e.loc.col)}, () => ${plain}, [${args}])` : plain;
        if (kind === "sinth") {
          this.risky++;
          return call;
        }
        if (kind !== "param") return this.marked(call, kind);
        this.reads.opaque = true;
        if (this.mode !== "code") return call;
        this.risky++;
        return `$$.oc($$p, ${JSON.stringify(b?.prop)}, ${call})`;
      }
      case "new": {
        const name = e.callee.k === "id" && !scope.lookup(e.callee.name) ? e.callee.name : undefined;
        const steady = name === "Date" && e.args.length > 0;
        const callee = steady ? "Date" : this.expr(e.callee, scope);
        const created = `new ${callee}(${e.args.map(a => (a.spread ? "..." : "") + this.expr(a.value, scope)).join(", ")})`;
        const known = name !== undefined || (e.callee.k === "member" && e.callee.object.k === "id" && !scope.lookup(e.callee.object.name));
        return known ? created : this.marked(created, "opaque");
      }
      case "unary": {
        if (e.op === "typeof" && e.arg.k === "id" && !scope.lookup(e.arg.name) && JS_GLOBALS.has(e.arg.name)) return `(typeof ${e.arg.name})`;
        const arg = this.expr(e.arg, scope);
        if (e.op === "delete") return this.marked(`(delete ${arg})`, e.arg.k === "member" || e.arg.k === "index" ? this.impact(e.arg.object, scope, true) : "none");
        if (e.op === "typeof") return `(typeof ${arg})`;
        if (e.op === "await") return this.awaited(e.arg, arg, scope);
        return `(${e.op}${arg})`;
      }
      case "binary": {
        if (e.op === "+") {
          const textual = (x: Expr): boolean => x.k === "lit" ? typeof x.value === "string" : x.k === "tpl";
          if (textual(e.left)) this.rejectFunctionAsText(e.right, scope);
          if (textual(e.right)) this.rejectFunctionAsText(e.left, scope);
        }
        this.checkBinary(e, scope);
        const op = e.op === "==" ? "===" : e.op === "!=" ? "!==" : e.op;
        return `(${this.expr(e.left, scope)} ${op} ${this.expr(e.right, scope)})`;
      }
      case "cond":
        this.checkCases(e.cases, scope);
        return `(${this.expr(e.test, scope)} ? ${this.expr(e.then, scope)} : ${this.expr(e.else, scope)})`;
      case "assign": {
        const member = this.namespaceMember(e.target, scope);
        if (this.typed && !member && e.op === "=" && (e.target.k === "member" || e.target.k === "index")) {
          const t = this.inferType(e.target, scope);
          if (t) this.checkAssignable(t, e.value, scope, e.value.loc, e.target.k === "member" ? `'${e.target.prop}'` : "the item");
        }
        if (e.target.k === "id" || member) {
          const name = e.target.k === "id" ? e.target.name : e.target.k === "member" ? e.target.prop : "";
          const t = (member ?? this.resolveId(name, e.loc, scope)).type;
          if (t) {
            if (e.op === "=") this.checkAssignable(t, e.value, scope, e.value.loc, `'${name}'`);
            else if (e.op === "+=" && t.base === "num" && t.array === 0) {
              const vt = this.inferType(e.value, scope);
              if (vt && vt.base === "str" && vt.array === 0) this.fail("E0400", `Cannot add a str to num variable '${name}'`, e.value.loc);
            }
          }
        }
        const assignment = this.write(e.target, e.op, this.expr(e.value, scope), scope, e.loc, () => this.expr(e.target, scope));
        const named = e.target.k === "member" && PURE_METHODS.has(e.target.prop) && this.mayBeFunction(e.value, scope);
        return named ? `$$.own(${assignment})` : assignment;
      }
      case "update": {
        const b = e.target.k === "id" ? scope.lookup(e.target.name) : undefined;
        if (b?.kind === "param") {
          const next = this.write(e.target, "+=", "1", scope, e.loc, () => this.expr(e.target, scope));
          return e.prefix ? next : `(${next} - 1)`;
        }
        const js = this.assignTarget(e.target, scope, e.loc);
        const update = e.prefix ? `++${js}` : `${js}++`;
        const source = b?.source ?? this.namespaceMember(e.target, scope)?.source;
        if (source) return `$$.touch(${source}, ${update})`;
        if (e.target.k === "id") return b?.foreign || b?.kind === "global" ? this.marked(update, "opaque") : b?.captured && !this.opts.plain ? `$$.changed(${update})` : update;
        return this.marked(update, this.impact(e.target.k === "member" || e.target.k === "index" ? e.target.object : e.target, scope, true));
      }
      case "array":
        return `[${e.items.map(i => (i.spread ? "..." : "") + this.expr(i.value, scope)).join(", ")}]`;
      case "object":
      {
        const named = e.props.some(p => !p.spread && !p.computedKey && PURE_METHODS.has(p.key) && this.mayBeFunction(p.value, scope));
        const object = `({ ${e.props.map(p => {
          if (p.spread) return `...${this.expr(p.value, scope)}`;
          if (p.computedKey) return `[${this.expr(p.computedKey, scope)}]: ${this.expr(p.value, scope)}`;
          return `${JSON.stringify(p.key)}: ${this.expr(p.value, scope)}`;
        }).join(", ")} })`;
        return named ? `$$.own(${object})` : object;
      }
      case "arrow":
        return this.body(localFacts(e.params, e.body), () => this.arrow(e, scope));
      case "range":
        return `$$.range(${e.args.map(a => this.expr(a, scope)).join(", ")})`;
      case "regex":
        // Validated by the lexer, so the source can be emitted as written.
        return `/${e.pattern}/${e.flags}`;
    }
  }

  private arrow(e: Extract<Expr, { k: "arrow" }>, scope: Scope): string {
    const inner = new Scope(scope, "function");
    const params = this.genParams(e.params, inner, this.callbackTypes.get(e));
    const isAsync = e.async || (Array.isArray(e.body) ? containsAwait(e.body) : exprHasAwait(e.body));
    if (Array.isArray(e.body)) return `${isAsync ? "async " : ""}(${params}) => {\n${indent(this.stmts(e.body, inner))}\n}`;
    return `${isAsync ? "async " : ""}(${params}) => (${this.expr(e.body, inner)})`;
  }

  private callArg(call: Extract<Expr, { k: "call" }>, value: Expr, scope: Scope, shields: boolean): string {
    if (value.k === "arrow" && value === callbackOf(call) && !runsLater(value)) {
      if (this.facts) return this.arrow(value, scope);
      this.facts = localFacts(value.params, value.body);
      try {
        return this.arrow(value, scope);
      } finally {
        this.facts = null;
      }
    }
    return shields ? this.receiver(value, scope) : this.expr(value, scope);
  }

  private awaited(value: Expr, js: string, scope: Scope): string {
    const awaited = `(await ${js})`;
    if (this.mode !== "code") return awaited;
    if (value.k === "new" && value.callee.k === "id" && value.callee.name === "Promise") return awaited;
    const kind = value.k === "call" ? this.callKind(value, scope) : "opaque";
    if (kind === "none" || kind === "sinth") return awaited;
    if (kind === "param" && value.k === "call") return `$$.oc($$p, ${JSON.stringify(this.calleeBinding(value.callee, scope)?.prop)}, ${awaited})`;
    return this.marked(awaited, "opaque");
  }

  private mayBeFunction(value: Expr, scope: Scope): boolean {
    if (value.k === "arrow") return true;
    if (value.k !== "id" && value.k !== "member") return false;
    const b = this.calleeBinding(value, scope);
    if (this.isSinthFunction(b)) return true;
    return value.k === "id" && !!b && (b.kind === "local" || b.kind === "param" || b.kind === "state") && (!b.type || b.type.base === "fn");
  }

  private checkField(e: Extract<Expr, { k: "member" }>, scope: Scope): void {
    if (!this.typed) return;
    const type = this.inferType(e.object, scope);
    const fields = type?.array ? undefined : definition(type)?.fields;
    if (!type || !fields || fields.some(f => f.name === e.prop) || e.prop in Object.prototype) return;
    const close = suggest(e.prop, fields.map(f => f.name));
    this.fail("E0405", `Type '${type.name}' has no field '${e.prop}'`, e.loc, close ? `Did you mean '${close}'?` : `Fields: ${fields.map(f => f.name).join(", ")}`);
  }

  private typeCallbacks(e: Extract<Expr, { k: "call" }>, scope: Scope): void {
    if (!this.typed || e.callee.k !== "member") return;
    const callback = e.args[0]?.value;
    if (callback?.k !== "arrow" || this.callbackTypes.has(callback)) return;
    const list = this.inferType(e.callee.object, scope);
    if (!list?.name || !list.array) return;
    const item = itemType(list);
    if (ITEM_CALLBACKS.has(e.callee.prop)) this.callbackTypes.set(callback, [item, T("num"), list]);
    else if (e.callee.prop === "sort" || e.callee.prop === "toSorted") this.callbackTypes.set(callback, [item, item]);
    else if (e.callee.prop === "reduce" || e.callee.prop === "reduceRight") this.callbackTypes.set(callback, [undefined, item, T("num")]);
  }

  private inferListCall(e: Extract<Expr, { k: "call" }>, scope: Scope): TypeRef | undefined {
    if (!this.typed || e.callee.k !== "member") return undefined;
    const list = this.inferType(e.callee.object, scope);
    if (!list?.name || !list.array) return undefined;
    const { prop } = e.callee;
    if (SAME_LIST.has(prop)) return present(list);
    if (ONE_ITEM.has(prop)) return maybe(itemType(list));
    if (prop === "some" || prop === "every" || prop === "includes") return T("bool");
    if (prop === "findIndex" || prop === "indexOf" || prop === "findLastIndex" || prop === "lastIndexOf") return T("num");
    const callback = e.args[0]?.value;
    if (prop !== "map" || callback?.k !== "arrow" || Array.isArray(callback.body)) return undefined;
    this.typeCallbacks(e, scope);
    const inner = new Scope(scope, "function");
    callback.params.forEach((p, i) => inner.define(p.name, { kind: "local", js: p.name, type: p.type ?? this.callbackTypes.get(callback)?.[i] }));
    const result = this.inferType(callback.body, inner);
    return result?.name && !result.nullable ? listType(result) : undefined;
  }

  private checkBinary(e: Extract<Expr, { k: "binary" }>, scope: Scope): void {
    if (!["==", "!=", "<", ">", "<=", ">="].includes(e.op)) return;
    const l = this.inferType(e.left, scope);
    const r = this.inferType(e.right, scope);
    if (this.typed && (e.op === "==" || e.op === "!=")) {
      this.checkValue(l, e.right);
      this.checkValue(r, e.left);
    }
    if (!l || !r || l.array || r.array || l.nullable || r.nullable) return;
    const isNum = (t: TypeRef): boolean => t.base === "num" || t.base === "int";
    if ((isNum(l) && r.base === "str") || (l.base === "str" && isNum(r))) {
      this.fail("E0401", `Cannot compare ${typeName(l)} and ${typeName(r)} with '${e.op}'`, e.loc, "Convert one side first, e.g. Number(value) or String(value)");
    }
  }

  inferType(e: Expr, scope: Scope): TypeRef | undefined {
    switch (e.k) {
      case "lit":
        if (typeof e.value === "string") return T("str");
        if (typeof e.value === "number") return T("num");
        if (typeof e.value === "boolean") return T("bool");
        return undefined;
      case "tpl":
        return T("str");
      case "id": {
        const b = scope.lookup(e.name);
        return b?.type;
      }
      case "binary": {
        if (["==", "!=", "<", ">", "<=", ">="].includes(e.op)) return T("bool");
        if (e.op === "+") {
          const l = this.inferType(e.left, scope);
          const r = this.inferType(e.right, scope);
          if ((l?.base === "str" && !l.array) || (r?.base === "str" && !r.array)) return T("str");
          if (l && r && (l.base === "num" || l.base === "int") && (r.base === "num" || r.base === "int") && !l.array && !r.array) return T("num");
          return undefined;
        }
        if (["-", "*", "/", "%", "**"].includes(e.op)) return T("num");
        if (e.op === "??") {
          const l = this.inferType(e.left, scope);
          return l?.name ? present(l) : undefined;
        }
        return undefined;
      }
      case "unary":
        if (e.op === "!") return T("bool");
        if (e.op === "-" || e.op === "+") return T("num");
        if (e.op === "typeof") return T("str");
        if (e.op === "await") {
          const type = this.inferType(e.arg, scope);
          return type?.name ? type : undefined;
        }
        return undefined;
      case "cond": {
        const a = this.inferType(e.then, scope);
        const b = this.inferType(e.else, scope);
        return a && b && typeName(a) === typeName(b) ? a : undefined;
      }
      case "array": {
        if (!e.items.length) return undefined;
        const first = this.inferType(e.items[0].value, scope);
        if (!first || e.items.some(i => i.spread || typeName(this.inferType(i.value, scope) ?? T("any")) !== typeName(first))) return T("any", 1);
        return { ...first, array: first.array + 1 };
      }
      case "object":
        return T("obj");
      case "call": {
        const b = this.calleeBinding(e.callee, scope);
        if (b?.fn?.returnType && b.fn.returnType.base !== "void") return b.fn.returnType;
        const listed = this.inferListCall(e, scope);
        if (listed) return listed;
        if (e.callee.k === "member" && ["toUpperCase", "toLowerCase", "trim", "join", "toFixed", "padStart", "padEnd", "slice", "replace", "toString"].includes(e.callee.prop)) {
          const ot = this.inferType(e.callee.object, scope);
          if (e.callee.prop === "slice" && ot?.array) return ot;
          if (e.callee.prop !== "slice" || ot?.base === "str") return T("str");
        }
        return undefined;
      }
      case "member": {
        const member = this.namespaceMember(e, scope);
        if (member) return member.type;
        if (this.typed && e.prop !== "length") {
          const owner = this.inferType(e.object, scope);
          const type = fieldOf(owner, e.prop)?.type;
          return type && (e.optional || owner?.nullable) ? maybe(type) : type;
        }
        if (e.prop === "length") {
          const field = this.typed ? fieldOf(this.inferType(e.object, scope), "length") : undefined;
          return field?.type ?? T("num");
        }
        return undefined;
      }
      case "index": {
        const list = this.typed ? this.inferType(e.object, scope) : undefined;
        return list?.name && list.array ? itemType(list) : undefined;
      }
      default:
        return undefined;
    }
  }

  private checkValue(target: TypeRef | undefined, value: Expr): void {
    const values = target?.array ? undefined : definition(target)?.values;
    if (!target || !values || value.k !== "lit" || value.value === null || values.includes(value.value as string)) return;
    const close = typeof value.value === "string" ? suggest(value.value, values.map(String)) : undefined;
    this.fail("E0404", `${JSON.stringify(value.value)} is not one of the values of ${target.name}`, value.loc, close ? `Did you mean "${close}"?` : `Values: ${values.map(v => JSON.stringify(v)).join(", ")}`);
  }

  private checkFields(target: TypeRef, value: Extract<Expr, { k: "object" }>, scope: Scope): void {
    const fields = definition(target)?.fields;
    if (!fields) return;
    for (const p of value.props) {
      if (p.spread || p.computedKey) continue;
      const field = fieldOf(target, p.key);
      if (!field) {
        const close = suggest(p.key, fields.map(f => f.name));
        this.fail("E0405", `Type '${target.name}' has no field '${p.key}'`, p.loc, close ? `Did you mean '${close}'?` : `Fields: ${fields.map(f => f.name).join(", ")}`);
      }
      this.checkAssignable(field.type, p.value, scope, p.loc, `field '${p.key}' of ${target.name}`);
    }
    if (value.props.some(p => p.spread || p.computedKey)) return;
    const missing = fields.filter(f => !f.type.nullable && !value.props.some(p => p.key === f.name));
    if (missing.length) this.fail("E0406", `Missing ${missing.map(f => `'${f.name}'`).join(", ")} for type '${target.name}'`, value.loc, `Add ${missing.map(f => `${f.name}: ${exampleValue(f.type)}`).join(", ")}, or make the field optional in the type: ${typeName(missing[0].type)}? ${missing[0].name}`);
  }

  private checkAssignable(target: TypeRef, value: Expr, scope: Scope, loc: Loc, what: string): void {
    if (target.name) {
      if (value.k === "cond") {
        this.checkAssignable(target, value.then, scope, value.then.loc, what);
        this.checkAssignable(target, value.else, scope, value.else.loc, what);
        return;
      }
      this.checkValue(target, value);
      if (target.array && value.k === "array") {
        for (const i of value.items) if (!i.spread) this.checkAssignable(itemType(target), i.value, scope, i.value.loc, "the item");
      } else if (!target.array && value.k === "object") this.checkFields(target, value, scope);
    }
    if (value.k === "lit" && value.value === null) {
      if (!target.nullable && target.base !== "obj" && target.base !== "any" && target.array === 0) {
        this.diagnostics.warn("W0401", `Assigning null to non-nullable ${typeName(target)} ${what}`, loc, `Declare it as '${typeName(target)}?' to allow null`);
      }
      return;
    }
    const actual = this.inferType(value, scope);
    if (!actual) return;
    if (target.base === "ui" || target.base === "void") return;
    if (!sameKind(target, actual)) {
      const fix = target.base === "str" && target.array === 0 && (actual.base === "num" || actual.base === "bool") && actual.array === 0
        ? "Convert it with String(value), or write the value in quotes"
        : target.base === "num" && target.array === 0 && actual.base === "str" && actual.array === 0
          ? "Convert it with Number(value), or write the number without quotes"
          : `Pass a ${typeName(target)} value${target.nullable ? " or null" : ""}`;
      this.fail("E0403", `Type mismatch: cannot assign ${typeName(actual)} to ${typeName(target)} ${what}`, loc, fix);
    }
  }
}

/** The text of a literal attribute value, or null when the attribute is left out. */
function attrText(name: string, value: string | number | boolean | null): string | null {
  if (typeof value === "boolean" && ENUMERATED_ATTR.test(name)) return String(value);
  if (value === null || value === false) return null;
  return value === true ? "" : String(value);
}

function defaultFor(t?: TypeRef): string {
  if (!t) return "null";
  if (t.name) return JSON.stringify(startValue(t));
  if (t.nullable) return "null";
  if (t.array) return "[]";
  switch (t.base) {
    case "str": return "\"\"";
    case "num":
    case "int": return "0";
    case "bool": return "false";
    default: return "null";
  }
}

function isLiteralObject(e: Expr): e is Extract<Expr, { k: "object" }> {
  return e.k === "object" && e.props.every(p => !p.spread && !p.computedKey && p.value.k === "lit");
}

function kebabCss(name: string): string {
  return name.replace(/^(Webkit|Moz|Ms)/, m => "-" + m.toLowerCase()).replace(/[A-Z]/g, m => "-" + m.toLowerCase());
}

function literalObjectToCss(e: Extract<Expr, { k: "object" }>): string {
  return e.props
    .filter(p => p.value.k === "lit" && p.value.value !== null && p.value.value !== false)
    .map(p => `${kebabCss(p.key)}: ${String((p.value as { value: unknown }).value)}`)
    .join("; ");
}

function exprHasAwait(e: Expr): boolean {
  switch (e.k) {
    case "unary": return e.op === "await" || exprHasAwait(e.arg);
    case "binary": return exprHasAwait(e.left) || exprHasAwait(e.right);
    case "assign": return exprHasAwait(e.value);
    case "cond": return exprHasAwait(e.test) || exprHasAwait(e.then) || exprHasAwait(e.else);
    case "call": return exprHasAwait(e.callee) || e.args.some(a => exprHasAwait(a.value));
    case "member": return exprHasAwait(e.object);
    case "index": return exprHasAwait(e.object) || exprHasAwait(e.index);
    case "array": return e.items.some(i => exprHasAwait(i.value));
    case "object": return e.props.some(p => exprHasAwait(p.value));
    case "tpl": return e.parts.some(p => typeof p !== "string" && exprHasAwait(p));
    default: return false;
  }
}

export function containsAwait(stmts: Stmt[]): boolean {
  return stmts.some(s => {
    switch (s.k) {
      case "expr": return exprHasAwait(s.expr);
      case "var": return !!s.decl.init && exprHasAwait(s.decl.init);
      case "if": return exprHasAwait(s.test) || containsAwait(s.then) || (!!s.else && containsAwait(s.else));
      case "for": return exprHasAwait(s.iter) || containsAwait(s.body);
      case "while": return exprHasAwait(s.test) || containsAwait(s.body);
      case "try": return containsAwait(s.body) || containsAwait(s.handler ?? []) || containsAwait(s.finalizer ?? []);
      case "throw": return exprHasAwait(s.value);
      case "return": return !!s.value && exprHasAwait(s.value);
      default: return false;
    }
  });
}

function indent(code: string): string {
  return code.split("\n").map(l => (l ? "  " + l : l)).join("\n");
}

function parseInlineExpr(src: string, loc: Loc): Expr {
  const parser = Parser.fromTokens(tokenize(src, loc.file, loc), loc.file);
  return parser.parseExpr();
}

export function compileModule(file: SinthFile, imports: ResolvedImport[], opts: CodegenOptions): ModuleOutput {
  return new ModuleCompiler(file, imports, opts).compile();
}

export function compileProgram(file: SinthFile, imports: ResolvedImport[], opts: CodegenOptions, known?: Known): { js: string; map: SourceMap; imports: string; diagnostics: DiagnosticBag } {
  const compiler = new ModuleCompiler(file, imports, { ...opts, plain: true, sourcemap: !known });
  return { ...extractMap(compiler.compileProgram(known), file.path, file.source), imports: compiler.keptImports.join("\n"), diagnostics: compiler.diagnostics };
}

export { isStatementExpr };

/** myFunction(str greeting, num count = 0): a function's parameters as the caller sees them. */
function signatureOf(name: string, params: Param[]): string {
  return `${name}(${params.map(p => (p.rest ? "..." : "") + (p.type ? typeName(p.type) + " " : "") + p.name + (p.defaultValue && !(p.defaultValue.k === "lit" && p.defaultValue.value === null && p.type?.nullable) ? " = ..." : "")).join(", ")})`;
}

/** A sensible default to suggest for a parameter of this type. */
function exampleValue(t?: TypeRef): string {
  if (!t) return "null";
  if (t.nullable) return "null";
  if (t.array > 0) return "[]";
  if (t.name) return definition(t)?.values ? JSON.stringify(startValue(t)) : "{ ... }";
  switch (t.base) {
    case "str": return '""';
    case "num":
    case "int": return "0";
    case "bool": return "false";
    default: return "null";
  }
}
