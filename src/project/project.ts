import { lookStyles } from "../compiler/looks";
import { pageMode, themedCss } from "../compiler/theme";
import * as fs from "fs";
import * as path from "path";
import { createRequire } from "module";
import { ImportDecl, Node, SinthFile } from "../compiler/ast";
import { CodegenOptions, compileModule, collectExports, ModuleExports, ModuleOutput, ResolvedImport } from "../compiler/codegen";
import { Diagnostic, Loc, SinthError, suggest } from "../compiler/diagnostics";
import { dataConstants, isPlainData, sharesObjects, usesBrowser } from "../compiler/page-data";
import { evaluatePaths, prerenderPage, PrerenderHost } from "../compiler/prerender";
import { MetaValue } from "../compiler/html";
import { parseSinth } from "../compiler/parser";
import { ScssCompiler } from "../compiler/style";
import { GENERATED_FILE, runBuildModule } from "./build-module";
import { checkAddress, RemoteData } from "./remote";
import type { BuildModuleResult } from "./build-module-runner";
import { realRoot, SinthConfig, staticDirPath } from "./config";
import { PUBLIC_PREFIX, publicEnv } from "./env";

export const PACKAGE_ROOT = path.resolve(__dirname, "..", "..");
export const RUNTIME_PATH = path.join(PACKAGE_ROOT, "dist", "runtime", "index.js");
export const ROUTER_PATH = path.join(PACKAGE_ROOT, "dist", "runtime", "router.js");
export const ERRORS_RUNTIME_PATH = path.join(PACKAGE_ROOT, "dist", "runtime", "errors.js");
export const LIB_ROOT = path.join(PACKAGE_ROOT, "lib");
export const PROGRAM_OPTIONS = { runtime: "sinth-runtime", dev: true, persistPrefix: "sinth:program" };
export const TEST_FILE = /\.test\.sinth$/;
const PROGRAM_LIBRARIES = new Set(["system", "test"]);
export const UI_LIBRARY_PATH = path.join(LIB_ROOT, "ui", "index.sinth");

const LEGACY_LIBRARIES: Record<string, string> = { SinthUI: "sinth:ui" };
const IGNORED_DIRS = new Set(["node_modules", ".git", ".sinth", ".wrangler", ".vscode", ".idea"]);
const ROOT_MODULE_DIRS = new Set(["components", "libraries", "lib", "styles", "assets", "public"]);

function printsLines(nodes: readonly Node[]): boolean {
  return nodes.some(node => {
    if (node.k === "text") return node.expr.k === "call" && node.expr.callee.k === "id" && node.expr.callee.name === "print";
    if (node.k === "if") return node.branches.some(b => printsLines(b.body));
    if (node.k === "for") return printsLines(node.body) || printsLines(node.empty ?? []);
    if (node.k === "try") return printsLines(node.body) || printsLines(node.handler.body);
    return false;
  });
}

function standsAlone(parsed: SinthFile): boolean {
  if (parsed.meta.length || parsed.styles.length) return false;
  if (parsed.imports.some(i => i.source.startsWith("sinth:") && PROGRAM_LIBRARIES.has(i.source.slice(6)))) return true;
  const own = [...parsed.functions, ...parsed.vars].some(d => d.name === "print") || parsed.imports.some(i => i.named.some(s => s.alias === "print"));
  return !own && printsLines(parsed.body);
}

export interface PageInfo {
  file: string;
  route: string;
  outFile: string;
}

export interface PageInstance {
  page: PageInfo;
  prerendered: string;
  meta: MetaValue[];
  params?: Record<string, string>;
  /** Values of page constants made from imported data, for pages that share one script. */
  data?: Record<string, unknown>;
}

export interface CompiledPage {
  page: PageInfo;
  module: ModuleOutput;
  graph: string[];
  interactive: boolean;
  /** The `.server.ts` file of a page that is rendered for each request. */
  server?: string;
  /** One entry per generated HTML file. Static routes have exactly one; dynamic routes one per `paths` item. */
  instances: PageInstance[];
  styleImports: string[];
  externalStyles: string[];
  externalScripts: { src: string; attrs: Record<string, string | boolean> }[];
  fonts: string[];
  warnings: Diagnostic[];
}

interface Snapshot {
  files: Map<string, SinthFile>;
  found: Map<string, string | undefined>;
  folders: Map<string, Set<string>>;
}

export class Project {
  private readonly parsed = new Map<string, { mtime: number; file: SinthFile }>();
  private compiled = new Map<string, ModuleOutput>();
  private readonly resolved = new Map<string, ResolvedImport[]>();
  private readonly buildModules = new Map<string, BuildModuleResult>();
  private readonly pageResults = new Map<string, CompiledPage>();
  private readonly unsaved = new Map<string, { text: string; version: number }>();
  private readonly exports = new WeakMap<SinthFile, ModuleExports>();
  private snapshot: Snapshot | undefined;
  private edited: string[] | undefined;
  private edits = 0;
  private scssCompiler: ScssCompiler | undefined | null = null;

