import {
  Arg, ArrayItem, AssignOp, Attr, AwaitNode, BinaryOp, CatchBranch, ComponentDecl, ElementNode, Expr, ForNode, FunctionDecl, IfBranch, IfNode,
  ImportDecl, ImportKind, ImportSpecifier, Inject, Lifecycle, MatchCases, MetaEntry, Node, ObjectProp, Param, Provide, ScriptBlock, SinthFile, SlotFill, Stmt,
  StyleBlock, Transition, TRANSITIONS, TryNode, TYPE_NAMES, TypeDecl, TypeRef, VarDecl, Watcher, BaseType,
} from "./ast";
import { Loc, SinthError, registerSource, suggest } from "./diagnostics";
import { Token, tokenize } from "./lexer";

export const META_KEYS: ReadonlySet<string> = new Set([
  "title", "descr", "description", "fav", "favicon", "lang", "charset", "viewport", "author", "keywords", "robots",
  "themeColor", "colorScheme", "canonical", "generator", "manifest", "appleTouchIcon", "base", "bodyClass", "htmlClass", "paths", "jsonLd", "preload",
]);

export function isMetaKey(key: string): boolean {
  return META_KEYS.has(key) || /^(og|twitter)[A-Z]/.test(key);
}

const CAPITALIZED_JS_CALLABLES: ReadonlySet<string> = new Set([
  "String", "Number", "Boolean", "BigInt", "Symbol", "Array", "Object", "Date", "Error", "RegExp", "Promise",
]);

const CAPITALIZED_JS_VALUES: ReadonlySet<string> = new Set(["Infinity", "NaN"]);

const RESERVED: ReadonlySet<string> = new Set([
  "break", "case", "catch", "class", "const", "continue", "debugger", "default", "delete", "do", "else", "enum", "export",
  "extends", "false", "finally", "for", "function", "if", "import", "in", "instanceof", "new", "null", "return", "super",
  "switch", "this", "throw", "true", "try", "typeof", "var", "void", "while", "with", "yield", "let", "static", "await",
  "implements", "interface", "package", "private", "protected", "public", "and", "or", "not", "arguments", "eval",
]);

const ASSIGN_OPS: ReadonlySet<string> = new Set(["=", "+=", "-=", "*=", "/=", "%=", "**=", "??=", "&&=", "||="]);

interface DestructuringPattern {
  array: boolean;
  items: { name: string; key?: string; index?: number; defaultValue?: Expr; rest: boolean; loc: Loc }[];
}

type BodyOwner = {
  vars: VarDecl[];
  functions: FunctionDecl[];
  styles: StyleBlock[];
  scripts: ScriptBlock[];
  lifecycle: Lifecycle[];
  watchers: Watcher[];
  provides: Provide[];
  injects: Inject[];
};

const FUNCTION_WORDS = ["fn", "func", "fun", "def"];
const TYPE_WORDS = ["struct", "interface", "enum"];
const FOREIGN_TYPES: Readonly<Record<string, string>> = {
  string: "str", text: "str", char: "str", number: "num", float: "num", double: "num", integer: "num", long: "num", boolean: "bool", object: "obj", dict: "obj", map: "obj", array: "any[]", list: "any[]", func: "fn", callback: "fn",
};

export class Parser {
  private pos = 0;
  private readonly tokens: Token[];
  private readonly typeRefs: { ref: TypeRef; loc: Loc }[] = [];

  constructor(private readonly source: string, private readonly file: string) {
    registerSource(file, source);
    this.tokens = tokenize(source, file);
  }

  static fromTokens(tokens: Token[], file: string): Parser {
    const p = Object.create(Parser.prototype) as Parser;
    Object.assign(p, { pos: 0, tokens, file, source: "", typeRefs: [] });
    return p;
  }

  private peek(offset = 0): Token {
    return this.tokens[Math.min(this.pos + offset, this.tokens.length - 1)];
  }

  private get tok(): Token {
    return this.peek();
  }

  private next(): Token {
    const t = this.tokens[this.pos];
    if (this.pos < this.tokens.length - 1) this.pos++;
    return t;
  }

  private isPunct(value: string, offset = 0): boolean {
    const t = this.peek(offset);
    return t.kind === "punct" && t.value === value;
  }

  private isIdent(value?: string, offset = 0): boolean {
    const t = this.peek(offset);
    return t.kind === "ident" && (value === undefined || t.value === value);
  }

  private eat(value: string): boolean {
    if (this.isPunct(value)) {
      this.next();
      return true;
    }
    return false;
  }

  private eatIdent(value: string): boolean {
    if (this.isIdent(value)) {
      this.next();
      return true;
    }
    return false;
  }

  private describe(t: Token): string {
    if (t.kind === "eof") return "end of file";
    if (t.kind === "string") return `string "${t.value}"`;
    if (t.kind === "raw") return "block";
    return `'${t.value}'`;
  }

  private fail(message: string, t: Token = this.tok, hint?: string, code = "E0100"): never {
    throw new SinthError(code, message, { ...t.loc, length: Math.max(1, t.end - t.start) }, hint);
  }

  private expect(value: string, context?: string): Token {
    if (!this.isPunct(value)) {
      this.fail(`Expected '${value}'${context ? " " + context : ""}, found ${this.describe(this.tok)}`);
    }
    return this.next();
  }

  private expectIdent(context: string): Token {
    if (this.tok.kind !== "ident") this.fail(`Expected ${context}, found ${this.describe(this.tok)}`);
    return this.next();
  }

  private sameLine(): boolean {
    return !this.tok.newlineBefore;
  }

  private adjacent(): boolean {
    const prev = this.tokens[this.pos - 1];
    return !!prev && prev.end === this.tok.start;
  }

  private emptyFile(): SinthFile {
    return {
      path: this.file, id: this.file.replace(/\\/g, "/"), source: this.source, isPage: false, imports: [], meta: [], externs: [], types: [], typeRefs: this.typeRefs, vars: [], functions: [],
      components: [], styles: [], scripts: [], lifecycle: [], watchers: [], provides: [], injects: [], body: [],
    };
  }

  parseProgram(): SinthFile {
    const file = this.emptyFile();
    const program: Stmt[] = file.program = [];
    while (this.tok.kind !== "eof") {
      const t = this.tok;
      if (this.startsPrivate() || (["export", "private"].includes(t.value) && t.kind === "ident" && ["function", "async", "var", "const", "type", "component"].some(k => this.isIdent(k, 1)))) this.next();
      if (this.isIdent("import") && !this.isPunct("(", 1)) file.imports.push(this.parseImport());
      else if (this.isIdent("component")) file.components.push(this.parseComponent());
      else if (this.isIdent("type") && this.peek(1).kind === "ident" && !this.peek(1).newlineBefore && (this.isPunct("{", 2) || this.isPunct("=", 2))) file.types.push(this.parseTypeDecl());
      else if (this.isIdent("function") || (this.isIdent("async") && this.isIdent("function", 1))) file.functions.push(this.parseFunction());
      else if (this.startsElement() && (this.isPunct("{", 1) || this.isPunct("(", 1))) {
        this.fail(`'${t.value}' is markup, and a program has no page to show it on`, t, "Print with print(...), or put the markup in a page and run 'sinth dev'");
      } else program.push(...this.parseStmtList());
      this.eat(";");
    }
    return file;
  }

  parseFile(): SinthFile {
    const file = this.emptyFile();
    if (this.isIdent("page") && (this.peek(1).kind === "eof" || this.peek(1).newlineBefore)) {
      throw new SinthError("E0104", "The 'page' keyword was removed", this.tok.loc,
        "Delete this line. Files in pages/ (or in the project root when there is no pages/ folder) are pages automatically");
    }
    const declared = new Set<string>();
    while (this.tok.kind !== "eof") {
      const t = this.tok;
      if (this.startsPrivate()) {
        this.next();
        const known = new Set(this.declaredIn(file));
        if (this.isIdent("type")) file.types.push(this.parseTypeDecl());
        else this.tryParseOwnerItem(file, declared);
        (file.hidden ??= []).push(...this.declaredIn(file).filter(name => !known.has(name)));
        continue;
      }
      if (t.kind === "ident") {
        switch (t.value) {
          case "import": file.imports.push(this.parseImport()); continue;
          case "extern":
            this.next();
            do {
              const n = this.expectIdent("a name after 'extern'");
              file.externs.push({ name: n.value, loc: n.loc });
            } while (this.eat(","));
            continue;
          case "private":
          case "export":
            if (t.value === "export" && (this.isIdent("type", 1) || this.isIdent("function", 1) || this.isIdent("async", 1) || this.isIdent("var", 1) || this.isIdent("const", 1))) {
              // Top-level functions and variables are always visible to importers; 'export' changes nothing.
              this.next();
              continue;
            }
            if (this.isIdent("component", 1) || this.isIdent("custom-element", 1)) {
              const exported = t.value === "export";
              this.next();
              const comp = this.isIdent("component") ? this.parseComponent() : this.parseLegacyCustomElement();
              comp.exported = exported;
              file.components.push(comp);
              continue;
            }
            break;
          case "component": file.components.push(this.parseComponent()); continue;
          case "type":
            if (this.peek(1).kind === "ident" && !this.peek(1).newlineBefore && (this.isPunct("{", 2) || this.isPunct("=", 2))) {
              file.types.push(this.parseTypeDecl());
              continue;
            }
            break;
          case "custom-element":
          case "custom":
            if (this.peek(1).kind === "ident") {
              file.components.push(this.parseLegacyCustomElement());
              continue;
            }
            break;
          default:
            break;
        }
        if (this.tryParseOwnerItem(file, declared)) continue;
        if (t.value !== "var" && this.isPunct("=", 1) && !declared.has(t.value) && isMetaKey(t.value)) {
          this.next();
          this.next();
          file.meta.push({ key: t.value, value: this.parseExpr(), loc: t.loc } satisfies MetaEntry);
          continue;
        }
      }
      file.body.push(...this.parseNode(file));
    }
    return file;
  }

  private startsPrivate(): boolean {
    if (!this.isIdent("private")) return false;
    return ["function", "var", "const", "computed", "type"].some(k => this.isIdent(k, 1)) || (this.isIdent("async", 1) && this.isIdent("function", 2)) || (this.isIdent("persist", 1) && this.isIdent("var", 2));
  }

  private declaredIn(file: SinthFile): string[] {
    return [...file.vars, ...file.functions, ...file.types].map(d => d.name);
  }

