import * as path from "path";
import { ComponentDecl, FunctionDecl, ImportDecl, Param, SinthFile, TypeRef, VarDecl } from "../compiler/ast";
import { KNOWN_EVENTS } from "../compiler/codegen";
import { Diagnostic, Loc, SinthError } from "../compiler/diagnostics";
import { ELEMENTS } from "../compiler/elements";
import { parseProgram, parseSinth } from "../compiler/parser";
import { checkFile } from "../project/build";
import { Project } from "../project/project";
import { format } from "./format";
import { ATTRIBUTES, ELEMENT_NOTES, KEYWORDS, METADATA, MODIFIERS, TYPES } from "./words";

export type SymbolKind = "component" | "function" | "variable" | "constant" | "parameter" | "type" | "import" | "element" | "keyword" | "attribute" | "event";

export interface Place {
  line: number;
  col: number;
}

export interface Declared {
  name: string;
  kind: SymbolKind;
  detail: string;
  loc: Loc;
  from: Place;
  to: Place;
  module?: ImportDecl;
  original?: string;
  internal?: boolean;
}

export interface Suggestion {
  name: string;
  kind: SymbolKind;
  detail?: string;
  doc?: string;
  insert?: string;
}

interface Parsed {
  text: string;
  file: SinthFile;
  symbols: Declared[];
}

const NAME = /[A-Za-z_$][\w$]*(?:-[A-Za-z_][\w]*)*/g;
const START: Place = { line: 1, col: 1 };
const END: Place = { line: Number.MAX_SAFE_INTEGER, col: 1 };

const before = (a: Place, b: Place): boolean => a.line < b.line || (a.line === b.line && a.col <= b.col);

function typeText(type: TypeRef | undefined): string {
  return type ? `${type.name ?? type.base}${"[]".repeat(type.array)}${type.nullable ? "?" : ""}` : "";
}

function lineStarts(text: string): number[] {
  const starts = [0];
  for (let i = text.indexOf("\n"); i !== -1; i = text.indexOf("\n", i + 1)) starts.push(i + 1);
  return starts;
}

function signature(source: string, starts: number[], decl: FunctionDecl | ComponentDecl): string {
  const from = starts[decl.loc.line - 1] + decl.loc.col - 1;
  let depth = 0;
  let quote = "";
  for (let i = from; i < source.length; i++) {
    const ch = source[i];
    if (quote) {
      if (ch === "\\") i++;
      else if (ch === quote) quote = "";
    } else if (ch === "\"" || ch === "'" || ch === "`") quote = ch;
    else if (ch === "(" || ch === "[") depth++;
    else if (ch === ")" || ch === "]") depth--;
    else if (ch === "{" && depth === 0) return source.slice(from, i).replace(/\s+/g, " ").trim();
    else if (ch === "{") depth++;
    else if (ch === "}") depth--;
  }
  return decl.name;
}

function nameAfter(lines: string[], loc: Loc, name: string): Loc {
  for (let line = loc.line; line <= Math.min(loc.line + 1, lines.length); line++) {
    const from = line === loc.line ? loc.col - 1 : 0;
    const at = lines[line - 1].slice(from).search(new RegExp(`(?<![\\w$-])${name.replace(/[\\$]/g, "\\$&")}(?![\\w$])`));
    if (at !== -1) return { file: loc.file, line, col: from + at + 1 };
  }
  return loc;
}