  readonly root: string;
  readonly remote: RemoteData;

  constructor(root: string, readonly config: SinthConfig, readonly dev: boolean) {
    this.root = realRoot(root);
    this.remote = new RemoteData(this.root, dev);
  }

  invalidate(): void {
    const edited = this.edited;
    this.edited = undefined;
    if (edited && edited.every(f => this.parsed.has(f) && fs.existsSync(f))) {
      this.forget(edited);
      return;
    }
    this.compiled = new Map();
    this.resolved.clear();
    this.pageResults.clear();
    if (!this.dev) this.buildModules.clear();
    if (!this.dev) this.remote.forget();
  }

  steady<T>(run: () => T): T {
    if (this.snapshot) return run();
    this.snapshot = { files: new Map(), found: new Map(), folders: new Map() };
    try {
      return run();
    } finally {
      this.snapshot = undefined;
    }
  }

  onlyEdited(files: string[]): void {
    if (this.dev && files.every(f => f.endsWith(".sinth"))) this.edited = files.map(f => path.resolve(f));
  }

  setUnsaved(file: string, text: string | undefined): void {
    const abs = path.resolve(file);
    if (text === undefined) this.unsaved.delete(abs);
    else this.unsaved.set(abs, { text, version: ++this.edits });
  }

  sourceOf(file: string): string {
    return this.unsaved.get(path.resolve(file))?.text ?? fs.readFileSync(file, "utf-8");
  }

  private forget(files: string[]): void {
    const stale = new Set(files);
    for (let before = -1; before !== stale.size;) {
      before = stale.size;
      for (const [file, imports] of this.resolved) if (imports.some(i => stale.has(i.specifier))) stale.add(file);
    }
    for (const file of stale) {
      this.compiled.delete(file);
      this.resolved.delete(file);
    }
    for (const [file, page] of this.pageResults) if (stale.has(file) || page.graph.some(f => stale.has(f))) this.pageResults.delete(file);
  }

  /** Runs `?build` modules again on the next build. The dev server calls it when anything but Sinth and style files changes. */
  forgetBuildModules(): void {
    this.buildModules.clear();
    this.remote.forget();
  }

  buildModule(file: string, loc?: Loc): BuildModuleResult {
    let result = this.buildModules.get(file);
    if (!result) this.buildModules.set(file, (result = runBuildModule(this.root, file, this.dev, loc)));
    return result;
  }