  private readonly rowDeclarations: Node[][] = [];

  private tryParseOwnerItem(owner: BodyOwner, declared?: Set<string>): boolean {
    const t = this.tok;
    if (t.kind !== "ident") return false;
    if (t.value === "var" || t.value === "const" || t.value === "computed" || (t.value === "persist" && this.isIdent("var", 1))) {
      const row = this.rowDeclarations[this.rowDeclarations.length - 1];
      for (const decl of this.parseVarDecls()) {
        if (row && !decl.persist) row.push({ k: "var", decl, loc: decl.loc });
        else owner.vars.push(decl);
        declared?.add(decl.name);
      }
      return true;
    }
    if (t.value === "function" || (t.value === "async" && this.isIdent("function", 1))) {
      owner.functions.push(this.parseFunction());
      return true;
    }
    if (t.value === "style" && this.peekPastModifiersIsRaw()) {
      owner.styles.push(this.parseStyle());
      return true;
    }
    if (t.value === "script" && this.peekPastModifiersIsRaw()) {
      owner.scripts.push(this.parseScript());
      return true;
    }
    if ((t.value === "onMount" || t.value === "onDestroy") && this.isPunct("{", 1)) {
      this.next();
      owner.lifecycle.push({ kind: t.value === "onMount" ? "mount" : "destroy", body: this.parseStmtBlock(), loc: t.loc });
      return true;
    }
    if (t.value === "watch" && !this.peek(1).newlineBefore && (this.peek(1).kind !== "punct" || this.isPunct("(", 1) || this.isPunct("[", 1) && this.peek(1).start > t.end)) {
      return this.parseWatch(owner);
    }
    const named = this.peek(1).kind === "ident" && !this.peek(1).newlineBefore;
    if (t.value === "provide" && named && this.isPunct("=", 2)) {
      this.next();
      const name = this.next().value;
      this.next();
      owner.provides.push({ name, value: this.parseExpr(), loc: t.loc });
      this.eat(";");
      return true;
    }
    if (t.value === "inject" && named) {
      this.next();
      const type = this.startsType() ? this.parseTypeRef() : undefined;
      const nameTok = this.expectIdent("the name of a provided value");
      this.checkName(nameTok);
      owner.injects.push({ name: nameTok.value, type, fallback: this.eat("=") ? this.parseExpr() : undefined, loc: t.loc });
      declared?.add(nameTok.value);
      this.eat(";");
      return true;
    }
    return false;
  }

  private parseWatch(owner: BodyOwner): boolean {
    const t = this.next();
    const expr = this.parseExpr();
    owner.watchers.push({ expr, body: this.parseStmtBlock(), loc: t.loc });
    return true;
  }

  private peekPastModifiersIsRaw(): boolean {
    for (let i = 1; i < 32; i++) {
      const t = this.peek(i);
      if (t.kind === "raw") return true;
      if (t.kind === "eof" || (t.kind === "punct" && t.value !== "=")) return false;
    }
    return false;
  }

  private readonly namespaces = new Set<string>();

  private parseImport(): ImportDecl {
    const start = this.next();
    const loc = start.loc;
    const decl: ImportDecl = { kind: "module", source: "", named: [], attrs: {}, sideEffect: false, loc };
    let forced: ImportKind | undefined;
    if (this.isIdent("lazy") && (this.isPunct("{", 1) || (this.peek(1).kind === "ident" && !this.isIdent("from", 1) && !this.isIdent("as", 1)))) {
      this.next();
      decl.lazy = true;
    } else if (this.isIdent("fetch") && !this.peek(1).newlineBefore && (this.isPunct("{", 1) || (this.peek(1).kind === "ident" && !this.isIdent("from", 1) && !this.isIdent("as", 1)))) {
      this.next();
      decl.fetched = true;
    }
    if (this.startsTypedImport()) decl.type = this.parseTypeRef();
    if (this.isIdent("css") || this.isIdent("style")) {
      this.next();
      forced = "style";
    } else if (this.isIdent("js") || this.isIdent("script")) {
      this.next();
      forced = "script";
    } else if (this.isIdent("font")) {
      this.next();
      forced = "font";
    }

    if (this.tok.kind === "string") {
      decl.source = this.next().value;
      decl.sideEffect = true;
    } else {
      if (this.eat("*")) {
        if (!this.eatIdent("as")) this.fail("Expected 'as' after '*' in import");
        decl.namespace = this.expectIdent("a namespace name").value;
        this.namespaces.add(decl.namespace);
      } else if (this.isPunct("{")) {
        decl.named = this.parseImportSpecifiers();
      } else if (this.tok.kind === "ident" && !this.isIdent("from")) {
        const name = this.next().value;
        if (this.isIdent("as")) {
          this.next();
          decl.defaultName = this.expectIdent("an alias").value;
          decl.named.push({ name, alias: decl.defaultName, loc });
          decl.defaultName = undefined;
          if (!this.isIdent("from")) {
            decl.source = name;
            decl.kind = "library";
            return decl;
          }
        } else {
          decl.defaultName = name;
        }
        if (this.eat(",")) {
          if (this.eat("*")) {
            this.eatIdent("as");
            decl.namespace = this.expectIdent("a namespace name").value;
            this.namespaces.add(decl.namespace);
          } else {
            decl.named.push(...this.parseImportSpecifiers());
          }
        }
        if (!this.isIdent("from")) {
          decl.source = name;
          decl.defaultName = undefined;
          decl.kind = "library";
          decl.sideEffect = true;
          return decl;
        }
      }
      if (!this.eatIdent("from")) this.fail(`Expected 'from' in import, found ${this.describe(this.tok)}`);
      if (this.peek().kind !== "string") this.fail("Expected a module path string after 'from'");
      decl.source = this.next().value;
    }

    let alias: string | undefined;
    if (this.isIdent("as") && decl.sideEffect) {
      this.next();
      alias = this.expectIdent("an alias").value;
      decl.sideEffect = false;
    }

    if (this.isPunct("{") && this.sameLine()) decl.attrs = this.parseImportAttrs();
    decl.kind = decl.fetched ? "json" : forced ?? classifyImport(decl.source);
    if (decl.fetched && !decl.defaultName && !decl.named.length) this.fail("'import fetch' needs a name for the data", start, 'Write: import fetch rates from "https://example.com/rates.json"');
    if (decl.type && (decl.kind !== "json" || !decl.defaultName)) this.fail("Only data can have a type in an import", start, 'Like: import Order[] orders from "./orders.json"');
    if (alias) {
      if (decl.kind === "sinth") decl.defaultName = alias;
      else decl.namespace = alias;
    }
    return decl;
  }

  private startsTypedImport(): boolean {
    if (this.tok.kind !== "ident" || this.isIdent("from")) return false;
    let i = 1;
    while (this.isPunct("[", i) && this.isPunct("]", i + 1)) i += 2;
    if (this.isPunct("?", i)) i++;
    const name = this.peek(i);
    return name.kind === "ident" && !name.newlineBefore && !["from", "as"].includes(name.value) && this.isIdent("from", i + 1);
  }

  private parseImportSpecifiers(): { name: string; alias: string; loc: Loc }[] {
    const out: { name: string; alias: string; loc: Loc }[] = [];
    this.expect("{");
    while (!this.isPunct("}")) {
      const t = this.expectIdent("an imported name");
      let alias = t.value;
      if (this.eatIdent("as")) alias = this.expectIdent("an alias").value;
      out.push({ name: t.value, alias, loc: t.loc });
      if (!this.eat(",")) break;
    }
    this.expect("}", "to close the import list");
    return out;
  }

  private parseImportAttrs(): Record<string, string | boolean> {
    const attrs: Record<string, string | boolean> = {};
    this.expect("{");
    while (!this.isPunct("}")) {
      const key = this.expectIdent("an attribute name").value;
      if (this.eat(":")) {
        const v = this.next();
        attrs[key] = v.kind === "string" ? v.value : v.value === "true" ? true : v.value === "false" ? false : v.value;
      } else {
        attrs[key] = true;
      }
      this.eat(",");
    }
    this.expect("}");
    return attrs;
  }

  parseTypeRef(): TypeRef {
    const t = this.expectIdent("a type");
    const builtin = TYPE_NAMES.has(t.value);
    if (!builtin && !/^[A-Z]/.test(t.value)) {
      this.fail(`Unknown type '${t.value}'`, t, "Valid types: str, num, bool, obj, ui, any, void, and your own types such as Todo (add [] for arrays, ? for nullable)", "E0201");
    }
    const ref: TypeRef = { base: builtin ? t.value as BaseType : "any", array: 0, nullable: false };
    if (!builtin) {
      ref.name = this.isPunct(".") && this.adjacent() && this.peek(1).kind === "ident" ? `${t.value}.${(this.next(), this.next().value)}` : t.value;
      this.typeRefs.push({ ref, loc: t.loc });
    }
    while (this.isPunct("[") && this.isPunct("]", 1) && this.adjacent()) {
      this.next();
      this.next();
      ref.array++;
    }
    if (this.isPunct("?") && this.adjacent()) {
      this.next();
      ref.nullable = true;
    }
    return ref;
  }

  private rejectForeignType(): void {
    const t = this.tok;
    if (t.kind !== "ident" || !/^[a-z]/.test(t.value)) return;
    let at = 1;
    while (this.isPunct("[", at) && this.isPunct("]", at + 1)) at += 2;
    if (this.isPunct("?", at)) at++;
    const name = this.peek(at);
    if (name.kind !== "ident" || name.newlineBefore || this.peek(1).newlineBefore || RESERVED.has(name.value) || !/^[a-z_$]/.test(name.value)) return;
    const meant = Object.hasOwn(FOREIGN_TYPES, t.value) ? FOREIGN_TYPES[t.value] : undefined;
    const suffix = Array.from({ length: at - 1 }, (_, i) => this.peek(i + 1).value).join("");
    this.fail(`Unknown type '${t.value}'`, t, meant ? `Write: ${meant}${suffix} ${name.value}` : "Valid types: str, num, bool, obj, any, fn, and your own types, which start with a capital letter", "E0201");
  }

  private startsType(): boolean {
    const t = this.tok;
    if (t.kind !== "ident") return false;
    const own = !TYPE_NAMES.has(t.value);
    if (own && !/^[A-Z]/.test(t.value)) return false;
    let at = 1;
    if (own && this.isPunct(".", 1) && this.peek(2).kind === "ident") at = 3;
    while (this.isPunct("[", at) && this.isPunct("]", at + 1)) at += 2;
    if (this.isPunct("?", at)) at++;
    const name = this.peek(at);
    return name.kind === "ident" && !(own && name.newlineBefore);
  }