function collect(file: SinthFile, source: string): Declared[] {
  const found: Declared[] = [];
  const lines = source.split(/\r?\n/);
  const starts = lineStarts(source);
  const add = (name: string, kind: SymbolKind, detail: string, loc: Loc, scope: [Place, Place], extra?: Partial<Declared>): void => {
    found.push({ name, kind, detail, loc: nameAfter(lines, loc, name), from: scope[0], to: scope[1], ...extra });
  };
  const variable = (decl: VarDecl, scope: [Place, Place]): void => {
    add(decl.name, decl.kind === "const" ? "constant" : "variable", [decl.persist && "persist", decl.kind, typeText(decl.type), decl.name].filter(Boolean).join(" "), decl.loc, scope);
  };
  const params = (list: Param[], scope: [Place, Place]): void => {
    for (const p of list) add(p.name, "parameter", [p.bindable && "bind", typeText(p.type), p.name].filter(Boolean).join(" "), p.loc, scope);
  };
  const isLoc = (value: unknown): value is Loc => !!value && typeof value === "object" && "line" in value;
  const walk = (value: unknown, scope: [Place, Place]): void => {
    if (Array.isArray(value)) {
      for (const entry of value) walk(entry, scope);
      return;
    }
    if (!value || typeof value !== "object" || isLoc(value)) return;
    const node = value as Record<string, unknown> & { k?: string; loc?: Loc };
    if (node.k === "var") variable(node.decl as VarDecl, scope);
    if (node.k === "arrow") params(node.params as Param[], scope);
    if (node.k === "for") for (const name of node.names as string[]) add(name, "variable", `for ${name}`, node.loc as Loc, scope);
    if (node.k === "await" && node.name) add(node.name as string, "variable", `then ${node.name as string}`, node.loc as Loc, scope);
    for (const taken of (node.takes as SinthFile["imports"][number]["named"] | undefined) ?? []) add(taken.alias, "variable", `with ${taken.name === taken.alias ? taken.name : `${taken.name} as ${taken.alias}`}`, taken.loc, scope);
    for (const [key, child] of Object.entries(node)) if (key !== "loc" && key !== "end" && key !== "decl") walk(child, scope);
    if (node.k === "var") walk((node.decl as VarDecl).init, scope);
  };
  const fn = (decl: FunctionDecl, outer: [Place, Place]): void => {
    add(decl.name, "function", signature(source, starts, decl), decl.loc, outer);
    const scope: [Place, Place] = [decl.loc, decl.end ?? outer[1]];
    params(decl.params, scope);
    walk(decl.body, scope);
    walk(decl.view, scope);
  };
  const body = (owner: SinthFile | ComponentDecl, scope: [Place, Place]): void => {
    for (const decl of owner.vars) {
      variable(decl, scope);
      walk(decl.init, scope);
    }
    for (const decl of owner.functions) fn(decl, scope);
    for (const given of owner.injects) add(given.name, "variable", ["inject", typeText(given.type), given.name].filter(Boolean).join(" "), given.loc, scope);
    walk([owner.body, owner.lifecycle, owner.watchers, owner.provides], scope);
  };
  const page: [Place, Place] = [START, END];
  for (const decl of file.imports) {
    const from = `from "${decl.source}"`;
    if (decl.defaultName) add(decl.defaultName, "import", `import ${decl.defaultName} ${from}`, decl.loc, page, { module: decl, original: "default" });
    if (decl.namespace) add(decl.namespace, "import", `import * as ${decl.namespace} ${from}`, decl.loc, page, { module: decl, original: "*" });
    for (const spec of decl.named) add(spec.alias, "import", `import { ${spec.name} } ${from}`, spec.loc, page, { module: decl, original: spec.name });
  }
  for (const decl of file.types) {
    const shape = decl.values ? `= ${decl.values.map(v => JSON.stringify(v)).join(" | ")}` : `{ ${(decl.fields ?? []).map(f => `${typeText(f.type)} ${f.name}`).join("  ")} }`;
    add(decl.name, "type", `type ${decl.name} ${shape}`, decl.loc, page);
  }
  for (const name of file.externs) add(name.name, "variable", `extern ${name.name}`, name.loc, page);
  for (const decl of file.components) {
    add(decl.name, "component", signature(source, starts, decl), decl.loc, page, { internal: !decl.exported });
    const scope: [Place, Place] = [decl.loc, decl.end ?? END];
    params(decl.params, scope);
    body(decl, scope);
  }
  body(file, page);
  walk(file.program, page);
  for (const name of file.hidden ?? []) for (const s of found) if (s.name === name && s.from === START) s.internal = true;
  return found;
}

export function wordAt(text: string, at: Place): { word: string; from: number; to: number; line: string } | undefined {
  const line = text.split(/\r?\n/)[at.line - 1] ?? "";
  for (const match of line.matchAll(NAME)) {
    if (match.index <= at.col - 1 && at.col - 1 <= match.index + match[0].length) return { word: match[0], from: match.index + 1, to: match.index + match[0].length + 1, line };
  }
  return undefined;
}

export function openCall(text: string): { name: string; inside: string } | undefined {
  const closed: string[] = [];
  let quote = "";
  const quotes: boolean[] = [];
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quote) {
      if (ch === "\\") quotes[i++] = true;
      else if (ch === quote) quote = "";
      quotes[i] = true;
    } else if (ch === "\"" || ch === "`") {
      quote = ch;
      quotes[i] = true;
    }
    if (ch === "\n" && quote === "\"") quote = "";
  }
  if (quote) return undefined;
  for (let i = text.length - 1; i >= 0; i--) {
    if (quotes[i]) continue;
    const ch = text[i];
    if (ch === ")" || ch === "]" || ch === "}") closed.push(ch);
    else if (ch === "(" || ch === "[" || ch === "{") {
      if (closed.length) closed.pop();
      else if (ch !== "(") return undefined;
      else {
        const name = /([A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)?)\s*$/.exec(text.slice(0, i))?.[1];
        return name ? { name, inside: text.slice(i + 1) } : undefined;
      }
    }
  }
  return undefined;
}

export class LanguageService {
  private readonly good = new Map<string, Parsed>();

  constructor(readonly project: Project) {}