  /** Modules in pages/ whose name ends in the file they create, like `feed.xml.ts`. */
  findGeneratedFiles(): { name: string; file: string }[] {
    const base = this.config.pagesDir;
    const out: { name: string; file: string }[] = [];
    const walk = (dir: string): void => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          if (!IGNORED_DIRS.has(entry.name) && !entry.name.startsWith(".") && !entry.name.startsWith("_")) walk(full);
          continue;
        }
        const name = GENERATED_FILE.exec(entry.name)?.[1];
        if (name) out.push({ name: path.relative(base, path.join(dir, name)).replace(/\\/g, "/"), file: full });
      }
    };
    if (fs.existsSync(base)) walk(base);
    return out;
  }

  getFile(file: string): SinthFile {
    const abs = path.resolve(file);
    const known = this.snapshot?.files.get(abs);
    if (known) return known;
    const parsed = this.readFile(abs);
    this.snapshot?.files.set(abs, parsed);
    return parsed;
  }

  private readFile(abs: string): SinthFile {
    let stat: fs.Stats;
    try {
      stat = fs.statSync(abs);
    } catch {
      throw new SinthError("E0600", `File not found: ${path.relative(this.root, abs) || abs}`);
    }
    const unsaved = this.unsaved.get(abs);
    const stamp = unsaved ? -unsaved.version : stat.mtimeMs;
    const cached = this.parsed.get(abs);
    if (cached && cached.mtime === stamp) {
      cached.file.server = cached.file.isPage && !!this.serverFile(abs);
      return cached.file;
    }
    const parsed = parseSinth(unsaved?.text ?? fs.readFileSync(abs, "utf-8"), abs);
    parsed.id = this.stableId(abs);
    parsed.isPage = this.isPageFile(abs, parsed);
    if (parsed.isPage) {
      const rel = relativeInside(this.pagesBase(), abs);
      const params = rel ? routeParams(rel) : [];
      if (params.length) parsed.params = params;
      parsed.server = !!this.serverFile(abs);
    }
    this.parsed.set(abs, { mtime: stamp, file: parsed });
    return parsed;
  }

  stableId(abs: string): string {
    const shipped = relativeInside(LIB_ROOT, abs);
    return shipped ? `sinth:${shipped.replace(/\\/g, "/")}` : path.relative(this.root, abs).replace(/\\/g, "/");
  }

  /** The file with `load` next to a page, which makes it a page that is rendered for each request. */
  serverFile(page: string): string | undefined {
    const base = path.resolve(page).replace(/\.sinth$/, ".server.");
    return ["ts", "js", "mjs"].map(ext => base + ext).find(f => this.exists(f));
  }

  private exists(file: string): boolean {
    if (!this.snapshot) return fs.existsSync(file);
    const dir = path.dirname(file);
    let names = this.snapshot.folders.get(dir);
    if (!names) {
      try {
        names = new Set(fs.readdirSync(dir));
      } catch {
        names = new Set();
      }
      this.snapshot.folders.set(dir, names);
    }
    return names.has(path.basename(file));
  }

  /** Why a file must not be bundled for the browser, when it is the server file of a page. */
  serverOnly(file: string): string | undefined {
    const page = path.resolve(file).replace(/\.server\.(ts|js|mjs)$/, ".sinth");
    if (page === path.resolve(file) || !fs.existsSync(page)) return undefined;
    return `${path.relative(this.root, file).replace(/\\/g, "/")} runs on the server and cannot be imported for the browser`;
  }

  /**
   * A file is a page when it lives in the pages folder (or, without one, in the source folder: the
   * project root or app/),
   * is not hidden behind a leading underscore, and is not a pure component module.
   */
  private isPageFile(abs: string, parsed: SinthFile): boolean {
    const pagesDir = this.config.pagesDir;
    const hasPagesDir = fs.existsSync(pagesDir);
    const base = hasPagesDir ? pagesDir : this.config.srcDir;
    const rel = relativeInside(base, abs);
    if (!rel) return false;
    const parts = rel.split(/[\\/]/);
    if (parts.some(p => p.startsWith("_") || p.startsWith(".") || IGNORED_DIRS.has(p))) return false;
    if (relativeInside(this.config.outDir, abs)) return false;
    if (!hasPagesDir && parts.length > 1 && ROOT_MODULE_DIRS.has(parts[0])) return false;
    if (!hasPagesDir && standsAlone(parsed)) return false;
    const hasPageContent = parsed.body.length > 0 || parsed.meta.length > 0;
    if (hasPageContent) return true;
    const isModule = parsed.components.length > 0 || parsed.functions.length > 0;
    return hasPagesDir && !isModule;
  }

  scss(): ScssCompiler | undefined {
    if (this.scssCompiler !== null) return this.scssCompiler;
    const loaders = [createRequire(path.join(this.root, "package.json")), createRequire(__filename)];
    for (const load of loaders) {
      try {
        const sass = load("sass") as { compileString(src: string, opts: { loadPaths: string[]; style: string }): { css: string } };
        this.scssCompiler = (src: string, file: string): string => {
          try {
            return sass.compileString(src, { loadPaths: [path.dirname(file), this.config.srcDir, this.root], style: "expanded" }).css;
          } catch (err) {
            throw new SinthError("E0402", `SCSS error: ${(err as Error).message.split("\n")[0]}`, { file, line: 1, col: 1 });
          }
        };
        return this.scssCompiler;
      } catch {
        continue;
      }
    }
    this.scssCompiler = undefined;
    return undefined;
  }

  findPages(skipBroken = false): PageInfo[] {
    const pagesDir = this.config.pagesDir;
    const base = fs.existsSync(pagesDir) ? pagesDir : this.config.srcDir;
    const out: PageInfo[] = [];
    const walk = (dir: string): void => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          if (IGNORED_DIRS.has(entry.name) || entry.name.startsWith(".") || full === this.config.outDir) continue;
          if (base === this.config.srcDir && ROOT_MODULE_DIRS.has(entry.name)) continue;
          walk(full);
        } else if (entry.name.endsWith(".sinth") && !entry.name.startsWith("_") && !TEST_FILE.test(entry.name)) {
          try {
            if (this.getFile(full).isPage) out.push(this.pageInfo(full, base));
          } catch (err) {
            if (!skipBroken || !(err instanceof SinthError)) throw err;
          }
        }
      }
    };
    walk(base);
    return out.sort((a, b) => a.route.localeCompare(b.route));
  }

  private pagesBase(): string {
    return fs.existsSync(this.config.pagesDir) ? this.config.pagesDir : this.config.srcDir;
  }

  pageInfo(file: string, base = this.pagesBase()): PageInfo {
    const rel = path.relative(base, file).replace(/\\/g, "/").replace(/\.sinth$/, "");
    const outRel = rel + ".html";
    const route = "/" + (rel === "index" ? "" : rel.endsWith("/index") ? rel.slice(0, -6) : rel);
    return { file: path.resolve(file), route, outFile: outRel };
  }

  private resolveFile(candidate: string, exts: string[]): string | undefined {
    const found = this.snapshot?.found;
    if (!found) return this.lookUp(candidate, exts);
    const key = [candidate, ...exts].join("\n");
    if (!found.has(key)) found.set(key, this.lookUp(candidate, exts));
    return found.get(key);
  }

  private lookUp(candidate: string, exts: string[]): string | undefined {
    const tries = [candidate, ...exts.map(e => candidate + e), ...exts.map(e => path.join(candidate, "index" + e))];
    for (const t of tries) {
      try {
        if (fs.statSync(t).isFile()) return t;
      } catch {
        continue;
      }
    }
    return undefined;
  }

  private resolveBare(spec: string, from: string): { kind: "sinth" | "module"; path: string } | undefined {
    for (const lib of this.config.libraryPaths) {
      const sinth = this.resolveFile(path.join(lib, spec), [".sinth"]);
      if (sinth) return { kind: "sinth", path: sinth };
      const js = this.resolveFile(path.join(lib, spec), [".js", ".mjs", ".ts"]);
      if (js) return { kind: "module", path: js };
    }
    const parts = spec.split("/");
    const pkgName = spec.startsWith("@") ? parts.slice(0, 2).join("/") : parts[0];
    const sub = spec.slice(pkgName.length + 1);
    for (let dir = path.dirname(from); ; dir = path.dirname(dir)) {
      const pkgDir = path.join(dir, "node_modules", pkgName);
      const pkgJson = path.join(pkgDir, "package.json");
      if (fs.existsSync(pkgJson)) {
        if (sub.endsWith(".sinth")) return { kind: "sinth", path: path.join(pkgDir, sub) };
        try {
          const meta = JSON.parse(fs.readFileSync(pkgJson, "utf-8")) as { sinth?: string };
          if (!sub && typeof meta.sinth === "string") return { kind: "sinth", path: path.join(pkgDir, meta.sinth) };
          if (sub) {
            const sinth = this.resolveFile(path.join(pkgDir, sub), [".sinth"]);
            if (sinth) return { kind: "sinth", path: sinth };
          }
        } catch {
          return undefined;
        }
        return undefined;
      }
      if (path.dirname(dir) === dir) return undefined;
    }
  }

  resolveImports(file: SinthFile): ResolvedImport[] {
    const cached = this.resolved.get(file.path);
    if (cached) return cached;
    const out: ResolvedImport[] = [];
    for (const decl of file.imports) out.push(this.resolveImport(decl, file));
    this.resolved.set(file.path, out);
    return out;
  }

  private notFound(decl: ImportDecl, tried?: string): never {
    throw new SinthError("E0601", `Cannot find '${decl.source}'`, decl.loc, tried ? `Looked for ${path.relative(this.root, tried) || tried}` : undefined);
  }

  resolveImport(decl: ImportDecl, file: SinthFile): ResolvedImport {
    const resolved = this.resolveSource(decl, file);
    const reason = resolved.kind === "module" ? this.serverOnly(resolved.specifier) : undefined;
    if (reason) throw new SinthError("E0718", reason, decl.loc, "Return the values from 'load' and read them as 'data', or move shared code to a file of its own");
    return resolved;
  }

  private resolveSource(decl: ImportDecl, file: SinthFile): ResolvedImport {
    const from = file.path;
    let source = decl.source;
    if (decl.fetched) {
      checkAddress(source, decl.loc);
      return { decl, kind: "json", specifier: source, json: this.remote.read(source, decl.loc) };
    }
    if (decl.kind === "library") {
      const mapped = LEGACY_LIBRARIES[source];
      if (!mapped) {
        const s = suggest(source, Object.keys(LEGACY_LIBRARIES));
        throw new SinthError("E0605", `Unknown library '${source}'`, decl.loc, s ? `Did you mean '${s}'?` : "Import files with a path, e.g. import \"./components/Card.sinth\"");
      }
      source = mapped;
      decl = { ...decl, kind: "sinth", source, sideEffect: true };
    }
    if (source === "sinth:env") {
      const env = publicEnv(this.root, this.dev ? "development" : "production");
      for (const s of decl.named) {
        if (s.name in env) continue;
        const near = suggest(s.name, Object.keys(env));
        throw new SinthError("E0607", `Environment variable '${s.name}' is not set`, s.loc, near ? `Did you mean '${near}'?`
          : !s.name.startsWith(PUBLIC_PREFIX) ? `Only variables starting with ${PUBLIC_PREFIX} are available in pages, so secrets never reach the browser. Rename it to ${PUBLIC_PREFIX}${s.name}`
          : `Add ${s.name}=... to .env (or .env.production for builds), or set it in the environment of the build`);
      }
      return { decl: { ...decl, kind: "json" }, kind: "json", specifier: "sinth:env", json: env };
    }
    if (source.startsWith("sinth:")) {
      const name = source.slice(6);
      const target = this.resolveFile(path.join(LIB_ROOT, name), [".sinth"]);
      if (!target) {
        const available = fs.existsSync(LIB_ROOT) ? fs.readdirSync(LIB_ROOT) : [];
        throw new SinthError("E0605", `Unknown built-in library '${source}'`, decl.loc, available.length ? `Available: ${available.map(a => "sinth:" + a).join(", ")}` : undefined);
      }
      return this.sinthImport({ ...decl, kind: "sinth" }, target);
    }
    const isRelative = source.startsWith("./") || source.startsWith("../");
    const isRootAbs = source.startsWith("/") && !source.startsWith("//");
    const isUrl = /^(https?:)?\/\//.test(source);
    const localBase = isRootAbs ? this.rootPath(source) : path.resolve(path.dirname(from), source);

    switch (decl.kind) {
      case "style": {
        if (isUrl) return { decl, kind: "style", specifier: source };
        if (isRelative || isRootAbs) {
          const target = this.resolveFile(localBase, [".css", ".scss", ".sass"]);
          if (!target) this.notFound(decl, localBase);
          return { decl, kind: "style", specifier: target };
        }
        return { decl, kind: "style", specifier: source };
      }
      case "font":
        return { decl, kind: "font", specifier: source };
      case "json": {
        const query = /\?(build|raw)$/.exec(source)?.[1];
        const base = query ? localBase.slice(0, -query.length - 1) : localBase;
        const target = this.resolveFile(base, query === "build" ? [".ts", ".js", ".mjs"] : []);
        if (!target) this.notFound(decl, base);
        if (query === "raw") {
          if (decl.named.length) throw new SinthError("E0603", `'${source}' is text and has no named exports`, decl.loc, `Import it with a name: import text from "${source}"`);
          return { decl, kind: "json", specifier: target, json: fs.readFileSync(target, "utf-8").replace(/^\uFEFF/, "") };
        }
        if (query === "build") {
          const result = this.buildModule(target, decl.loc);
          if (result.kind === "bytes") throw new SinthError("E0612", `${path.relative(this.root, target)} returned binary data, which cannot be stored in a page`, decl.loc);
          return { decl, kind: "json", specifier: target, json: result.kind === "error" ? null : result.value };
        }
        try {
          return { decl, kind: "json", specifier: target, json: JSON.parse(fs.readFileSync(target, "utf-8")) };
        } catch (err) {
          throw new SinthError("E0606", `Invalid JSON in '${source}': ${(err as Error).message}`, decl.loc);
        }
      }
      case "script": {
        if (isUrl) return { decl, kind: "script", specifier: source };
        const target = this.resolveFile(localBase, [".js", ".mjs", ".ts"]);
        if (!target) this.notFound(decl, localBase);
        return { decl: { ...decl, kind: "module" }, kind: "module", specifier: target };
      }
      case "sinth": {
        if (isRelative || isRootAbs) {
          const target = this.resolveFile(localBase, [".sinth"]);
          if (!target) {
            const js = this.resolveFile(localBase, [".js", ".mjs", ".ts", ".tsx", ".jsx"]);
            if (js) return { decl: { ...decl, kind: "module" }, kind: "module", specifier: js };
            this.notFound(decl, localBase + (localBase.endsWith(".sinth") ? "" : ".sinth"));
          }
          return this.sinthImport(decl, target);
        }
        const bare = this.resolveBare(source, from);
        if (bare?.kind === "sinth") return this.sinthImport(decl, bare.path);
        if (bare) return { decl: { ...decl, kind: "module" }, kind: "module", specifier: bare.path };
        throw new SinthError("E0601", `Cannot find Sinth module '${source}'`, decl.loc);
      }
      case "module": {
        if (isUrl) return { decl, kind: "script", specifier: source };
        if (isRelative || isRootAbs) {
          const target = this.resolveFile(localBase, [".js", ".mjs", ".ts", ".tsx", ".jsx"]);
          if (!target) {
            const sinth = this.resolveFile(localBase, [".sinth"]);
            if (sinth) return this.sinthImport({ ...decl, kind: "sinth" }, sinth);
            this.notFound(decl, localBase);
          }
          return { decl, kind: "module", specifier: target };
        }
        const bare = this.resolveBare(source, from);
        if (bare?.kind === "sinth") return this.sinthImport({ ...decl, kind: "sinth" }, bare.path);
        if (bare) return { decl, kind: "module", specifier: bare.path };
        if (LEGACY_LIBRARIES[source]) return this.resolveImport({ ...decl, kind: "library" }, file);
        return { decl, kind: "module", specifier: source };
      }
      default:
        throw new SinthError("E0607", `Unsupported import '${source}'`, decl.loc);
    }
  }

  private sinthImport(decl: ImportDecl, target: string): ResolvedImport {
    const other = this.getFile(target);
    if (other.isPage) throw new SinthError("E0608", `Cannot import page '${decl.source}'; pages are entry points`, decl.loc, "Pages are entry points. Move shared components to components/ (or a file starting with '_') and import that");
    let exports = this.exports.get(other);
    if (!exports) this.exports.set(other, (exports = collectExports(other)));
    return { decl: { ...decl, kind: "sinth" }, kind: "sinth", specifier: target, exports };
  }

  persistPrefix(file: string): string {
    return "sinth:" + path.relative(this.root, file).replace(/\\/g, "/").replace(/\.sinth$/, "");
  }

  compile(file: string, stack: string[] = []): ModuleOutput {
    const abs = path.resolve(file);
    const cached = this.compiled.get(abs);
    if (cached) return cached;
    if (stack.includes(abs)) {
      const cycle = [...stack.slice(stack.indexOf(abs)), abs].map(p => path.relative(this.root, p)).join(" -> ");
      throw new SinthError("E0609", `Circular import: ${cycle}`);
    }
    const parsed = this.getFile(abs);
    const imports = this.resolveImports(parsed);
    for (const imp of imports) if (imp.kind === "sinth") this.compile(imp.specifier, [...stack, abs]);
    const out = compileModule(parsed, imports, this.compileOptions(parsed));
    this.compiled.set(abs, out);
    return out;
  }

  /** The styles of a compiled file. For sinth:ui they include the look chosen in the config. */
  css(file: string): string {
    const css = this.compile(file).css;
    if (path.resolve(file) !== UI_LIBRARY_PATH) return this.compiled.has(UI_LIBRARY_PATH) ? pageMode(css, this.config.ui.theme.mode) : css;
    const look = lookStyles(this.config.ui.look).map(name => fs.readFileSync(path.join(LIB_ROOT, "ui", "looks", name + ".css"), "utf-8")).join("\n");
    return themedCss(css, look, this.config.ui.theme);
  }

  private compileOptions(file: SinthFile): CodegenOptions {
    return { runtime: "sinth-runtime", dev: this.dev, sourcemap: this.config.sourcemap, scss: this.hasScss(file) ? this.scss() : undefined, persistPrefix: this.persistPrefix(path.resolve(file.path)) };
  }

  private hasScss(file: SinthFile): boolean {
    return file.styles.some(s => s.lang === "scss") || file.components.some(c => c.styles.some(s => s.lang === "scss"));
  }

  moduleGraph(entry: string): string[] {
    const seen = new Set<string>();
    const order: string[] = [];
    const visit = (f: string): void => {
      if (seen.has(f)) return;
      seen.add(f);
      for (const imp of this.resolveImports(this.getFile(f))) if (imp.kind === "sinth") visit(imp.specifier);
      order.push(f);
    };
    visit(path.resolve(entry));
    return order;
  }

  lazyFiles(graph: string[]): string[] {
    const files = new Set<string>();
    for (const f of graph) for (const imp of this.resolveImports(this.getFile(f))) if (imp.decl.lazy && imp.kind === "sinth") for (const later of this.moduleGraph(imp.specifier)) files.add(later);
    return [...files];
  }

  compilePage(page: PageInfo): CompiledPage {
    const known = this.pageResults.get(page.file);
    if (known) return known;
    const result = this.renderPage(page);
    if (this.dev) this.pageResults.set(page.file, result);
    return result;
  }

  private renderPage(page: PageInfo): CompiledPage {
    let module = this.compile(page.file);
    const graph = this.moduleGraph(page.file);
    for (const f of graph) {
      const library = path.relative(LIB_ROOT, f).split(path.sep)[0];
      if (!PROGRAM_LIBRARIES.has(library)) continue;
      const user = graph.map(g => this.getFile(g)).find(g => this.resolveImports(g).some(i => i.specifier === f));
      const at = user?.imports.find(i => i.source === `sinth:${library}`)?.loc;
      throw new SinthError("E0615", `'sinth:${library}' works in programs, not in pages`, at, library === "system" ? "Pages run in the browser. Read files at build time with import data from \"./data.ts?build\", or in functions/" : "Put the test into a file ending in .test.sinth and run: sinth test");
    }
    let interactive = this.needsRuntime(page.file);
    const styleImports: string[] = [];
    const externalStyles: string[] = [];
    const externalScripts: CompiledPage["externalScripts"] = [];
    const fonts: string[] = [];
    const warnings: Diagnostic[] = [];
    for (const f of graph) {
      const out = this.compile(f);
      warnings.push(...out.diagnostics.warnings);
      for (const imp of this.resolveImports(this.getFile(f))) {
        if (imp.kind === "style") (/^(https?:)?\/\//.test(imp.specifier) ? externalStyles : styleImports).push(imp.specifier);
        if (imp.kind === "script") externalScripts.push({ src: imp.specifier, attrs: imp.decl.attrs });
        if (imp.kind === "font") fonts.push(imp.specifier);
      }
    }
    const file = this.getFile(page.file);
    const imports = (f: SinthFile): ResolvedImport[] => (file.server ? this.resolveImports(f).map(i => (i.json === undefined ? i : { ...i, json: structuredClone(i.json) })) : this.resolveImports(f));
    const host: PrerenderHost = { getFile: f => this.getFile(f), getImports: imports };
    const { accessibility } = this.config;
    if (accessibility && !this.dev) host.isLibrary = f => f.startsWith(LIB_ROOT + path.sep) || /[\\/]node_modules[\\/]/.test(f);
    const instances: PageInstance[] = [];
    const constants: Record<string, unknown>[] = [];
    const server = file.server ? this.serverFile(page.file) : undefined;
    if (server && /(^|\/)404$/.test(page.route)) throw new SinthError("E0715", "The 404 page cannot be rendered for each request", { file: server, line: 1, col: 1 }, "Remove the .server file. Hosts send this page as a plain file");
    if (server) interactive ||= graph.some(f => usesBrowser(this.getFile(f)));
    for (const params of this.expandParams(page, file, host)) {
      const pre = prerenderPage(file, host, params);
      if (!pre.complete && !server) interactive = true;
      const [problem] = pre.accessibility;
      if (problem && accessibility === "error") throw new SinthError(problem.code.replace("W", "E"), problem.message, problem.loc, problem.hint);
      warnings.push(...pre.accessibility);
      const inst: PageInstance = { page: params ? fillRoute(page, params) : page, prerendered: pre.html, meta: pre.meta, params };
      for (const m of inst.meta) {
        if (!m.known && !server) throw new SinthError("E0700", `Metadata '${m.key}' must be computable at build time`, m.loc, "Use literals, imported JSON, constants and route params. Values that need the browser (fetch, localStorage, user input) can't go in the page head");
      }
      instances.push(inst);
      constants.push(pre.constants);
    }
    if (interactive && !server) module = this.withPageData(file, module, instances, constants);
    return {
      page, module, graph, interactive, server, instances, styleImports: unique(styleImports),
      externalStyles: unique(externalStyles), externalScripts, fonts: unique(fonts), warnings,
    };
  }

  /**
   * A constant such as `const post = posts.find((p) => p.slug == slug)` would put every post into the
   * script of the page. Its value is known after prerendering, so the page gets only that value.
   */
  private withPageData(file: SinthFile, module: ModuleOutput, instances: PageInstance[], constants: Record<string, unknown>[]): ModuleOutput {
    const names = dataConstants(file, this.resolveImports(file)).filter(name => constants.every(c => name in c && isPlainData(c[name])));
    if (!names.length || constants.some(c => sharesObjects(names.map(n => c[n])))) return module;
    const shared = !!file.params?.length;
    if (shared) instances.forEach((inst, i) => (inst.data = Object.fromEntries(names.map(n => [n, constants[i][n]]))));
    const out = compileModule(file, this.resolveImports(file), {
      ...this.compileOptions(file), pageData: new Map(names.map(n => [n, shared ? `$$.data(${JSON.stringify(n)})` : JSON.stringify(constants[0][n])])),
    });
    this.compiled.set(path.resolve(file.path), out);
    return out;
  }

  private expandParams(page: PageInfo, file: SinthFile, host: PrerenderHost): (Record<string, string> | undefined)[] {
    const names = file.params;
    const pathsMeta = file.meta.find(m => m.key === "paths");
    if (file.server) {
      if (pathsMeta) throw new SinthError("E0713", "'paths' is not used by a page that is rendered for each request", pathsMeta.loc, "Remove it. Every address that fits the file name reaches 'load', which can answer with a 404");
      return [undefined];
    }
    if (!names?.length) {
      if (pathsMeta) throw new SinthError("E0713", "'paths' is only used by dynamic routes", pathsMeta.loc, "Name the file with a [param] segment, e.g. pages/blog/[slug].sinth");
      return [undefined];
    }
    const where = path.relative(this.root, page.file).replace(/\\/g, "/");
    if (!pathsMeta) {
      throw new SinthError("E0710", `Dynamic route '${where}' needs 'paths'`, { file: page.file, line: 1, col: 1 },
        names.length === 1 ? `List the values to generate, e.g. paths = posts.map((p) => p.${names[0]})` : `List objects with ${names.join(", ")}, e.g. paths = [{ ${names.map(n => n + ": \"...\"").join(", ")} }]`);
    }
    const res = evaluatePaths(file, host, names);
    if (!res.known || !Array.isArray(res.value)) {
      throw new SinthError("E0711", "'paths' must be an array that can be computed at build time", pathsMeta.loc, "Build it from literals, imported JSON or constants");
    }
    const seen = new Set<string>();
    return res.value.map((item, i) => {
      const params: Record<string, string> = {};
      for (const n of names) {
        const raw = typeof item === "object" && item !== null ? (item as Record<string, unknown>)[n] : names.length === 1 ? item : undefined;
        if (typeof raw !== "string" && typeof raw !== "number") {
          throw new SinthError("E0712", `paths[${i}] has no string value for '${n}'`, pathsMeta.loc, names.length === 1 ? "Use strings, or objects with that key" : `Each item needs ${names.join(", ")}`);
        }
        const v = String(raw);
        // eslint-disable-next-line no-control-regex
        if (!v || v === "." || v === ".." || /[\\/?#\u0000-\u001f]/.test(v)) {
          throw new SinthError("E0712", `paths[${i}].${n} is not a valid URL segment: ${JSON.stringify(v)}`, pathsMeta.loc, "Values can't be empty or contain / \\ ? #");
        }
        params[n] = v;
      }
      const key = JSON.stringify(names.map(n => params[n]));
      if (seen.has(key)) throw new SinthError("E0712", `paths contains a duplicate: ${JSON.stringify(params)}`, pathsMeta.loc);
      seen.add(key);
      return params;
    });
  }

  private needsRuntime(pageFile: string): boolean {
    const seen = new Set<string>();
    const visit = (file: string, component?: string): boolean => {
      const key = file + "#" + (component ?? "");
      if (seen.has(key)) return false;
      seen.add(key);
      const out = this.compile(file);
      if (out.base) return true;
      const info = component ? out.components[component] : out.page;
      if (!info) return true;
      if (info.interactive) return true;
      return info.uses.some(ref => {
        const i = ref.lastIndexOf("#");
        return visit(ref.slice(0, i), ref.slice(i + 1));
      });
    };
    return visit(path.resolve(pageFile));
  }

  /**
   * `/components/Card.sinth` in an import means the source folder (the root or app/). Files that
   * only exist in the project root (for example styles next to app/) still resolve.
   */
  private rootPath(source: string): string {
    const inSrc = path.join(this.config.srcDir, source);
    if (this.config.srcDir === path.resolve(this.root)) return inSrc;
    const inRoot = path.join(this.root, source);
    const exists = (p: string): boolean => fs.existsSync(p) || (fs.existsSync(path.dirname(p)) && fs.readdirSync(path.dirname(p)).some(f => f.startsWith(path.basename(p) + ".")));
    return !exists(inSrc) && exists(inRoot) ? inRoot : inSrc;
  }

  resolveAsset(value: string, fromFile: string): string {
    if (/^([a-z]+:|\/\/|#|data:)/i.test(value) || value.startsWith("/")) return value;
    const candidates = [path.resolve(path.dirname(fromFile), value), path.resolve(this.config.srcDir, value), path.resolve(this.root, value)];
    for (const c of candidates) {
      if (!fs.existsSync(c)) continue;
      if (c.startsWith(this.config.publicDir + path.sep)) return this.config.base + path.relative(this.config.publicDir, c).replace(/\\/g, "/");
      for (const d of this.config.staticDirs) {
        const dir = staticDirPath(this.config, d);
        if (c.startsWith(dir + path.sep)) return this.config.base + d + "/" + path.relative(dir, c).replace(/\\/g, "/");
      }
    }
    return this.config.base + value.replace(/^\.\//, "");
  }
}

/**
 * Path of `file` relative to `dir`, or undefined when it is outside. Falls back to real paths,
 * because bundlers resolve symlinks (macOS /var -> /private/var, junctions, linked workspaces).
 */
function relativeInside(dir: string, file: string): string | undefined {
  const check = (d: string, f: string): string | undefined => {
    const rel = path.relative(d, f);
    return rel && !rel.startsWith("..") && !path.isAbsolute(rel) ? rel : undefined;
  };
  const direct = check(dir, file);
  if (direct) return direct;
  try {
    return check(fs.realpathSync.native(dir), fs.realpathSync.native(file));
  } catch {
    return undefined;
  }
}

export function routeParams(rel: string): string[] {
  const names: string[] = [];
  const shown = rel.replace(/\\/g, "/");
  for (const m of rel.replace(/\.sinth$/, "").matchAll(/\[([^\]]*)\]/g)) {
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(m[1])) throw new SinthError("E0714", `Invalid route parameter '[${m[1]}]' in ${shown}`, undefined, "Use a plain name like [slug] or [id]");
    if (names.includes(m[1])) throw new SinthError("E0714", `Route parameter '${m[1]}' is used twice in ${shown}`);
    names.push(m[1]);
  }
  return names;
}

function fillRoute(page: PageInfo, params: Record<string, string>): PageInfo {
  const fill = (s: string, enc: (v: string) => string): string => s.replace(/\[([A-Za-z_][A-Za-z0-9_]*)\]/g, (_, n: string) => enc(params[n]));
  return { file: page.file, route: fill(page.route, encodeURIComponent), outFile: fill(page.outFile, v => v) };
}

function unique<T>(items: T[]): T[] {
  return [...new Set(items)];
}

export function fontHref(spec: string): string {
  const [family, weights] = spec.split(":");
  const fam = family.trim().replace(/\s+/g, "+");
  const w = (weights ?? "400;700").split(/[;,]/).map(s => s.trim()).filter(s => /^\d{3}$/.test(s)).sort();
  return `https://fonts.googleapis.com/css2?family=${encodeURIComponent(fam).replace(/%2B/g, "+")}:wght@${w.join(";")}&display=swap`;
}