  private parseTypeDecl(): TypeDecl {
    const start = this.next();
    const nameTok = this.expectIdent("a type name");
    if (!/^[A-Z]/.test(nameTok.value)) this.fail(`Type '${nameTok.value}' must start with an uppercase letter`, nameTok, `Write: type ${nameTok.value[0].toUpperCase()}${nameTok.value.slice(1)}`);
    const decl: TypeDecl = { name: nameTok.value, loc: start.loc };
    if (this.eat("=")) {
      const values: (string | number)[] = [];
      this.eat("|");
      do {
        const negative = this.eat("-");
        const v = this.next();
        if (v.kind !== "string" && v.kind !== "number") this.fail(`Expected a text or a number, found ${this.describe(v)}`, v, `A type is a list of values: type ${decl.name} = "open" | "paid", or a set of fields: type ${decl.name} { str text }`);
        const value = v.kind === "number" ? (negative ? -1 : 1) * Number(v.value.replace(/_/g, "")) : v.value;
        if (values.length && typeof values[0] !== typeof value) this.fail("The values of a type are either all texts or all numbers", v);
        if (values.includes(value)) this.fail(`'${value}' is listed twice in type '${decl.name}'`, v);
        values.push(value);
      } while (this.eat("|"));
      this.eat(";");
      decl.values = values;
      return decl;
    }
    this.expect("{", `to open type '${decl.name}'`);
    decl.fields = [];
    while (!this.isPunct("}")) {
      let type = this.startsType() ? this.parseTypeRef() : undefined;
      const field = this.next();
      if (field.kind !== "ident" && field.kind !== "string") this.fail(`Expected a field such as 'str name', found ${this.describe(field)}`, field);
      if (!type && this.eat(":")) type = this.parseTypeRef();
      if (!type) this.fail(`Field '${field.value}' of type '${decl.name}' needs a type`, field, `Write: str ${field.value}`);
      if (decl.fields.some(f => f.name === field.value)) this.fail(`Field '${field.value}' is declared twice in type '${decl.name}'`, field);
      decl.fields.push({ name: field.value, type, loc: field.loc });
      if (!this.eat(",")) this.eat(";");
    }
    this.expect("}", `to close type '${decl.name}'`);
    return decl;
  }

  /** `var x = 1`, or a destructuring declaration that becomes one declaration per name. */
  private parseVarDecls(): VarDecl[] {
    const start = this.tok;
    const offset = this.isIdent("persist") ? 2 : 1;
    if (!this.isPunct("{", offset) && !this.isPunct("[", offset)) return [this.parseVarDecl()];
    if (offset === 2) this.fail("'persist' cannot be used with destructuring", start, "Declare each persisted variable on its own: persist var num count = 0");
    const kindTok = this.next();
    if (kindTok.value === "computed") this.fail("'computed' cannot destructure", kindTok, "Declare one computed value per name: computed num total = order.total");
    const kind = kindTok.value === "const" ? "const" : "var";
    const pattern = this.parseDestructuringPattern();
    this.expect("=", "after the destructuring pattern");
    const init = this.parseExpr();
    this.eat(";");
    let source = init;
    const decls: VarDecl[] = [];
    if (!isSimpleRef(init)) {
      const tmp = `destructured${++this.tempCount}`;
      decls.push({ kind: "const", name: tmp, init, persist: false, loc: start.loc });
      source = { k: "id", name: tmp, loc: start.loc };
    }
    return [...decls, ...this.partsOf(pattern, source, kind)];
  }

  private partsOf(pattern: DestructuringPattern, source: Expr, kind: "var" | "const"): VarDecl[] {
    return pattern.items.map(p => {
      let value: Expr = p.rest
        ? { k: "call", callee: { k: "member", object: source, prop: "slice", optional: false, loc: p.loc }, args: [{ value: { k: "lit", value: p.index ?? 0, loc: p.loc }, spread: false, loc: p.loc }], optional: false, memo: false, loc: p.loc }
        : pattern.array
          ? { k: "index", object: source, index: { k: "lit", value: p.index ?? 0, loc: p.loc }, optional: true, loc: p.loc }
          : { k: "member", object: source, prop: p.key ?? p.name, optional: true, loc: p.loc };
      if (p.defaultValue) value = { k: "binary", op: "??", left: value, right: p.defaultValue, loc: p.loc };
      return { kind, name: p.name, init: value, persist: false, loc: p.loc };
    });
  }

  private tempCount = 0;

  /** { a, b: renamed, c = 1 } or [first, , third, ...rest] */
  private parseDestructuringPattern(): DestructuringPattern {
    const open = this.next();
    const array = open.value === "[";
    const close = array ? "]" : "}";
    const items: DestructuringPattern["items"] = [];
    let index = 0;
    while (!this.isPunct(close) && this.tok.kind !== "eof") {
      if (array && this.isPunct(",")) {
        this.next();
        index++;
        continue;
      }
      const rest = this.eat("...");
      if (rest && !array) this.fail("Object destructuring cannot collect the rest", this.tok, "Name the properties you need, or keep the object: const obj rest = { ...order }");
      const nameTok = this.expectIdent(array ? "a name in the list pattern" : "a property name");
      let name = nameTok.value;
      let key: string | undefined;
      if (!array && this.eat(":")) {
        key = name;
        name = this.expectIdent("a name for the property").value;
      }
      this.checkName({ ...nameTok, value: name });
      let defaultValue: Expr | undefined;
      if (this.eat("=")) defaultValue = this.parseTernary();
      items.push({ name, key, index, defaultValue, rest, loc: nameTok.loc });
      index++;
      if (rest) break;
      if (!this.eat(",") && !this.tok.newlineBefore) break;
    }
    this.expect(close, `to close the ${array ? "list" : "object"} pattern`);
    if (!items.length) this.fail("A destructuring pattern needs at least one name", open);
    return { array, items };
  }

  /** `match` is a keyword when a subject or a block of arms follows; `match(...)` stays a call. */
  private startsMatch(): boolean {
    const n = this.peek(1);
    if (n.newlineBefore && !(n.kind === "punct" && n.value === "{")) return false;
    if (n.kind === "punct") return n.value === "{" || n.value === "(" && !this.isPunct(")", 2) && this.matchHasArms();
    return n.kind === "ident" || n.kind === "string" || n.kind === "number" || n.kind === "template";
  }

  /** For `match (x) {`: looks past the parentheses for the arms block. */
  private matchHasArms(): boolean {
    let depth = 0;
    for (let i = 1; i < 200; i++) {
      const t = this.peek(i);
      if (t.kind === "eof") return false;
      if (t.kind === "punct" && t.value === "(") depth++;
      else if (t.kind === "punct" && t.value === ")") {
        depth--;
        if (depth === 0) return this.isPunct("{", i + 1);
      }
    }
    return false;
  }

  /**
   * match subject { value, value => result   if cond => result   else => result }
   * Without a subject every arm is `if cond`. Each arm becomes a test; parseBody reads its result.
   */
  private parseMatch<T>(parseBody: () => T): { subject?: Expr; arms: { test?: Expr; body: T; loc: Loc }[]; cases?: MatchCases; loc: Loc } {
    const start = this.next();
    const subject = this.isPunct("{") ? undefined : this.parseTernary();
    this.expect("{", "to open the match arms");
    const arms: { test?: Expr; body: T; loc: Loc }[] = [];
    let sawElse = false;
    const covered: Expr[] = [];
    while (!this.isPunct("}") && this.tok.kind !== "eof") {
      const armTok = this.tok;
      let test: Expr | undefined;
      if (this.eatIdent("else")) {
        if (sawElse) this.fail("A match has only one 'else' arm", armTok);
        sawElse = true;
      } else {
        if (sawElse) this.fail("'else' must be the last arm of a match", armTok);
        if (this.eatIdent("if")) {
          test = this.parseTernary();
        } else {
          if (!subject) this.fail("A match without a value needs 'if' arms", armTok, "Write: match { if n > 10 => \"big\" else => \"small\" }, or match a value: match status { \"paid\" => ... }");
          const values: Expr[] = [];
          do values.push(this.parseTernary());
          while (this.eat(","));
          covered.push(...values);
          for (const v of values) {
            const eq: Expr = { k: "binary", op: "==", left: subject, right: v, loc: v.loc };
            test = test ? { k: "binary", op: "||", left: test, right: eq, loc: v.loc } : eq;
          }
        }
      }
      this.expect("=>", "after the match pattern");
      arms.push({ test, body: parseBody(), loc: armTok.loc });
      this.eat(";");
    }
    this.expect("}", "to close the match");
    if (!arms.length) this.fail("A match needs at least one arm", start);
    return { subject, arms, cases: subject && { subject, values: covered, complete: sawElse, loc: start.loc }, loc: start.loc };
  }

  /** In expressions: a chain of conditionals; a complex subject is evaluated once. */
  private parseMatchExpr(): Expr {
    const startTok = this.tok;
    const raw = this.parseMatch(() => this.parseTernary());
    const undef: Expr = { k: "id", name: "undefined", loc: raw.loc };
    if (raw.subject && !isSimpleRef(raw.subject)) {
      const param = `matched${++this.tempCount}`;
      const ref: Expr = { k: "id", name: param, loc: raw.loc };
      const swap = (e: Expr | undefined): Expr | undefined => (e ? replaceExpr(e, raw.subject as Expr, ref) : e);
      const chain = withCases(buildCond(raw.arms.map(a => ({ test: swap(a.test), body: a.body })), undef), raw.cases);
      const usesAwait = JSON.stringify(chain).includes('"op":"await"');
      const call: Expr = { k: "call", callee: { k: "arrow", params: [{ name: param, optional: false, rest: false, loc: raw.loc }], body: chain, async: usesAwait, loc: raw.loc }, args: [{ value: raw.subject, spread: false, loc: raw.loc }], optional: false, memo: false, loc: startTok.loc };
      return usesAwait ? { k: "unary", op: "await", arg: call, loc: startTok.loc } : call;
    }
    return withCases(buildCond(raw.arms, undef), raw.cases);
  }