  update(file: string, text: string | undefined): void {
    this.project.setUnsaved(file, text);
    this.project.onlyEdited([file]);
    this.project.invalidate();
    this.parse(file);
  }

  diagnostics(file: string): Diagnostic[] {
    return checkFile(this.project, file);
  }

  format(file: string): string {
    return format(this.project.sourceOf(file), file);
  }

  private parse(file: string, typing?: number): Parsed | undefined {
    let text: string;
    try {
      text = this.project.sourceOf(file);
    } catch {
      return undefined;
    }
    const known = this.good.get(file);
    if (known?.text === text) return known;
    const result = this.read(file, text) ?? known ?? this.readAround(file, text, typing);
    if (result) this.good.set(file, result);
    return result;
  }

  private read(file: string, text: string, failed?: (line: number) => void): Parsed | undefined {
    for (const read of [parseSinth, parseProgram]) {
      try {
        const parsed = read(text, file);
        return { text, file: parsed, symbols: collect(parsed, text) };
      } catch (err) {
        if (!(err instanceof SinthError)) throw err;
        if (read === parseSinth) failed?.(err.loc?.line ?? 0);
      }
    }
    return undefined;
  }

  private readAround(file: string, text: string, typing = 0): Parsed | undefined {
    const lines = text.split("\n");
    const without = this.read(file, lines.map((line, i) => (i === typing - 1 ? "" : line)).join("\n"));
    if (without) return { ...without, text: "" };
    for (let attempt = 0; attempt < 5; attempt++) {
      let broken = 0;
      const result = this.read(file, lines.join("\n"), line => (broken = line));
      if (result) return { ...result, text: "" };
      while (broken > 0 && !lines[broken - 1]?.trim()) broken--;
      if (!broken) return undefined;
      lines[broken - 1] = "";
    }
    return undefined;
  }

  symbols(file: string): Declared[] {
    return (this.parse(file)?.symbols ?? []).filter(s => s.kind !== "import" && s.kind !== "parameter");
  }

  private visible(file: string, at: Place): Declared[] {
    const all = (this.parse(file)?.symbols ?? []).filter(s => before(s.from, at) && before(at, s.to));
    const best = new Map<string, Declared>();
    for (const s of all) {
      const known = best.get(s.name);
      const narrower = known && (before(known.from, s.from) && (known.from.line !== s.from.line || known.from.col !== s.from.col));
      if (!known || narrower || (known.from.line === s.from.line && known.from.col === s.from.col && before(s.loc, at))) best.set(s.name, s);
    }
    return [...best.values()];
  }

  private targetOf(file: string, decl: ImportDecl): string | undefined {
    const parsed = this.parse(file);
    if (!parsed) return undefined;
    try {
      const target = this.project.resolveImport(decl, parsed.file).specifier;
      return path.isAbsolute(target) ? target : undefined;
    } catch {
      return undefined;
    }
  }

  private exportsOf(file: string, decl: ImportDecl): Declared[] {
    const target = this.targetOf(file, decl);
    if (!target?.endsWith(".sinth")) return [];
    return (this.parse(target)?.symbols ?? []).filter(s => s.from === START && s.kind !== "import" && !s.internal);
  }

  private find(file: string, at: Place): Declared | undefined {
    const found = wordAt(this.project.sourceOf(file), at);
    if (!found) return undefined;
    const owner = /([A-Za-z_$][\w$]*)\.$/.exec(found.line.slice(0, found.from - 1))?.[1];
    const visible = this.visible(file, at);
    const direct = visible.find(s => s.name === (owner ?? found.word));
    if (!direct?.module) return owner ? undefined : direct;
    if (owner) return direct.original === "*" ? this.exportsOf(file, direct.module).find(s => s.name === found.word) : undefined;
    const target = this.targetOf(file, direct.module);
    if (direct.original === "*") return target ? { ...direct, loc: { file: target, line: 1, col: 1 } } : direct;
    const exported = this.exportsOf(file, direct.module);
    const name = direct.original === "default" ? path.basename(target ?? "", ".sinth") : direct.original;
    return exported.find(s => s.name === name) ?? (target ? { ...direct, loc: { file: target, line: 1, col: 1 } } : direct);
  }

  definition(file: string, at: Place): Loc | undefined {
    return this.find(file, at)?.loc;
  }

