import { Loc } from "./diagnostics";

export type BaseType = "str" | "num" | "int" | "bool" | "obj" | "ui" | "any" | "void" | "fn";

export interface TypeRef {
  base: BaseType;
  array: number;
  nullable: boolean;
  name?: string;
}

export interface TypeField {
  name: string;
  type: TypeRef;
  loc: Loc;
}

export interface TypeDecl {
  name: string;
  fields?: TypeField[];
  values?: (string | number)[];
  loc: Loc;
}

export interface MatchCases {
  subject: Expr;
  values: Expr[];
  complete: boolean;
  loc: Loc;
}

export interface Provide {
  name: string;
  value: Expr;
  loc: Loc;
}

export interface Inject {
  name: string;
  type?: TypeRef;
  fallback?: Expr;
  loc: Loc;
}

export type LiteralValue = string | number | boolean | null;

export type Expr =
  | { k: "lit"; value: LiteralValue; loc: Loc }
  | { k: "tpl"; parts: (string | Expr)[]; loc: Loc }
  | { k: "id"; name: string; loc: Loc }
  | { k: "member"; object: Expr; prop: string; optional: boolean; loc: Loc }
  | { k: "index"; object: Expr; index: Expr; optional: boolean; loc: Loc }
  | { k: "call"; callee: Expr; args: Arg[]; optional: boolean; memo: boolean; loc: Loc }
  | { k: "new"; callee: Expr; args: Arg[]; loc: Loc }
  | { k: "unary"; op: "!" | "-" | "+" | "~" | "typeof" | "await" | "delete"; arg: Expr; loc: Loc }
  | { k: "binary"; op: BinaryOp; left: Expr; right: Expr; loc: Loc }
  | { k: "cond"; test: Expr; then: Expr; else: Expr; cases?: MatchCases; loc: Loc }
  | { k: "assign"; op: AssignOp; target: Expr; value: Expr; loc: Loc }
  | { k: "update"; op: "++"; prefix: boolean; target: Expr; loc: Loc }
  | { k: "array"; items: ArrayItem[]; loc: Loc }
  | { k: "object"; props: ObjectProp[]; loc: Loc }
  | { k: "arrow"; params: Param[]; body: Expr | Stmt[]; async: boolean; loc: Loc }
  | { k: "range"; args: Expr[]; loc: Loc }
  | { k: "regex"; pattern: string; flags: string; loc: Loc };

export type BinaryOp =
  | "+" | "-" | "*" | "/" | "%" | "**"
  | "==" | "!=" | "<" | ">" | "<=" | ">="
  | "&&" | "||" | "??";

export type AssignOp = "=" | "+=" | "-=" | "*=" | "/=" | "%=" | "**=" | "??=" | "&&=" | "||=";

export interface Arg {
  name?: string;
  value: Expr;
  spread: boolean;
  loc: Loc;
}

export interface ArrayItem {
  value: Expr;
  spread: boolean;
}

export interface ObjectProp {
  key: string;
  computedKey?: Expr;
  value: Expr;
  spread: boolean;
  loc: Loc;
}

export interface Param {
  name: string;
  type?: TypeRef;
  defaultValue?: Expr;
  optional: boolean;
  rest: boolean;
  bindable?: boolean;
  loc: Loc;
}

export interface VarDecl {
  kind: "var" | "const" | "computed";
  name: string;
  type?: TypeRef;
  init?: Expr;
  persist: boolean;
  loc: Loc;
}

export type Stmt =
  | { k: "expr"; expr: Expr; loc: Loc }
  | { k: "var"; decl: VarDecl; loc: Loc }
  | { k: "if"; test: Expr; then: Stmt[]; else?: Stmt[]; cases?: MatchCases; loc: Loc }
  | { k: "for"; names: string[]; iter: Expr; filter?: Expr; body: Stmt[]; loc: Loc }
  | { k: "while"; test: Expr; body: Stmt[]; loc: Loc }
  | { k: "try"; body: Stmt[]; param?: string; handler?: Stmt[]; finalizer?: Stmt[]; loc: Loc }
  | { k: "throw"; value: Expr; loc: Loc }
  | { k: "return"; value?: Expr; loc: Loc }
  | { k: "break"; loc: Loc }
  | { k: "continue"; loc: Loc };

export interface Attr {
  name: string;
  modifiers: string[];
  value: Expr | null;
  handler?: Stmt[];
  loc: Loc;
}

export type Node =
  | ElementNode
  | { k: "text"; expr: Expr; loc: Loc }
  | IfNode
  | ForNode
  | TryNode
  | AwaitNode
  | { k: "slot"; name: string; fallback: Node[]; values?: { name: string; value: Expr }[]; loc: Loc }
  | { k: "stmt"; stmt: Stmt; loc: Loc }
  | { k: "var"; decl: VarDecl; loc: Loc };