  /** In functions and handlers: an if/else chain; a complex subject is stored first. */
  private parseMatchStmt(): Stmt {
    const startTok = this.tok;
    const raw = this.parseMatch(() => (this.isPunct("{") ? this.parseStmtBlock() : this.parseStmtList()));
    let pre: Stmt[] = [];
    let arms = raw.arms;
    if (raw.subject && !isSimpleRef(raw.subject)) {
      const tmp = `matched${++this.tempCount}`;
      const ref: Expr = { k: "id", name: tmp, loc: raw.loc };
      pre = [{ k: "var", decl: { kind: "const", name: tmp, init: raw.subject, persist: false, loc: raw.loc }, loc: raw.loc }];
      arms = arms.map(a => ({ ...a, test: a.test ? replaceExpr(a.test, raw.subject as Expr, ref) : undefined }));
    }
    let chain: Stmt[] | undefined;
    for (let i = arms.length - 1; i >= 0; i--) {
      const a = arms[i];
      chain = a.test ? [{ k: "if", test: a.test, then: a.body, else: chain, loc: a.loc }] : a.body;
    }
    const [head] = chain ?? [];
    if (head?.k === "if") head.cases = raw.cases;
    const body = [...pre, ...(chain ?? [])];
    if (body.length === 1) return body[0];
    return { k: "if", test: { k: "lit", value: true, loc: startTok.loc }, then: body, loc: startTok.loc };
  }

  /** In markup: the same as if / else if / else blocks. */
  private parseMatchNode(owner: BodyOwner): IfNode {
    const raw = this.parseMatch((): Node[] => {
      if (this.isPunct("{")) return this.parseNodeBlock(owner);
      const t = this.tok;
      // Text results can sit on one line: match s { "a" => "A"  "b" => "B" }
      if (t.kind !== "ident" || !(this.startsElement() || ["if", "for", "match", "$slot"].includes(t.value))) return [{ k: "text", expr: this.parseTernary(), loc: t.loc }];
      return this.parseNode(owner);
    });
    return { k: "if", branches: raw.arms.map(a => ({ test: a.test, body: a.body, loc: a.loc })), cases: raw.cases, persist: false, loc: raw.loc };
  }

  /** Clear errors for JavaScript habits that Sinth writes differently. */
  private rejectJsHabit(): void {
    const t = this.tok;
    if (t.kind !== "ident") return;
    const n = this.peek(1);
    if (n.kind === "ident" && !n.newlineBefore) {
      if (FUNCTION_WORDS.includes(t.value) && /^[a-z_$]/.test(n.value) && this.isPunct("(", 2)) this.fail(`Sinth declares functions with 'function', not '${t.value}'`, t, `Write: function ${n.value}(...) { ... }`);
      if (TYPE_WORDS.includes(t.value) && /^[A-Z]/.test(n.value)) this.fail(`Sinth declares types with 'type', not '${t.value}'`, t, `Write: type ${n.value} { ... }`);
    }
    if (t.value === "let" && (n.kind === "ident" || this.isPunct("{", 1) || this.isPunct("[", 1)) && !n.newlineBefore) {
      this.fail("Sinth declares variables with 'var' or 'const', not 'let'", t, `Write: var ${n.kind === "ident" ? n.value : "x"} = ... (var is reactive state, const never changes)`);
    }
    if (t.value === "switch" && this.isPunct("(", 1)) {
      this.fail("Sinth uses 'match' instead of 'switch'", t, "Write: match value { \"a\" => ...  \"b\", \"c\" => ...  else => ... }");
    }
    if (t.value === "for" && this.isPunct("(", 1) && (this.isIdent("const", 2) || this.isIdent("let", 2) || this.isIdent("var", 2))) {
      this.fail("Sinth loops are written 'for item in list'", t, "Write: for item in items { ... }, or count with for i in range(0, 10) { ... }");
    }
    if (t.value === "class" && n.kind === "ident" && !n.newlineBefore) {
      this.fail("Sinth has no classes", t, "Use a component for what people see, and a type for the shape of data");
    }
  }

  private parseVarDecl(): VarDecl {
    const start = this.tok;
    let persist = false;
    if (this.isIdent("persist")) {
      this.next();
      persist = true;
    }
    const kindTok = this.next();
    const kind = kindTok.value === "const" ? "const" : kindTok.value === "computed" ? "computed" : "var";
    let type: TypeRef | undefined;
    if (this.startsType()) type = this.parseTypeRef();
    else this.rejectForeignType();
    const nameTok = this.expectIdent("a variable name");
    this.checkName(nameTok);
    if (!type && this.isPunct(":")) {
      this.next();
      type = this.parseTypeRef();
    }
    let init: Expr | undefined;
    if (this.eat("=")) init = this.parseExpr();
    if (kind !== "var" && !init) this.fail(`'${kind}' declarations need an initial value`, nameTok);
    this.eat(";");
    return { kind, name: nameTok.value, type, init, persist, loc: start.loc };
  }

  private checkName(t: Token): void {
    if (RESERVED.has(t.value)) this.fail(`'${t.value}' is a reserved word and cannot be used as a name`, t, undefined, "E0102");
    if (t.value.startsWith("$$")) this.fail(`Names starting with '$$' are reserved for the Sinth runtime`, t, undefined, "E0102");
  }

  /** `{ id, name }` or `[first, second]` as a parameter. */
  private parsePatternParam(parts: Stmt[], type?: TypeRef): Param {
    const { loc } = this.tok;
    const name = `destructured${++this.tempCount}`;
    const names = this.partsOf(this.parseDestructuringPattern(), { k: "id", name, loc }, "var");
    parts.push(...names.map(decl => ({ k: "var" as const, decl, loc: decl.loc })));
    if (!type && this.eat(":")) type = this.parseTypeRef();
    const defaultValue = this.eat("=") ? this.parseExpr() : undefined;
    return { name, type, defaultValue, optional: !!defaultValue, rest: false, loc };
  }

  private parseParams(parts?: Stmt[]): Param[] {
    const params: Param[] = [];
    if (!this.eat("(")) return params;
    while (!this.isPunct(")")) {
      const start = this.tok;
      const rest = this.eat("...");
      const bindable = this.isIdent("bind") && this.peek(1).kind === "ident" && !this.isPunct(":", 1);
      if (bindable) this.next();
      let type: TypeRef | undefined;
      if (this.startsType() || this.tok.kind === "ident" && this.isPunct("{", 1)) type = this.parseTypeRef();
      else this.rejectForeignType();
      if (!rest && !bindable && (this.isPunct("{") || this.isPunct("["))) {
        if (!parts) this.fail("A component takes its values by name", start, "List them one by one: component Card(str title, num price)");
        params.push(this.parsePatternParam(parts, type));
        if (!this.eat(",")) break;
        continue;
      }
      const nameTok = this.expectIdent("a parameter name");
      this.checkName(nameTok);
      let optional = false;
      if (this.isPunct("?") && this.adjacent()) {
        this.next();
        optional = true;
      }
      if (!type && this.eat(":")) type = this.parseTypeRef();
      let defaultValue: Expr | undefined;
      if (this.eat("=")) defaultValue = this.parseExpr();
      // An omitted nullable parameter is null, like an unset 'var str? x', so 'x != null' means it was passed.
      if (type?.nullable && !defaultValue && !rest) defaultValue = { k: "lit", value: null, loc: nameTok.loc };
      if (type?.nullable && !defaultValue) optional = true;
      params.push({ name: nameTok.value, type, defaultValue, optional: optional || !!defaultValue, rest, bindable, loc: start.loc });
      if (!this.eat(",")) break;
    }
    this.expect(")", "to close the parameter list");
    return params;
  }

  private parseFunction(): FunctionDecl {
    const start = this.tok;
    const isAsync = this.eatIdent("async");
    this.next();
    const nameTok = this.expectIdent("a function name");
    this.checkName(nameTok);
    if (/^[A-Z]/.test(nameTok.value)) {
      this.fail(`Function '${nameTok.value}' must start with a lowercase letter`, nameTok, "Use 'component' for reusable UI with a capitalized name");
    }
    const parts: Stmt[] = [];
    const params = this.parseParams(parts);
    let returnType: TypeRef | undefined;
    if (this.eat("->") || this.eat(":")) returnType = this.parseTypeRef();
    const fn: FunctionDecl = { name: nameTok.value, params, returnType, body: [], async: isAsync, loc: start.loc };
    if (returnType?.base === "ui") {
      this.expect("{", "to open the function body");
      const owner = emptyOwner();
      fn.view = this.parseNodesUntilClose(owner, true);
      fn.end = this.expect("}", "to close the function body").loc;
      const misplaced = owner.provides[0] ?? owner.injects[0];
      if (misplaced) throw new SinthError("E0205", "'provide' and 'inject' belong to a page or component, not to a function", misplaced.loc);
      fn.body = [...parts, ...owner.vars.map(decl => ({ k: "var" as const, decl, loc: decl.loc }))];
    } else {
      fn.body = [...parts, ...this.parseStmtBlock()];
      fn.end = this.tokens[this.pos - 1].loc;
    }
    return fn;
  }

  private parseComponent(): ComponentDecl {
    const start = this.next();
    const nameTok = this.expectIdent("a component name");
    if (!/^[A-Z]/.test(nameTok.value)) this.fail(`Component '${nameTok.value}' must start with an uppercase letter`, nameTok);
    const params = this.parseParams();
    let customTag: string | undefined;
    if (this.eatIdent("as")) customTag = this.parseTagLiteral();
    const comp: ComponentDecl = {
      name: nameTok.value, params, vars: [], functions: [], body: [], styles: [], scripts: [], lifecycle: [], watchers: [],
      provides: [], injects: [], customTag, exported: true, file: this.file, loc: start.loc,
    };
    this.expect("{", `to open the body of component '${nameTok.value}'`);
    comp.body = this.parseNodesUntilClose(comp, false);
    comp.end = this.expect("}", `to close component '${nameTok.value}'`).loc;
    return comp;
  }

  private parseTagLiteral(): string {
    this.expect("<", "to start a tag name like <my-element/>");
    let tag = this.expectIdent("a tag name").value;
    while (this.isPunct("-") && this.adjacent()) {
      this.next();
      tag += "-" + this.expectIdent("a tag name segment").value;
    }
    this.eat("/");
    this.expect(">", "to close the tag literal");
    if (!/^[a-z][a-z0-9]*-[a-z0-9-]+$/.test(tag)) this.fail(`'${tag}' is not a valid custom element name (it must be lowercase and contain a dash)`);
    return tag;
  }