  hover(file: string, at: Place): { code?: string; text?: string } | undefined {
    const found = wordAt(this.project.sourceOf(file), at);
    if (!found) return undefined;
    const known = this.find(file, at);
    if (known) return { code: known.detail };
    const { word, line } = found;
    if (line[found.from - 2] === ".") return Object.hasOwn(MODIFIERS, word) && /\bon[A-Z]\w*(\.\w+)*\.$/.test(line.slice(0, found.from - 1)) ? { text: MODIFIERS[word] } : undefined;
    if (Object.hasOwn(ELEMENT_NOTES, word)) return { text: ELEMENT_NOTES[word] };
    if (Object.hasOwn(ELEMENTS, word)) return { code: `<${ELEMENTS[word].tag}>` };
    if (/^\s*=(?!=)/.test(line.slice(found.to - 1)) && Object.hasOwn(METADATA, word)) return { text: METADATA[word] };
    if (/^\s*:/.test(line.slice(found.to - 1)) && Object.hasOwn(ATTRIBUTES, word)) return { text: ATTRIBUTES[word] };
    const doc = Object.hasOwn(KEYWORDS, word) ? KEYWORDS[word] : Object.hasOwn(TYPES, word) ? TYPES[word] : undefined;
    return doc ? { text: doc } : undefined;
  }

  complete(file: string, at: Place): Suggestion[] {
    const text = this.project.sourceOf(file);
    const offset = (lineStarts(text)[at.line - 1] ?? 0) + at.col - 1;
    const typed = /[\w$]*$/.exec(text.slice(0, offset))?.[0] ?? "";
    const head = text.slice(0, offset - typed.length);
    this.parse(file, at.line);
    const visible = this.visible(file, at);
    if (head.endsWith(".")) {
      if (/\bon[A-Z]\w*(\.\w+)*\.$/.test(head)) return Object.entries(MODIFIERS).map(([name, doc]) => ({ name, kind: "attribute", doc }));
      const owner = /([A-Za-z_$][\w$]*)\.$/.exec(head)?.[1];
      const module = visible.find(s => s.name === owner && s.original === "*")?.module;
      if (module) return this.exportsOf(file, module).map(s => ({ name: s.name, kind: s.kind, detail: s.detail }));
      return owner === "Html" ? Object.keys(ELEMENTS).map(name => ({ name, kind: "element", detail: `<${ELEMENTS[name].tag}>` })) : [];
    }
    const call = openCall(head);
    if (call && /(^|,)\s*$/.test(call.inside)) {
      const given = new Set([...call.inside.matchAll(/([A-Za-z_$][\w$]*)\s*:/g)].map(m => m[1]));
      const named = this.parametersOf(file, visible, call.name).filter(p => !given.has(p.name));
      const element = call.name.replace(/^Html\./, "");
      const plain = !named.length && Object.hasOwn(ELEMENTS, element);
      const attributes: Suggestion[] = plain ? Object.entries(ATTRIBUTES).filter(([name]) => !given.has(name)).map(([name, doc]) => ({ name, kind: "attribute", doc, insert: `${name}: ` })) : [];
      const events: Suggestion[] = /^[A-Z]/.test(call.name) ? KNOWN_EVENTS.filter(name => !given.has(name)).map(name => ({ name, kind: "event", insert: `${name}: ` })) : [];
      return [...named, ...attributes, ...events, ...this.names(visible)];
    }
    const elements: Suggestion[] = call ? [] : [...Object.keys(ELEMENTS), ...Object.keys(ELEMENT_NOTES)].filter((name, i, all) => all.indexOf(name) === i && !visible.some(s => s.name === name))
      .map(name => ({ name, kind: "element", detail: ELEMENTS[name] ? `<${ELEMENTS[name].tag}>` : undefined, doc: ELEMENT_NOTES[name] }));
    const words: Suggestion[] = Object.entries({ ...KEYWORDS, ...TYPES }).map(([name, doc]) => ({ name, kind: "keyword", doc }));
    const meta: Suggestion[] = /(^|\n)[ \t]*$/.test(head) && this.parse(file)?.file.isPage !== false && !call ? Object.entries(METADATA).map(([name, doc]) => ({ name, kind: "keyword", doc, insert: `${name} = ` })) : [];
    return [...this.names(visible), ...elements, ...words, ...meta.filter(m => !visible.some(s => s.name === m.name))];
  }

  private names(visible: Declared[]): Suggestion[] {
    return visible.map(s => ({ name: s.name, kind: s.kind, detail: s.detail }));
  }

  private parametersOf(file: string, visible: Declared[], called: string): Suggestion[] {
    const [owner, member] = called.split(".");
    const direct = visible.find(s => s.name === owner);
    const target = direct?.module
      ? this.exportsOf(file, direct.module).find(s => s.name === (member ?? (direct.original === "default" ? path.basename(direct.module?.source ?? "", ".sinth") : direct.original)))
      : member ? undefined : direct;
    if (!target || (target.kind !== "component" && target.kind !== "function")) return [];
    const from = this.parse(target.loc.file);
    const decl = from && [...from.file.components, ...from.file.functions].find(d => d.name === target.name);
    return (decl?.params ?? []).map(p => ({ name: p.name, kind: "parameter", detail: [p.bindable && "bind", typeText(p.type), p.name].filter(Boolean).join(" "), insert: `${p.name}: ` }));
  }
}