export interface ElementNode {
  k: "element";
  name: string;
  attrs: Attr[];
  children: Node[];
  slots: SlotFill[];
  takes?: ImportSpecifier[];
  hasBody: boolean;
  /** Written as Html.Name: always the built-in element, even where a component of that name is in scope. */
  builtin?: boolean;
  loc: Loc;
}

export interface SlotFill {
  takes?: ImportSpecifier[];
  name: string;
  children: Node[];
  loc: Loc;
}

export interface Transition {
  name: string;
  builtin: boolean;
  duration?: Expr;
}

export const TRANSITIONS: readonly string[] = ["move", "fade", "blur", "scale", "slide"];

export interface IfBranch {
  test?: Expr;
  body: Node[];
  loc: Loc;
}

export interface CatchBranch {
  name?: string;
  retry?: string;
  body: Node[];
}

export interface TryNode {
  k: "try";
  body: Node[];
  handler: CatchBranch;
  loc: Loc;
}

export interface AwaitNode {
  k: "await";
  value: Expr;
  pending: Node[];
  name?: string;
  body: Node[];
  handler?: CatchBranch;
  loc: Loc;
}

export interface IfNode {
  k: "if";
  branches: IfBranch[];
  cases?: MatchCases;
  persist: boolean;
  delay?: Expr;
  transition?: Transition;
  loc: Loc;
}

export interface ForNode {
  k: "for";
  names: string[];
  iter: Expr;
  keyExpr?: Expr;
  filter?: Expr;
  body: Node[];
  empty?: Node[];
  transition?: Transition;
  loc: Loc;
}

export interface StyleBlock {
  global: boolean;
  lang: "sinth" | "css" | "scss";
  raw: string;
  loc: Loc;
}

export interface ScriptBlock {
  raw: string;
  attrs: Record<string, string>;
  loc: Loc;
}

export interface FunctionDecl {
  name: string;
  params: Param[];
  returnType?: TypeRef;
  body: Stmt[];
  view?: Node[];
  async: boolean;
  loc: Loc;
  end?: Loc;
}

export interface Lifecycle {
  kind: "mount" | "destroy";
  body: Stmt[];
  loc: Loc;
}

export interface Watcher {
  expr: Expr;
  body: Stmt[];
  loc: Loc;
}

export interface ComponentDecl {
  name: string;
  params: Param[];
  vars: VarDecl[];
  functions: FunctionDecl[];
  body: Node[];
  styles: StyleBlock[];
  scripts: ScriptBlock[];
  lifecycle: Lifecycle[];
  watchers: Watcher[];
  provides: Provide[];
  injects: Inject[];
  customTag?: string;
  exported: boolean;
  file: string;
  loc: Loc;
  end?: Loc;
}

export type ImportKind = "sinth" | "style" | "module" | "script" | "font" | "json" | "library";

export interface ImportSpecifier {
  name: string;
  alias: string;
  loc: Loc;
}

export interface ImportDecl {
  kind: ImportKind;
  source: string;
  defaultName?: string;
  namespace?: string;
  named: ImportSpecifier[];
  attrs: Record<string, string | boolean>;
  sideEffect: boolean;
  lazy?: boolean;
  fetched?: boolean;
  type?: TypeRef;
  loc: Loc;
}

export interface MetaEntry {
  key: string;
  value: Expr;
  loc: Loc;
}

export interface SinthFile {
  path: string;
  id: string;
  source: string;
  isPage: boolean;
  /** Route parameters from `[name]` segments in the page's path, e.g. `pages/blog/[slug].sinth`. */
  params?: string[];
  /** The page has a `.server.ts` file next to it and is rendered for each request with its `data`. */
  server?: boolean;
  imports: ImportDecl[];
  /** Names declared with 'private', which other files cannot import. */
  hidden?: string[];
  meta: MetaEntry[];
  externs: { name: string; loc: Loc }[];
  types: TypeDecl[];
  typeRefs: { ref: TypeRef; loc: Loc }[];
  provides: Provide[];
  injects: Inject[];
  vars: VarDecl[];
  functions: FunctionDecl[];
  components: ComponentDecl[];
  styles: StyleBlock[];
  scripts: ScriptBlock[];
  lifecycle: Lifecycle[];
  watchers: Watcher[];
  body: Node[];
  program?: Stmt[];
}

export const TYPE_NAMES: ReadonlySet<string> = new Set(["str", "num", "int", "bool", "obj", "ui", "any", "void", "fn"]);