  private parseLegacyCustomElement(): ComponentDecl {
    const start = this.next();
    const nameTok = this.expectIdent("an element name");
    let customTag: string | undefined;
    const params: Param[] = [];
    if (this.eat("(")) {
      while (!this.isPunct(")")) {
        const key = this.expectIdent("an option").value;
        if (key === "export") {
          this.expect(":");
          customTag = this.parseTagLiteral();
        } else {
          params.push({ name: key, optional: true, rest: false, loc: this.tok.loc, defaultValue: this.eat("=") ? this.parseExpr() : undefined });
        }
        if (!this.eat(",")) break;
      }
      this.expect(")");
    }
    const name = /^[A-Z]/.test(nameTok.value) ? nameTok.value : nameTok.value[0].toUpperCase() + nameTok.value.slice(1);
    const comp: ComponentDecl = {
      name, params, vars: [], functions: [], body: [], styles: [], scripts: [], lifecycle: [], watchers: [],
      provides: [], injects: [], customTag: customTag ?? `sinth-${nameTok.value.toLowerCase()}`, exported: true, file: this.file, loc: start.loc,
    };
    if (this.tok.kind === "raw") {
      const raw = this.next();
      const sub = Parser.fromTokens(tokenize(raw.value, this.file, raw.loc), this.file);
      comp.body = sub.parseNodesUntilClose(comp, false);
    } else {
      this.expect("{");
      comp.body = this.parseNodesUntilClose(comp, false);
      this.expect("}");
    }
    return comp;
  }

  private parseStyle(): StyleBlock {
    const start = this.next();
    let global = false;
    let lang: StyleBlock["lang"] = "sinth";
    while (this.tok.kind !== "raw") {
      if (this.eatIdent("global")) global = true;
      else if (this.eatIdent("scoped")) global = false;
      else if (this.isIdent("lang")) {
        this.next();
        this.expect("=");
        const v = this.next();
        if (v.value !== "css" && v.value !== "scss" && v.value !== "sinth") this.fail(`Unsupported style language '${v.value}'`, v, "Use lang=\"css\", lang=\"scss\" or omit it");
        lang = v.value as StyleBlock["lang"];
      } else this.fail(`Unexpected ${this.describe(this.tok)} in style block header`);
    }
    const raw = this.next();
    return { global, lang, raw: raw.value, loc: { ...raw.loc, line: raw.loc.line, col: start.loc.col } };
  }

  private parseScript(): ScriptBlock {
    this.next();
    const attrs: Record<string, string> = {};
    while (this.tok.kind !== "raw") {
      const key = this.expectIdent("a script attribute").value;
      attrs[key] = this.eat("=") ? this.next().value : "true";
    }
    const raw = this.next();
    return { raw: raw.value, attrs, loc: raw.loc };
  }

  parseNodesUntilClose(owner: BodyOwner, allowReturn: boolean): Node[] {
    const nodes: Node[] = [];
    while (!this.isPunct("}") && this.tok.kind !== "eof") {
      if (this.tryParseOwnerItem(owner)) continue;
      if (allowReturn && this.isIdent("return")) {
        this.next();
        if (this.isPunct("}")) continue;
      }
      nodes.push(...this.parseNode(owner));
    }
    return nodes;
  }

  private startsElement(): boolean {
    const t = this.tok;
    if (t.kind !== "ident" || !/^[A-Z]/.test(t.value)) return false;
    if (CAPITALIZED_JS_VALUES.has(t.value)) return false;
    if (this.isPunct(".", 1)) {
      const after = this.peek(2);
      return after.kind === "ident" && /^[A-Z]/.test(after.value);
    }
    if (CAPITALIZED_JS_CALLABLES.has(t.value) && this.isPunct("(", 1)) return false;
    return !(this.isPunct("[", 1) && this.peek(1).start === t.end);
  }

  private parseNode(owner: BodyOwner): Node[] {
    const t = this.tok;
    if (t.kind === "ident") {
      if (t.value === "if") return [this.parseIfNode(owner)];
      if (t.value === "for") return [this.parseForNode(owner)];
      if (t.value === "$slot") return [this.parseSlotOutlet(owner)];
      if (t.value === "match" && this.startsMatch()) return [this.parseMatchNode(owner)];
      if (t.value === "try" && this.isPunct("{", 1)) return [this.parseTryNode(owner)];
      if (t.value === "await") return [this.parseAwaitNode(owner)];
      this.rejectJsHabit();
      if (t.value === "var" || t.value === "const" || t.value === "computed") {
        return this.parseVarDecls().map(decl => ({ k: "var" as const, decl, loc: decl.loc }));
      }
      if (t.value === "slot" && this.isPunct("(", 1)) {
        this.fail("'slot(...) { }' can only be used directly inside a component usage to fill a named slot");
      }
      if (this.startsElement()) return [this.parseElement(owner)];
      if (this.isPunct(".", 1) && this.peek(2).kind === "ident" && /^[A-Z]/.test(this.peek(2).value) && (this.isPunct("{", 3) || this.isPunct("(", 3)) && this.namespaces.has(t.value)) {
        const name = t.value === "ui" ? "UI" : t.value[0].toUpperCase() + t.value.slice(1);
        this.fail(`Components need a namespace that starts with a capital letter, not '${t.value}'`, t, `Write: import * as ${name} from "..." and use it as ${name}.${this.peek(2).value}`);
      }
    }
    if (t.kind === "raw") this.fail("Unexpected block");
    const startLoc = t.loc;
    const expr = this.parseExpr();
    this.eat(";");
    if (isStatementExpr(expr)) return [{ k: "stmt", stmt: { k: "expr", expr, loc: startLoc }, loc: startLoc }];
    const node: Node = { k: "text", expr, loc: startLoc };
    const next = this.tok;
    const startsNode = next.kind === "ident" && (/^[A-Z]/.test(next.value) || ["if", "for", "match", "try", "await", "var", "const", "computed", "$slot", "slot"].includes(next.value));
    if (!next.newlineBefore && (next.kind === "string" || next.kind === "number" || next.kind === "template" || (next.kind === "ident" && !startsNode))) {
      this.fail(`Unexpected ${this.describe(this.tok)} after expression`, this.tok, "Use '+' to join values, or put each child on its own line");
    }
    return [node];
  }

  private parseSlotOutlet(owner: BodyOwner): Node {
    const t = this.next();
    let name = "default";
    let fallback: Node[] = [];
    const values: { name: string; value: Expr }[] = [];
    const give = (key: Token, value: Expr): void => {
      if (values.some(v => v.name === key.value)) this.fail(`'${key.value}' is given twice`, key);
      values.push({ name: key.value, value });
    };
    if (this.isPunct("(") && this.adjacent()) {
      this.next();
      while (!this.isPunct(")")) {
        const key = this.expectIdent("'name', 'fallback' or a value for the content");
        if (!this.isPunct(":")) {
          give(key, { k: "id", name: key.value, loc: key.loc });
          if (!this.eat(",")) break;
          continue;
        }
        this.next();
        if (key.value === "name") {
          const v = this.next();
          if (v.kind !== "string") this.fail("Slot names must be string literals", v);
          name = v.value;
        } else if (key.value === "fallback") {
          const e = this.parseExpr();
          fallback = [{ k: "text", expr: e, loc: e.loc }];
        } else give(key, this.parseExpr());
        if (!this.eat(",")) break;
      }
      this.expect(")");
    }
    if (this.isPunct("{") && this.sameLine()) {
      this.next();
      fallback = this.parseNodesUntilClose(owner, false);
      this.expect("}");
    }
    return { k: "slot", name, fallback, ...(values.length ? { values } : {}), loc: t.loc };
  }

  private parseElement(owner: BodyOwner): ElementNode {
    const start = this.next();
    let name = start.value;
    while (this.isPunct(".") && this.peek(1).kind === "ident") {
      this.next();
      name += "." + this.next().value;
    }
    const el: ElementNode = { k: "element", name, attrs: [], children: [], slots: [], hasBody: false, loc: start.loc };
    if (name.startsWith("Html.") && name.split(".").length === 2) {
      el.name = name.slice(5);
      el.builtin = true;
    }
    if (this.isPunct("(") && this.sameLine()) el.attrs = this.parseAttrs();
    if (this.startsTakes()) el.takes = this.parseTakes();
    if (this.isPunct("{")) {
      this.next();
      el.hasBody = true;
      while (!this.isPunct("}") && this.tok.kind !== "eof") {
        if (this.isIdent("slot") && this.isPunct("(", 1)) {
          el.slots.push(this.parseSlotFill(owner));
          continue;
        }
        if (this.tryParseOwnerItem(owner)) continue;
        el.children.push(...this.parseNode(owner));
      }
      this.expect("}", `to close '${name}'`);
    }
    return el;
  }

  private parseSlotFill(owner: BodyOwner): SlotFill {
    const t = this.next();
    this.expect("(");
    let name = "default";
    while (!this.isPunct(")")) {
      const key = this.expectIdent("'name'");
      this.expect(":");
      const v = this.next();
      if (key.value !== "name" || v.kind !== "string") this.fail("Expected slot(name: \"...\")", v);
      name = v.value;
      if (!this.eat(",")) break;
    }
    this.expect(")");
    const takes = this.startsTakes() ? this.parseTakes() : undefined;
    this.expect("{", "to open the slot content");
    const children = this.parseNodesUntilClose(owner, false);
    this.expect("}");
    return { name, children, ...(takes ? { takes } : {}), loc: t.loc };
  }

  private startsTakes(): boolean {
    return this.isIdent("with") && this.sameLine() && this.peek(1).kind === "ident" && !this.peek(1).newlineBefore && (this.isPunct("{", 2) || this.isPunct(",", 2) || (this.isIdent("as", 2) && this.peek(3).kind === "ident"));
  }

  private parseTakes(): ImportSpecifier[] {
    this.next();
    const out: ImportSpecifier[] = [];
    do {
      const t = this.expectIdent("the name of a value the component gives");
      out.push({ name: t.value, alias: this.eatIdent("as") ? this.expectIdent("an alias").value : t.value, loc: t.loc });
    } while (this.eat(","));
    if (!this.isPunct("{")) this.fail(`Expected '{' after 'with', found ${this.describe(this.tok)}`);
    return out;
  }

  private parseAttrName(): { full: string; loc: Loc } {
    const first = this.tok;
    if (first.kind !== "ident" && first.kind !== "string") this.fail(`Expected an attribute name, found ${this.describe(first)}`);
    this.next();
    let full = first.value;
    while (first.kind === "ident" && this.isPunct("-") && this.adjacent() && this.peek(1).kind === "ident" && this.peek(1).start === this.tok.end) {
      this.next();
      full += "-" + this.next().value;
    }
    return { full, loc: first.loc };
  }

  private parseAttrs(): Attr[] {
    const attrs: Attr[] = [];
    this.expect("(");
    while (!this.isPunct(")") && this.tok.kind !== "eof") {
      if (this.isPunct("...")) {
        const t = this.next();
        attrs.push({ name: "...", modifiers: [], value: this.parseExpr(), loc: t.loc });
        this.eat(",");
        continue;
      }
      const nameTok = this.parseAttrName();
      const modifiers: string[] = [];
      while (this.isPunct(".") && this.adjacent()) {
        this.next();
        modifiers.push(this.expectIdent("an event modifier").value);
      }
      const attr: Attr = { name: nameTok.full, modifiers, value: null, loc: nameTok.loc };
      if (this.eat(":")) {
        if (/^on[A-Z]/.test(attr.name)) attr.handler = this.parseHandler();
        else attr.value = this.parseExpr();
      }
      attrs.push(attr);
      this.eat(",");
    }
    this.expect(")", "to close the attribute list");
    return attrs;
  }

  private atAttrBoundary(): boolean {
    if (this.isPunct(",") || this.isPunct(")")) return true;
    return this.tok.kind === "ident" && this.isPunct(":", 1) && !this.isIdent("else");
  }

  private parseHandler(): Stmt[] {
    const stmts: Stmt[] = [];
    const objectLiteral = (this.peek(1).kind === "ident" || this.peek(1).kind === "string") && (this.isPunct(":", 2) || this.isPunct(",", 2));
    if (this.isPunct("{") && !objectLiteral) return this.parseStmtBlock();
    for (;;) {
      if (this.atAttrBoundary()) break;
      stmts.push(...this.parseStmtList());
      if (!this.eat(";")) break;
    }
    if (stmts.length === 0) this.fail("Expected an event handler");
    return stmts;
  }

  private parseIfNode(owner: BodyOwner): IfNode {
    const start = this.next();
    const node: IfNode = { k: "if", branches: [], persist: false, loc: start.loc };
    const firstTest = this.parseExpr();
    this.parseIfModifiers(node);
    node.branches.push({ test: firstTest, body: this.parseNodeBlock(owner), loc: start.loc });
    for (;;) {
      if (this.isIdent("elif")) {
        const t = this.next();
        const test = this.parseExpr();
        this.parseIfModifiers(node);
        node.branches.push({ test, body: this.parseNodeBlock(owner), loc: t.loc });
        continue;
      }
      if (this.isIdent("else")) {
        const t = this.next();
        if (this.eatIdent("if")) {
          const test = this.parseExpr();
          this.parseIfModifiers(node);
          node.branches.push({ test, body: this.parseNodeBlock(owner), loc: t.loc });
          continue;
        }
        this.parseIfModifiers(node);
        node.branches.push({ body: this.parseNodeBlock(owner), loc: t.loc } satisfies IfBranch);
      }
      break;
    }
    return node;
  }

  private parseIfModifiers(node: IfNode): void {
    for (;;) {
      if (this.eatIdent("persist")) node.persist = true;
      else if (this.eatIdent("replace")) continue;
      else if (this.isIdent("delay") && this.isPunct("(", 1)) {
        this.next();
        this.next();
        node.delay = this.parseExpr();
        this.expect(")");
      } else if (this.isIdent("hide") && this.isPunct("(", 1)) {
        this.next();
        this.next();
        const v = this.parseExpr();
        this.expect(")");
        if (v.k === "lit" && v.value === true) node.persist = true;
      } else if (this.isIdent("transition")) node.transition = this.parseTransition();
      else break;
    }
  }

  private parseTransition(): Transition {
    this.next();
    if (!this.eat("(")) return { name: "move", builtin: true };
    const name = this.next();
    if (name.kind !== "string" && (name.kind !== "ident" || !TRANSITIONS.includes(name.value))) {
      const close = name.kind === "ident" ? suggest(name.value, [...TRANSITIONS]) : undefined;
      this.fail(`transition(...) takes ${TRANSITIONS.join(", ")}, or the name of your own CSS classes in quotes`, name, close ? `Did you mean '${close}'?` : `Write transition(move), or transition("${name.value || "fade"}") for your own classes`);
    }
    const duration = this.eat(",") ? this.parseExpr() : undefined;
    this.expect(")");
    return { name: name.value, builtin: name.kind === "ident", duration };
  }

  private parseNodeBlock(owner: BodyOwner): Node[] {
    this.expect("{", "to open the block");
    const nodes = this.parseNodesUntilClose(owner, false);
    this.expect("}", "to close the block");
    return nodes;
  }

  private parseScopedBlock(owner: BodyOwner): Node[] {
    const declarations: Node[] = [];
    this.rowDeclarations.push(declarations);
    const body = this.parseNodeBlock(owner);
    this.rowDeclarations.pop();
    return [...declarations, ...body];
  }

  private parseCatch(owner: BodyOwner): CatchBranch {
    this.next();
    const names: string[] = [];
    if (!this.isPunct("{")) {
      do {
        const n = this.expectIdent("a name for the error");
        this.checkName(n);
        names.push(n.value);
      } while (this.eat(","));
      if (names.length > 2) this.fail("catch takes at most two names: the error and a function that tries again", this.tok, "Write: catch err, retry { Button(onClick: retry()) { \"Try again\" } }");
    }
    return { name: names[0], retry: names[1], body: this.parseScopedBlock(owner) };
  }

  private parseTryNode(owner: BodyOwner): TryNode {
    const start = this.next();
    const body = this.parseNodeBlock(owner);
    if (!this.isIdent("catch")) this.fail("A try block in markup needs a catch block", this.tok, "Write: try { Chart(rows: rows) } catch err { Paragraph { err.message } }");
    return { k: "try", body, handler: this.parseCatch(owner), loc: start.loc };
  }

  private parseAwaitNode(owner: BodyOwner): Node {
    const start = this.next();
    const value = this.parseUnary();
    if (!this.isPunct("{") && !this.isIdent("then")) {
      const expr: Expr = { k: "unary", op: "await", arg: value, loc: start.loc };
      return { k: "stmt", stmt: { k: "expr", expr, loc: start.loc }, loc: start.loc };
    }
    const pending = this.isPunct("{") ? this.parseNodeBlock(owner) : [];
    const node: AwaitNode = { k: "await", value, pending, body: [], loc: start.loc };
    if (!this.eatIdent("then")) this.fail("An await block needs a then block", this.tok, "Write: await loadUser(id) { \"Loading\" } then user { user.name } catch err { err.message }");
    if (!this.isPunct("{")) {
      const n = this.expectIdent("a name for the result");
      this.checkName(n);
      node.name = n.value;
    }
    node.body = this.parseScopedBlock(owner);
    if (this.isIdent("catch")) node.handler = this.parseCatch(owner);
    return node;
  }

  private parseLoopHead(): { names: string[]; iter: Expr; keyExpr?: Expr; filter?: Expr; transition?: Transition } {
    const paren = this.isPunct("(") && this.loopHeadIsParenthesized();
    if (paren) this.next();
    const names: string[] = [];
    do {
      const n = this.expectIdent("a loop variable name");
      this.checkName(n);
      names.push(n.value);
    } while (this.eat(","));
    if (names.length > 3) this.fail("A for loop can declare at most three names: item, index, key");
    if (!this.eatIdent("in")) this.fail(`Expected 'in' after loop variable${names.length > 1 ? "s" : ""}`);
    const iter = this.parseExpr();
    if (paren) this.expect(")", "to close the loop header");
    let keyExpr: Expr | undefined;
    let filter: Expr | undefined;
    let transition: Transition | undefined;
    for (;;) {
      if (this.isIdent("transition")) transition = this.parseTransition();
      else if (this.isIdent("key")) {
        this.next();
        keyExpr = this.parseExpr();
      } else if (this.isIdent("if")) {
        this.next();
        filter = this.parseExpr();
      } else break;
    }
    return { names, iter, keyExpr, filter, transition };
  }

  private loopHeadIsParenthesized(): boolean {
    let depth = 0;
    for (let i = 0; i < 4096; i++) {
      const t = this.peek(i);
      if (t.kind === "eof") return false;
      if (t.kind === "punct" && (t.value === "(" || t.value === "[" || t.value === "{")) depth++;
      if (t.kind === "punct" && (t.value === ")" || t.value === "]" || t.value === "}")) depth--;
      if (depth === 1 && t.kind === "ident" && t.value === "in") return true;
      if (depth === 0) return false;
    }
    return false;
  }

  private parseForNode(owner: BodyOwner): ForNode {
    const start = this.next();
    const head = this.parseLoopHead();
    this.eatIdent("persist");
    const node: ForNode = { k: "for", ...head, body: this.parseScopedBlock(owner), loc: start.loc };
    if (this.isIdent("else") && this.isPunct("{", 1)) {
      this.next();
      node.empty = this.parseNodeBlock(owner);
    }
    return node;
  }

  parseStmtBlock(): Stmt[] {
    this.expect("{", "to open the block");
    const stmts: Stmt[] = [];
    while (!this.isPunct("}") && this.tok.kind !== "eof") {
      stmts.push(...this.parseStmtList());
      this.eat(";");
    }
    this.expect("}", "to close the block");
    return stmts;
  }

  /** Statements that one source statement expands to (destructuring declares several names). */
  private pendingStmts: Stmt[] = [];

  private parseStmtList(): Stmt[] {
    const first = this.parseStmt();
    const rest = this.pendingStmts;
    this.pendingStmts = [];
    return [first, ...rest];
  }

  private parseStmt(): Stmt {
    const t = this.tok;
    if (t.kind === "ident") {
      this.rejectJsHabit();
      switch (t.value) {
        case "var":
        case "const":
        case "computed": {
          const [first, ...rest] = this.parseVarDecls();
          this.pendingStmts.push(...rest.map(d => ({ k: "var" as const, decl: d, loc: d.loc })));
          return { k: "var", decl: first, loc: first.loc };
        }
        case "async":
        case "function": {
          // A function inside a function is a constant that holds an arrow function.
          if (t.value === "async" ? !this.isIdent("function", 1) : this.peek(1).kind !== "ident") break;
          const fn = this.parseFunction();
          if (fn.view) this.fail("A function that returns markup must be declared at the top level or in a component", t);
          return { k: "var", decl: { kind: "const", name: fn.name, init: { k: "arrow", params: fn.params, body: fn.body, async: fn.async, loc: fn.loc }, persist: false, loc: fn.loc }, loc: fn.loc };
        }
        case "match":
          if (this.startsMatch()) return this.parseMatchStmt();
          break;
        case "if": {
          this.next();
          const test = this.parseExpr();
          const then = this.isPunct("{") ? this.parseStmtBlock() : this.parseStmtList();
          let otherwise: Stmt[] | undefined;
          if (this.isIdent("elif")) {
            otherwise = this.parseStmtList();
          } else if (this.isIdent("else")) {
            this.next();
            otherwise = this.isPunct("{") ? this.parseStmtBlock() : this.parseStmtList();
          }
          return { k: "if", test, then, else: otherwise, loc: t.loc };
        }
        case "elif": {
          this.next();
          const test = this.parseExpr();
          const then = this.parseStmtBlock();
          let otherwise: Stmt[] | undefined;
          if (this.isIdent("elif")) otherwise = [this.parseStmt()];
          else if (this.eatIdent("else")) otherwise = this.isPunct("{") ? this.parseStmtBlock() : [this.parseStmt()];
          return { k: "if", test, then, else: otherwise, loc: t.loc };
        }
        case "for": {
          this.next();
          const head = this.parseLoopHead();
          if (head.transition) this.fail("transition(...) belongs to loops in markup, not to loops in code", t);
          return { k: "for", names: head.names, iter: head.iter, filter: head.filter, body: this.parseStmtBlock(), loc: t.loc };
        }
        case "while": {
          this.next();
          const test = this.parseExpr();
          return { k: "while", test, body: this.parseStmtBlock(), loc: t.loc };
        }
        case "try": {
          this.next();
          const body = this.parseStmtBlock();
          let param: string | undefined;
          let handler: Stmt[] | undefined;
          let finalizer: Stmt[] | undefined;
          if (this.eatIdent("catch")) {
            if (this.isPunct("(")) {
              this.next();
              param = this.expectIdent("a name for the caught error").value;
              this.expect(")", "after the caught error name");
            } else if (this.tok.kind === "ident") {
              param = this.expectIdent("a name for the caught error").value;
            }
            handler = this.parseStmtBlock();
          }
          if (this.eatIdent("finally")) finalizer = this.parseStmtBlock();
          if (!handler && !finalizer) this.fail("'try' needs a 'catch' or 'finally' block", t);
          return { k: "try", body, param, handler, finalizer, loc: t.loc };
        }
        case "throw":
          this.next();
          return { k: "throw", value: this.parseExpr(), loc: t.loc };
        case "return": {
          this.next();
          if (this.isPunct("}") || this.isPunct(";") || this.tok.newlineBefore || this.tok.kind === "eof" || this.atAttrBoundary()) {
            return { k: "return", loc: t.loc };
          }
          return { k: "return", value: this.parseExpr(), loc: t.loc };
        }
        case "break":
          this.next();
          return { k: "break", loc: t.loc };
        case "continue":
          this.next();
          return { k: "continue", loc: t.loc };
        default:
          break;
      }
    }
    const expr = this.parseExpr();
    return { k: "expr", expr, loc: t.loc };
  }

  parseExpr(): Expr {
    return this.parseAssign();
  }

  private parseAssign(): Expr {
    const arrow = this.tryParseArrow();
    if (arrow) return arrow;
    const left = this.parseTernary();
    const t = this.tok;
    if (t.kind === "punct" && ASSIGN_OPS.has(t.value)) {
      if (left.k !== "id" && left.k !== "member" && left.k !== "index") this.fail("Invalid assignment target", t, undefined, "E0103");
      this.next();
      const value = this.parseAssign();
      return { k: "assign", op: t.value as AssignOp, target: left, value, loc: left.loc };
    }
    return left;
  }

  private tryParseArrow(): Expr | undefined {
    const start = this.tok;
    const isAsync = this.isIdent("async") && (this.isPunct("(", 1) || (this.peek(1).kind === "ident" && this.isPunct("=>", 2)));
    const offset = isAsync ? 1 : 0;
    if (this.peek(offset).kind === "ident" && this.isPunct("=>", offset + 1)) {
      if (isAsync) this.next();
      const p = this.next();
      this.next();
      return { k: "arrow", params: [{ name: p.value, optional: false, rest: false, loc: p.loc }], body: this.parseArrowBody(), async: isAsync, loc: start.loc };
    }
    if (!this.isPunct("(", offset)) return undefined;
    let depth = 0;
    let i = offset;
    for (; i < 4096; i++) {
      const t = this.peek(i);
      if (t.kind === "eof") return undefined;
      if (t.kind === "punct" && (t.value === "(" || t.value === "[" || t.value === "{")) depth++;
      if (t.kind === "punct" && (t.value === ")" || t.value === "]" || t.value === "}")) depth--;
      if (depth === 0) break;
    }
    const after = this.peek(i + 1);
    const isArrow = after.kind === "punct" && (after.value === "=>" || (after.value === "->" && this.peek(i + 2).kind === "ident" && (TYPE_NAMES.has(this.peek(i + 2).value) || /^[A-Z]/.test(this.peek(i + 2).value))));
    if (!isArrow) return undefined;
    if (isAsync) this.next();
    const parts: Stmt[] = [];
    const params = this.parseParams(parts);
    const arrow = (body: Expr | Stmt[]): Expr => {
      const block = Array.isArray(body) ? body : [{ k: "return" as const, value: body, loc: body.loc }];
      return { k: "arrow", params, body: parts.length ? [...parts, ...block] : body, async: isAsync, loc: start.loc };
    };
    if (this.eat("->")) {
      this.parseTypeRef();
      return arrow(this.eat("=>") ? this.parseArrowBody() : this.parseStmtBlock());
    }
    this.expect("=>");
    return arrow(this.parseArrowBody());
  }

  private parseArrowBody(): Expr | Stmt[] {
    if (this.isPunct("{")) return this.parseStmtBlock();
    return this.parseAssign();
  }

  private parseTernary(): Expr {
    const test = this.parseNullish();
    if (this.isPunct("?")) {
      this.next();
      const then = this.parseAssign();
      this.expect(":", "in conditional expression");
      const otherwise = this.parseAssign();
      return { k: "cond", test, then, else: otherwise, loc: test.loc };
    }
    return test;
  }

  private binaryLevel(next: () => Expr, ops: Record<string, BinaryOp>, words: Record<string, BinaryOp> = {}): Expr {
    let left = next();
    for (;;) {
      const t = this.tok;
      let op: BinaryOp | undefined;
      if (t.kind === "punct") op = ops[t.value];
      else if (t.kind === "ident") op = words[t.value];
      if (!op) return left;
      this.next();
      const right = next();
      left = { k: "binary", op, left, right, loc: left.loc };
    }
  }

  private parseNullish(): Expr {
    return this.binaryLevel(() => this.parseOr(), { "??": "??" });
  }

  private parseOr(): Expr {
    return this.binaryLevel(() => this.parseAnd(), { "||": "||" }, { or: "||" });
  }

  private parseAnd(): Expr {
    return this.binaryLevel(() => this.parseEquality(), { "&&": "&&" }, { and: "&&" });
  }

  private parseEquality(): Expr {
    return this.binaryLevel(() => this.parseRelational(), { "==": "==", "!=": "!=" });
  }

  private parseRelational(): Expr {
    return this.binaryLevel(() => this.parseAdditive(), { "<": "<", ">": ">", "<=": "<=", ">=": ">=" });
  }

  private parseAdditive(): Expr {
    return this.binaryLevel(() => this.parseMultiplicative(), { "+": "+", "-": "-" });
  }

  private parseMultiplicative(): Expr {
    return this.binaryLevel(() => this.parseExponent(), { "*": "*", "/": "/", "%": "%" });
  }

  private parseExponent(): Expr {
    const base = this.parseUnary();
    if (this.isPunct("**")) {
      this.next();
      const exp = this.parseExponent();
      return { k: "binary", op: "**", left: base, right: exp, loc: base.loc };
    }
    return base;
  }

  private parseUnary(): Expr {
    const t = this.tok;
    if (t.kind === "punct" && (t.value === "!" || t.value === "-" || t.value === "+" || t.value === "~")) {
      this.next();
      return { k: "unary", op: t.value, arg: this.parseUnary(), loc: t.loc };
    }
    if (t.kind === "ident" && (t.value === "not" || t.value === "typeof" || t.value === "await")) {
      this.next();
      const op = t.value === "not" ? "!" : t.value;
      return { k: "unary", op, arg: this.parseUnary(), loc: t.loc };
    }
    if (this.isIdent("delete") && this.peek(1).kind === "ident" && !this.peek(1).newlineBefore) {
      this.next();
      const arg = this.parseCallMember();
      if (arg.k !== "member" && arg.k !== "index") this.fail("'delete' needs a property, like delete item.note", t);
      return { k: "unary", op: "delete", arg, loc: t.loc };
    }
    if (this.isPunct("++")) {
      this.next();
      const target = this.parseUnary();
      return { k: "update", op: "++", prefix: true, target, loc: t.loc };
    }
    return this.parsePostfix();
  }

  private parsePostfix(): Expr {
    let expr = this.parseCallMember();
    if (this.isPunct("++") && this.sameLine()) {
      this.next();
      expr = { k: "update", op: "++", prefix: false, target: expr, loc: expr.loc };
    }
    return expr;
  }

  private parseArgs(): Arg[] {
    const args: Arg[] = [];
    this.expect("(");
    while (!this.isPunct(")") && this.tok.kind !== "eof") {
      const loc = this.tok.loc;
      if (this.eat("...")) {
        args.push({ value: this.parseExpr(), spread: true, loc });
      } else if (this.tok.kind === "ident" && this.isPunct(":", 1) && !this.isPunct(":", 2)) {
        const name = this.next().value;
        this.next();
        args.push({ name, value: this.parseExpr(), spread: false, loc });
      } else {
        args.push({ value: this.parseExpr(), spread: false, loc });
      }
      if (!this.eat(",")) break;
    }
    this.expect(")", "to close the argument list");
    return args;
  }

  private parseCallMember(): Expr {
    let expr: Expr;
    if (this.isIdent("new")) {
      const t = this.next();
      let callee: Expr = this.parsePrimary();
      while (this.isPunct(".")) {
        this.next();
        const prop = this.expectIdent("a property name");
        callee = { k: "member", object: callee, prop: prop.value, optional: false, loc: callee.loc };
      }
      const args = this.isPunct("(") ? this.parseArgs() : [];
      expr = { k: "new", callee, args, loc: t.loc };
    } else {
      expr = this.parsePrimary();
    }
    for (;;) {
      if (this.isPunct(".")) {
        this.next();
        const prop = this.tok;
        if (prop.kind !== "ident") this.fail(`Expected a property name after '.', found ${this.describe(prop)}`);
        this.next();
        expr = { k: "member", object: expr, prop: prop.value, optional: false, loc: expr.loc };
      } else if (this.isPunct("?.")) {
        this.next();
        if (this.isPunct("(")) {
          expr = { k: "call", callee: expr, args: this.parseArgs(), optional: true, memo: false, loc: expr.loc };
        } else if (this.isPunct("[")) {
          this.next();
          const index = this.parseExpr();
          this.expect("]");
          expr = { k: "index", object: expr, index, optional: true, loc: expr.loc };
        } else {
          const prop = this.expectIdent("a property name");
          expr = { k: "member", object: expr, prop: prop.value, optional: true, loc: expr.loc };
        }
      } else if (this.isPunct("(") && this.sameLine()) {
        let memo = false;
        let callee = expr;
        if (callee.k === "id" && callee.name.startsWith("$") && callee.name.length > 1 && callee.name !== "$slot") {
          memo = true;
          callee = { ...callee, name: callee.name.slice(1) };
        }
        expr = { k: "call", callee, args: this.parseArgs(), optional: false, memo, loc: expr.loc };
      } else if (this.isPunct("[") && this.sameLine()) {
        this.next();
        const index = this.parseExpr();
        this.expect("]");
        expr = { k: "index", object: expr, index, optional: false, loc: expr.loc };
      } else if (this.tok.kind === "template" && this.tok.quote === "`" && this.adjacent()) {
        this.fail("Tagged templates are not supported");
      } else {
        return expr;
      }
    }
  }

  private parsePrimary(): Expr {
    const t = this.tok;
    switch (t.kind) {
      case "number":
        this.next();
        return { k: "lit", value: Number(t.value), loc: t.loc };
      case "string":
        this.next();
        return { k: "lit", value: t.value, loc: t.loc };
      case "template":
        this.next();
        return this.parseTemplate(t);
      case "regex":
        this.next();
        return { k: "regex", pattern: t.pattern ?? "", flags: t.flags ?? "", loc: t.loc };
      case "ident":
        if (t.value === "match" && this.startsMatch()) return this.parseMatchExpr();
        this.next();
        if (t.value === "true" || t.value === "false") return { k: "lit", value: t.value === "true", loc: t.loc };
        // undefined stays the JS global: APIs such as toLocaleDateString(undefined, ...) treat it differently from null.
        if (t.value === "null") return { k: "lit", value: null, loc: t.loc };
        return { k: "id", name: t.value, loc: t.loc };
      case "punct":
        if (t.value === "(") {
          this.next();
          const inner = this.parseExpr();
          this.expect(")", "to close the parenthesized expression");
          return inner;
        }
        if (t.value === "[") return this.parseArray();
        if (t.value === "{") return this.parseObject();
        if (t.value === "<") this.fail("Sinth markup is not HTML or JSX", t, "Write elements as Div { ... } and Paragraph { \"text\" }, not <div>...</div>");
        break;
      default:
        break;
    }
    return this.fail(`Expected an expression, found ${this.describe(t)}`);
  }

  private parseArray(): Expr {
    const start = this.next();
    const items: ArrayItem[] = [];
    while (!this.isPunct("]") && this.tok.kind !== "eof") {
      const spread = this.eat("...");
      items.push({ value: this.parseExpr(), spread });
      if (!this.eat(",") && !this.tok.newlineBefore) break;
    }
    this.expect("]", "to close the array");
    return { k: "array", items, loc: start.loc };
  }

  private parseObject(): Expr {
    const start = this.next();
    const props: ObjectProp[] = [];
    while (!this.isPunct("}") && this.tok.kind !== "eof") {
      const loc = this.tok.loc;
      if (this.eat("...")) {
        props.push({ key: "", value: this.parseExpr(), spread: true, loc });
      } else if (this.isPunct("[")) {
        this.next();
        const computedKey = this.parseExpr();
        this.expect("]");
        this.expect(":");
        props.push({ key: "", computedKey, value: this.parseExpr(), spread: false, loc });
      } else {
        const k = this.tok;
        if (k.kind !== "ident" && k.kind !== "string" && k.kind !== "number") this.fail(`Expected an object key, found ${this.describe(k)}`);
        this.next();
        let key = k.value;
        while (k.kind === "ident" && this.isPunct("-") && this.adjacent() && this.peek(1).kind === "ident") {
          this.next();
          key += "-" + this.next().value;
        }
        if (this.eat(":")) props.push({ key, value: this.parseExpr(), spread: false, loc });
        else if (k.kind === "ident") props.push({ key, value: { k: "id", name: key, loc: k.loc }, spread: false, loc });
        else this.fail("Expected ':' after object key");
      }
      if (!this.eat(",") && !this.eat(";") && !this.tok.newlineBefore) break;
    }
    this.expect("}", "to close the object");
    return { k: "object", props, loc: start.loc };
  }

  private parseTemplate(t: Token): Expr {
    const parts: (string | Expr)[] = [];
    const raw = t.value;
    let buf = "";
    let i = 0;
    while (i < raw.length) {
      const c = raw[i];
      if (c === "\\" && (raw[i + 1] === "{" || raw[i + 1] === "}")) {
        buf += raw[i + 1];
        i += 2;
        continue;
      }
      if (c === "{") {
        let depth = 1;
        let j = i + 1;
        let quote = "";
        for (; j < raw.length; j++) {
          const ch = raw[j];
          if (quote) {
            if (ch === "\\") j++;
            else if (ch === quote) quote = "";
            continue;
          }
          if (ch === '"' || ch === "'") quote = ch;
          else if (ch === "{") depth++;
          else if (ch === "}" && --depth === 0) break;
        }
        if (depth !== 0) this.fail("Unmatched '{' in formatted string", t, "Escape literal braces as \\{ and \\}");
        const inner = raw.slice(i + 1, j);
        if (buf) parts.push(buf);
        buf = "";
        const sub = Parser.fromTokens(tokenize(inner, this.file, { ...t.loc, col: t.loc.col + 2 + i }), this.file);
        const e = sub.parseExpr();
        if (sub.tok.kind !== "eof") sub.fail(`Unexpected ${sub.describe(sub.tok)} inside formatted string`);
        parts.push(e);
        i = j + 1;
        continue;
      }
      buf += c;
      i++;
    }
    if (buf) parts.push(buf);
    if (parts.every(p => typeof p === "string")) return { k: "lit", value: parts.join(""), loc: t.loc };
    return { k: "tpl", parts, loc: t.loc };
  }
}

function emptyOwner(): BodyOwner {
  return { vars: [], functions: [], styles: [], scripts: [], lifecycle: [], watchers: [], provides: [], injects: [] };
}

function withCases(e: Expr, cases: MatchCases | undefined): Expr {
  return e.k === "cond" && cases ? { ...e, cases } : e;
}

export function isStatementExpr(expr: Expr): boolean {
  if (expr.k === "assign" || expr.k === "update") return true;
  if (expr.k === "unary" && (expr.op === "await" || expr.op === "delete")) return true;
  if (expr.k === "call") {
    const root = calleeRoot(expr.callee);
    return root === "console" || root === "alert" || root === "localStorage" || root === "sessionStorage" || root === "history";
  }
  return false;
}

function calleeRoot(e: Expr): string | undefined {
  if (e.k === "id") return e.name;
  if (e.k === "member") return calleeRoot(e.object);
  return undefined;
}

export function classifyImport(source: string): ImportKind {
  if (/^[./].*\?(build|raw)$/.test(source)) return "json";
  const clean = source.split(/[?#]/)[0].toLowerCase();
  if (/\.(css|scss|sass)$/.test(clean)) return "style";
  if (clean.endsWith(".sinth")) return "sinth";
  if (clean.endsWith(".json")) return "json";
  if (/^https?:\/\//.test(clean) || clean.startsWith("//")) return "script";
  if (/\.(m?js|ts|mts|jsx|tsx)$/.test(clean)) return "module";
  if (clean.startsWith("sinth:")) return "sinth";
  if (clean.startsWith(".") || clean.startsWith("/")) return "sinth";
  return "module";
}

export function parseProgram(source: string, file: string): SinthFile {
  return new Parser(source, file).parseProgram();
}

export function parseSinth(source: string, file: string): SinthFile {
  return new Parser(source, file).parseFile();
}

/** An identifier or a property path (a.b, a[0]): safe to evaluate more than once. */
function isSimpleRef(e: Expr): boolean {
  if (e.k === "id") return true;
  if (e.k === "member") return isSimpleRef(e.object);
  if (e.k === "index") return isSimpleRef(e.object) && e.index.k === "lit";
  return false;
}

/** Replaces every occurrence of the subject expression (compared structurally) with another expression. */
function replaceExpr(e: Expr, target: Expr, by: Expr): Expr {
  const key = JSON.stringify(stripLoc(target));
  const walk = (x: unknown): unknown => {
    if (Array.isArray(x)) return x.map(walk);
    if (!x || typeof x !== "object") return x;
    if ("k" in (x as object) && JSON.stringify(stripLoc(x)) === key) return by;
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(x as Record<string, unknown>)) out[k] = k === "loc" ? v : walk(v);
    return out;
  };
  return walk(e) as Expr;
}

function stripLoc(x: unknown): unknown {
  if (Array.isArray(x)) return x.map(stripLoc);
  if (!x || typeof x !== "object") return x;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(x as Record<string, unknown>)) if (k !== "loc") out[k] = stripLoc(v);
  return out;
}

function buildCond(arms: { test?: Expr; body: Expr }[], fallback: Expr): Expr {
  let out = fallback;
  for (let i = arms.length - 1; i >= 0; i--) {
    const a = arms[i];
    out = a.test ? { k: "cond", test: a.test, then: a.body, else: out, loc: a.body.loc } : a.body;
  }
  return out;
}
