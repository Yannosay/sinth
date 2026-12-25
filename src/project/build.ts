import * as esbuild from "esbuild";
import * as crypto from "crypto";
import * as fs from "fs";
import * as path from "path";
import { Diagnostic, Loc, SinthError } from "../compiler/diagnostics";
import { SinthFile } from "../compiler/ast";
import { compileProgram, ModuleOutput } from "../compiler/codegen";
import { parseProgram, parseSinth } from "../compiler/parser";
import { buildHead, escapeHtml, renderDocument } from "../compiler/html";
import { withMap } from "../compiler/source-map";
import { ERRORS_PATH } from "../server/browser-errors";
import { headersFile, readsHeadersFile, securityHeaders, writePlatformOutput } from "../deploy/platforms";
import { headerRulesFile, isPattern, redirectPage, redirectsFile } from "../deploy/redirects";
import { staticDirPath } from "./config";
import { CompiledPage, fontHref, PageInfo, Project, ERRORS_RUNTIME_PATH, PACKAGE_ROOT, PROGRAM_OPTIONS, ROUTER_PATH, TEST_FILE, RUNTIME_PATH, UI_LIBRARY_PATH } from "./project";
import { checkAddress } from "./remote";
import { BuildReport, enforcePolicy, externalHosts, gzipSize, sha256, shippedPackages } from "./report";
import { PageRouteInput, pageRouteFiles, readPageRoutes, writePageRoutes } from "./page-routes";
import { removeUnusedUiCss } from "./unused-css";
import { workerPlugin, WorkerOutput } from "./workers";

export interface OutputFile {
  path: string;
  contents: Uint8Array;
}

export interface PageOutput {
  page: PageInfo;
  html: string;
  js?: string;
  css?: string;
  interactive: boolean;
  bytes: number;
  /** The page is rendered for each request; `html` is the page without its data. */
  onRequest?: boolean;
}

export interface BuildOutput {
  pages: PageOutput[];
  files: Map<string, OutputFile>;
  /** Text of the server routes for pages that are rendered for each request. */
  pageRoutes: ReadonlyMap<string, string>;
  warnings: Diagnostic[];
  durationMs: number;
  /** Gzipped bytes a visitor downloads to open a page. */
  transferSize(page: PageOutput): { html: number; js: number; css: number };
  /** What the build contains, as evidence for reviews. */
  report(): BuildReport;
}

export interface BuildOptions {
  write: boolean;
  devClient?: string;
}

const ASSET_LOADERS: Record<string, esbuild.Loader> = {
  ".png": "file", ".jpg": "file", ".jpeg": "file", ".gif": "file", ".webp": "file", ".avif": "file", ".svg": "file",
  ".ico": "file", ".woff": "file", ".woff2": "file", ".ttf": "file", ".otf": "file", ".eot": "file", ".mp4": "file",
  ".webm": "file", ".mp3": "file", ".wav": "file", ".txt": "text",
};

/**
 * A short id for a virtual CSS module. esbuild prints module paths in comments in unminified
 * output, so ids never contain absolute paths of the build machine.
 */
function cssModuleId(project: Project, file: string): string {
  const rel = path.relative(project.root, file);
  if (!rel.startsWith("..") && !path.isAbsolute(rel)) return rel.split(path.sep).join("/");
  const parts = file.split(/[\\/]/);
  const nm = parts.lastIndexOf("node_modules");
  return nm !== -1 ? parts.slice(nm).join("/") : "external/" + parts.slice(-2).join("/");
}

/**
 * CSS of .sinth libraries outside the project (sinth:ui, packages). It is left out of every page
 * bundle and written once as a shared stylesheet, so browsers download it once per site.
 */
type LibraryCss = Map<string, string>;

function isLibraryModule(id: string): boolean {
  return id.startsWith("external/") || id.startsWith("node_modules/");
}

/** Writes the shared library stylesheet into `files` and returns its path below the site root. */
function writeLibraryCss(css: LibraryCss, outDir: string, dev: boolean, minify: boolean, files: Map<string, OutputFile>): string | undefined {
  const parts = [...css.entries()].sort(([a], [b]) => a.localeCompare(b)).filter(([, text]) => text.trim());
  if (!parts.length) return undefined;
  let text = parts.map(([id, body]) => (minify ? body : `/* ${id} */\n${body}`)).join("\n");
  if (minify) text = esbuild.transformSync(text, { loader: "css", minify: true, legalComments: "none" }).code;
  const name = dev ? "_sinth/lib.css" : `_sinth/lib-${crypto.createHash("sha256").update(text).digest("hex").slice(0, 8).toUpperCase()}.css`;
  files.set(name, { path: path.join(outDir, name), contents: Buffer.from(text) });
  return name;
}

/** Stops the build when browser code imports the server file of a page, however indirectly. */
function serverFilePlugin(project: Project): esbuild.Plugin {
  return {
    name: "sinth-server-files",
    setup(b) {
      b.onLoad({ filter: /\.server\.(ts|js|mjs)$/ }, a => {
        const reason = project.serverOnly(a.path);
        return reason ? { errors: [{ text: reason, detail: "E0718" }] } : undefined;
      });
    },
  };
}

function moduleSource({ js, map }: ModuleOutput): string {
  return withMap(js, map);
}

export function sinthPlugin(project: Project, entries: Map<string, string>, injectCss = false, libraryCss?: LibraryCss, entryDir = project.root): esbuild.Plugin {
  const cssFiles = new Map<string, string>();
  return {
    name: "sinth",
    setup(b) {
      // url("/img.png") in a style points at public/ and is served as is; data: and remote URLs too.
      b.onResolve({ filter: /^(\/|data:|https?:)/ }, a => (a.kind === "url-token" ? { path: a.path, external: true } : undefined));
      b.onResolve({ filter: /^sinth-(runtime|router|errors)$/ }, a => ({ path: a.path, namespace: "sinth-builtin" }));
      b.onLoad({ filter: /.*/, namespace: "sinth-builtin" }, a => {
        const file = a.path === "sinth-router" ? ROUTER_PATH : a.path === "sinth-errors" ? ERRORS_RUNTIME_PATH : RUNTIME_PATH;
        return { contents: fs.readFileSync(file, "utf-8"), loader: "js", resolveDir: path.dirname(file) };
      });
      b.onResolve({ filter: /^sinth-entry:/ }, a => ({ path: a.path.slice("sinth-entry:".length), namespace: "sinth-entry" }));
      b.onLoad({ filter: /.*/, namespace: "sinth-entry" }, a => ({ contents: entries.get(a.path) ?? "", loader: "js", resolveDir: entryDir }));
      b.onResolve({ filter: /^sinth-css:/ }, a => {
        const file = a.path.slice("sinth-css:".length);
        const id = cssModuleId(project, file);
        cssFiles.set(id, file);
        return { path: id, namespace: "sinth-css" };
      });
      b.onLoad({ filter: /.*/, namespace: "sinth-css" }, a => {
        const file = cssFiles.get(a.path) ?? path.resolve(project.root, a.path);
        if (!injectCss && libraryCss && isLibraryModule(a.path)) {
          libraryCss.set(a.path, project.css(file));
          return { contents: `/* ${a.path} */`, loader: "css", resolveDir: path.dirname(file) };
        }
        return injectCss
          ? { contents: `import { injectCss } from "sinth-runtime";\ninjectCss(${JSON.stringify("sinth-css-" + a.path.replace(/[^\w-]+/g, "-"))}, ${JSON.stringify(project.css(file))});`, loader: "js", resolveDir: path.dirname(file) }
          : { contents: project.css(file), loader: "css", resolveDir: path.dirname(file) };
      });
      if (injectCss) {
        b.onLoad({ filter: /\.css$/ }, a => ({
          contents: `import { injectCss } from "sinth-runtime";\ninjectCss(${JSON.stringify("sinth-css-" + path.basename(a.path))}, ${JSON.stringify(fs.readFileSync(a.path, "utf-8"))});`,
          loader: "js",
        }));
      }
      b.onLoad({ filter: /\.sinth$/, namespace: "file" }, a => ({ contents: moduleSource(project.compile(a.path)), loader: "js", resolveDir: path.dirname(a.path) }));
      // .sinth files outside the project (built-in libraries, linked packages) get a short id too.
      b.onResolve({ filter: /\.sinth$/ }, a => {
        if (a.namespace !== "file" && a.namespace !== "sinth-entry" && a.namespace !== "sinth-module") return undefined;
        const file = path.isAbsolute(a.path) ? a.path : path.resolve(a.resolveDir, a.path);
        const id = cssModuleId(project, file);
        if (!id.startsWith("node_modules/") && !id.startsWith("external/")) return undefined;
        cssFiles.set(id, file);
        return { path: id, namespace: "sinth-module" };
      });
      b.onLoad({ filter: /.*/, namespace: "sinth-module" }, a => {
        const file = cssFiles.get(a.path) as string;
        return { contents: moduleSource(project.compile(file)), loader: "js", resolveDir: path.dirname(file) };
      });
      b.onLoad({ filter: /\.s[ac]ss$/ }, a => {
        const scss = project.scss();
        if (!scss) return { errors: [{ text: `Cannot compile ${path.basename(a.path)}: install 'sass' (npm install -D sass)` }] };
        try {
          return { contents: scss(fs.readFileSync(a.path, "utf-8"), a.path), loader: "css", resolveDir: path.dirname(a.path) };
        } catch (err) {
          return { errors: [{ text: (err as Error).message }] };
        }
      });
    },
  };
}

function findCustomElementFiles(project: Project): string[] {
  const out: string[] = [];
  const skip = new Set(["node_modules", ".git", ".sinth", ".wrangler"]);
  const walk = (dir: string): void => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, e.name);
      if (e.isDirectory()) {
        if (!skip.has(e.name) && full !== project.config.outDir) walk(full);
      } else if (e.name.endsWith(".sinth") && !TEST_FILE.test(e.name)) {
        const src = fs.readFileSync(full, "utf-8");
        if (/\bcustom(-element)?\s+[A-Za-z]/.test(src) || /\bcomponent\s+[A-Z]\w*\s*(\([^)]*\))?\s*as\s*</.test(src)) out.push(full);
      }
    }
  };
  walk(project.root);
  return out;
}

/**
 * Bundles every component declared `as <tag-name>` into a standalone script per tag, plus
 * `elements/index.js` that registers all of them, for use in any HTML page.
 */
export async function buildCustomElements(project: Project): Promise<esbuild.OutputFile[]> {
  const entries = new Map<string, string>();
  const entryPoints: Record<string, string> = {};
  const all = new Set<string>();
  for (const file of findCustomElementFiles(project)) {
    const parsed = project.getFile(file);
    if (parsed.isPage) continue;
    project.compile(file);
    for (const c of parsed.components) {
      if (!c.customTag) continue;
      const key = "elements/" + c.customTag;
      entries.set(key, `import ${JSON.stringify(file)};`);
      entryPoints[key] = "sinth-entry:" + key;
      all.add(file);
    }
  }
  if (!entries.size) return [];
  if (!entries.has("elements/index")) {
    entries.set("elements/index", [...all].map(f => `import ${JSON.stringify(f)};`).join("\n"));
    entryPoints["elements/index"] = "sinth-entry:elements/index";
  }
  try {
    const result = await esbuild.build({
      entryPoints, bundle: true, format: "esm", platform: "browser", target: project.config.target,
      outdir: project.config.outDir, entryNames: "[dir]/[name]", minify: project.config.minify, write: false,
      logLevel: "silent", charset: "utf8", legalComments: "none", loader: { ...ASSET_LOADERS, ".svg": "dataurl", ".png": "dataurl" },
      plugins: [serverFilePlugin(project), sinthPlugin(project, entries, true)], absWorkingDir: project.root,
    });
    return result.outputFiles;
  } catch (err) {
    throw esbuildErrorToSinth(err, project);
  }
}

function entryKey(page: PageInfo): string {
  const key = page.outFile.replace(/\.html$/, "").replace(/[^A-Za-z0-9/_-]/g, "_");
  return key === "index" ? "index" : key.replace(/\/index$/, "/index");
}

export function esbuildErrorToSinth(err: unknown, project: Project): SinthError {
  const failure = err as { errors?: esbuild.Message[] };
  const first = failure.errors?.[0];
  if (!first) return new SinthError("E0800", (err as Error).message ?? String(err));
  const loc = first.location;
  const missing = first.text.match(/Could not resolve "([^"]+)"/);
  let hint: string | undefined;
  if (missing && /\.(css|s[ac]ss)$|\.sinth$/.test(loc?.file ?? "") && /\.(png|jpe?g|gif|webp|avif|svg|ico|woff2?|ttf|otf|mp4|webm)$/i.test(missing[1])) {
    hint = `Put '${missing[1].replace(/^\.?\//, "")}' in public/ and reference it from the site root, like url("/${missing[1].replace(/^\.?\//, "")}")`;
  } else if (missing && !missing[1].startsWith(".") && !missing[1].startsWith("/")) {
    const name = missing[1].startsWith("@") ? missing[1].split("/").slice(0, 2).join("/") : missing[1].split("/")[0];
    if (/^(@[a-z0-9][\w.-]*\/)?[a-z0-9][\w.-]*$/.test(name)) hint = `Install it with: npm install ${name}`;
  }
  const file = loc?.file ? path.resolve(project.root, loc.file.replace(/^[a-z-]+:/, "")) : undefined;
  const isGenerated = !!file && file.endsWith(".sinth");
  if (isGenerated && !missing) {
    return new SinthError("E0899", `Internal compiler error: generated invalid JavaScript (${first.text})`, file ? { file, line: 1, col: 1 } : undefined,
      `Generated line ${loc?.line}: ${loc?.lineText?.trim().slice(0, 200)}. Please report this at https://github.com/Yannosay/sinth/issues`);
  }
  return new SinthError(
    first.detail === "E0718" ? first.detail : "E0800",
    first.text,
    file && !isGenerated ? { file, line: loc?.line ?? 1, col: (loc?.column ?? 0) + 1 } : undefined,
    hint,
  );
}

function prepareOutDir(dir: string): void {
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
    return;
  }
  const entries = fs.readdirSync(dir);
  if (entries.length && !entries.includes("_sinth") && !builtBySinth(dir, entries)) {
    throw new SinthError("E0801", `Refusing to clear '${dir}': it is not empty and was not created by Sinth`, undefined, "Delete it yourself or set a different \"outDir\" in sinth.config.json");
  }
  for (const e of entries) fs.rmSync(path.join(dir, e), { recursive: true, force: true });
}

const JUNK_FILES = new Set([".ds_store", "thumbs.db", "desktop.ini", ".git", ".gitkeep", ".svn"]);

/** Pages carry `<meta name="generator" content="Sinth">`, so a fully static build is still recognized. */
function builtBySinth(dir: string, entries: string[]): boolean {
  return entries.filter(e => e.endsWith(".html")).slice(0, 5).some(e => {
    try {
      return /<meta name="generator" content="Sinth/.test(fs.readFileSync(path.join(dir, e), "utf-8").slice(0, 4096));
    } catch {
      return false;
    }
  });
}

function copyDir(src: string, dest: string, files: Map<string, OutputFile>, outDir: string): void {
  if (!fs.existsSync(src)) return;
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    if (JUNK_FILES.has(entry.name.toLowerCase())) continue;
    const from = path.join(src, entry.name);
    const to = path.join(dest, entry.name);
    if (entry.isDirectory()) copyDir(from, to, files, outDir);
    else if (entry.isFile() && !entry.name.endsWith(".sinth")) {
      files.set(path.relative(outDir, to).replace(/\\/g, "/"), { path: to, contents: fs.readFileSync(from) });
    }
  }
}

export function contentSecurityPolicy(pages: CompiledPage[], custom: boolean | string, allowedHosts?: string[]): string | undefined {
  if (custom === false) return undefined;
  if (typeof custom === "string") return custom;
  const scriptOrigins = new Set<string>();
  const styleOrigins = new Set<string>();
  let fonts = false;
  for (const p of pages) {
    for (const s of p.externalScripts) scriptOrigins.add(originOf(s.src));
    for (const s of p.externalStyles) styleOrigins.add(originOf(s));
    if (p.fonts.length) fonts = true;
  }
  if (fonts) styleOrigins.add("https://fonts.googleapis.com");
  const https = allowedHosts ? allowedHosts.map(h => ` https://${h}`).join("") : " https:";
  const sockets = allowedHosts ? allowedHosts.map(h => ` wss://${h}`).join("") : " wss:";
  return [
    "default-src 'self'",
    `script-src 'self'${[...scriptOrigins].map(o => " " + o).join("")}`,
    `style-src 'self' 'unsafe-inline'${[...styleOrigins].map(o => " " + o).join("")}`,
    `font-src 'self' data:${fonts ? " https://fonts.gstatic.com" : ""}`,
    `img-src 'self' data: blob:${https}`,
    `media-src 'self' data: blob:${https}`,
    `connect-src 'self'${https}${sockets}`,
    `frame-src 'self'${https}`,
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'self'",
  ].join("; ");
}

function originOf(url: string): string {
  try {
    return new URL(url.startsWith("//") ? "https:" + url : url).origin;
  } catch {
    return url;
  }
}

const EDITABLE = /<(?:input|textarea|select|details)\b/i;

function leadsToPages(compiled: CompiledPage[]): boolean {
  const pages = compiled.filter(c => c.page.route !== "/404");
  return pages.length > 1 || pages.some(c => c.instances.length > 1 || !!c.server);
}

function compilePages(project: Project): CompiledPage[] {
  const cfg = project.config;
  const pages = project.findPages();
  if (!pages.length && !findCustomElementFiles(project).length) {
    const rel = (p: string): string => path.relative(project.root, p).split(path.sep).join("/");
    const pagesRel = rel(cfg.pagesDir) || "pages";
    const where = rel(cfg.srcDir) ? rel(cfg.srcDir) + "/" : "the project root";
    throw new SinthError("E0802", fs.existsSync(cfg.pagesDir) ? `No pages found in ${pagesRel}` : `No pages found (no ${pagesRel}/ folder, and no .sinth file with markup in ${where})`, undefined, fs.existsSync(cfg.pagesDir)
      ? `Every .sinth file in this folder is a page (files starting with '_' are skipped). Add markup to ${pagesRel}/index.sinth, for example: Main { Heading { "Hello" } }`
      : `Create ${pagesRel}/index.sinth with some markup, for example: Main { Heading { "Hello" } }`);
  }
  return pages.map(p => project.compilePage(p));
}

export async function buildProject(project: Project, options: BuildOptions): Promise<BuildOutput> {
  const started = Date.now();
  const cfg = project.config;
  project.invalidate();
  const compiled = project.steady(() => compilePages(project));
  const router = cfg.router && leadsToPages(compiled);
  const entries = new Map<string, string>();
  const entryPoints: Record<string, string> = {};
  for (const c of compiled) {
    const key = entryKey(c.page);
    const lines: string[] = [];
    for (const s of c.styleImports) lines.push(`import ${JSON.stringify(s)};`);
    if (cfg.errorReporting && !project.dev) {
      const target = cfg.base + (cfg.errorReporting === true ? ERRORS_PATH : cfg.errorReporting).slice(1);
      lines.push(`import { reportErrors } from "sinth-errors";`, `reportErrors(${JSON.stringify(target)});`);
    }
    if (router && cfg.pageTransition !== "none") lines.push(`import { animatePages } from "sinth-router";`, `animatePages(${JSON.stringify(cfg.pageTransition)});`);
    else if (router) lines.push(`import "sinth-router";`);
    if (c.interactive) {
      for (const f of project.lazyFiles(c.graph)) if (project.compile(f).css) lines.push(`import ${JSON.stringify("sinth-css:" + f)};`);
      lines.push(`import * as page from ${JSON.stringify(c.page.file)};`);
      const editable = !!c.server || c.instances.some(i => EDITABLE.test(i.prerendered));
      lines.push(`import { boot${editable ? ", keepEdits" : ""} } from "sinth-runtime";`);
      lines.push(`boot({ render: page.render, state: page.state, restore: page.restore, dev: ${project.dev}${editable ? ", keep: keepEdits" : ""} });`);
    } else {
      for (const f of c.graph) if (project.compile(f).css) lines.push(`import ${JSON.stringify("sinth-css:" + f)};`);
    }
    entries.set(key, lines.join("\n"));
    entryPoints[key] = "sinth-entry:" + key;
  }

  const libraryCss: LibraryCss = new Map();
  const workers: WorkerOutput = { files: new Map(), outputs: {} };
  const nodeEnv = { "process.env.NODE_ENV": JSON.stringify(project.dev ? "development" : "production") };
  let result: Pick<esbuild.BuildResult<{ metafile: true; write: false }>, "outputFiles" | "metafile" | "warnings"> = { outputFiles: [], metafile: { inputs: {}, outputs: {} }, warnings: [] };
  if (compiled.length) try {
    result = await esbuild.build({
      entryPoints,
      bundle: true,
      format: "esm",
      splitting: true,
      platform: "browser",
      target: cfg.target,
      outdir: path.join(cfg.outDir, "_sinth"),
      entryNames: project.dev ? "[dir]/[name]" : "[dir]/[name]-[hash]",
      chunkNames: "chunks/[name]-[hash]",
      assetNames: "assets/[name]-[hash]",
      publicPath: cfg.base + "_sinth",
      minify: cfg.minify,
      sourcemap: cfg.sourcemap ? (project.dev ? "inline" : "linked") : false,
      metafile: true,
      write: false,
      logLevel: "silent",
      charset: "utf8",
      legalComments: cfg.minify ? "none" : "eof",
      loader: ASSET_LOADERS,
      define: nodeEnv,
      plugins: [serverFilePlugin(project), sinthPlugin(project, entries, false, libraryCss), workerPlugin({ plugins: [serverFilePlugin(project)], target: cfg.target, minify: cfg.minify, loader: ASSET_LOADERS, define: nodeEnv, absWorkingDir: project.root }, cfg.base, project.dev, workers)],
      absWorkingDir: project.root,
    });
  } catch (err) {
    throw esbuildErrorToSinth(err, project);
  }
  Object.assign(result.metafile.outputs, workers.outputs);

  const files = new Map<string, OutputFile>();
  for (const [name, contents] of workers.files) files.set(name, { path: path.join(cfg.outDir, name), contents });
  for (const { name, file } of project.findGeneratedFiles()) {
    const made = project.buildModule(file);
    const contents = made.kind === "text" ? Buffer.from(made.value) : made.kind === "bytes" ? Buffer.from(made.value, "base64") : Buffer.from(JSON.stringify(made.kind === "json" ? made.value : null, null, 2) + "\n");
    files.set(name, { path: path.join(cfg.outDir, name), contents });
  }
  const pageCss = new Set(Object.values(result.metafile.outputs).flatMap(o => (o.entryPoint?.startsWith("sinth-entry:") && o.cssBundle ? [path.resolve(project.root, o.cssBundle)] : [])));
  for (const f of result.outputFiles) {
    if (f.path.endsWith(".css") && !pageCss.has(path.resolve(f.path))) continue;
    files.set(path.relative(cfg.outDir, f.path).replace(/\\/g, "/"), { path: f.path, contents: f.contents });
  }
  const uiCss = libraryCss.get(cssModuleId(project, UI_LIBRARY_PATH));
  if (uiCss && !project.dev) {
    const scripts = [...files.entries()].filter(([name]) => name.endsWith(".js")).map(([, f]) => Buffer.from(f.contents).toString("utf-8"));
    const markup = compiled.flatMap(c => (c.server ? c.graph.map(f => project.compile(f).js) : c.instances.map(i => i.prerendered)));
    libraryCss.set(cssModuleId(project, UI_LIBRARY_PATH), removeUnusedUiCss(uiCss, [...scripts, ...markup]));
  }
  const sharedCss = writeLibraryCss(libraryCss, cfg.outDir, project.dev, cfg.minify, files);

  const csp = contentSecurityPolicy(compiled, cfg.security.csp, cfg.policy.hosts);
  const pageOutputs: PageOutput[] = [];
  const onRequest: PageRouteInput[] = [];
  const summaries: { route: string; title?: string; description?: string }[] = [];
  const toUrl = (abs: string): string => cfg.base + path.relative(cfg.outDir, path.resolve(project.root, abs)).replace(/\\/g, "/");
  for (const c of compiled) {
    const key = entryKey(c.page);
    let jsOut: string | undefined;
    let cssOut: string | undefined;
    const preloads: string[] = [];
    for (const [out, meta] of Object.entries(result.metafile.outputs)) {
      if (meta.entryPoint !== "sinth-entry:" + key) continue;
      jsOut = out;
      cssOut = meta.cssBundle;
      for (const imp of meta.imports) if (imp.kind === "import-statement" && !imp.external) preloads.push(toUrl(imp.path));
    }
    const styles: string[] = [];
    const inlineHead: string[] = [];
    if (c.fonts.length) {
      inlineHead.push('<link rel="preconnect" href="https://fonts.googleapis.com">', '<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>');
      for (const f of c.fonts) styles.push(fontHref(f));
    }
    styles.push(...c.externalStyles);
    const cssMeta = cssOut ? result.metafile.outputs[cssOut] : undefined;
    if (sharedCss && cssMeta && Object.keys(cssMeta.inputs).some(i => isLibraryModule(i.replace(/^sinth-css:/, "")))) styles.push(cfg.base + sharedCss);
    if (cssOut) {
      const rel = path.relative(cfg.outDir, path.resolve(project.root, cssOut)).replace(/\\/g, "/");
      const own = files.get(rel);
      // A page whose only styles come from libraries has nothing left in its own bundle.
      if (own && !Buffer.from(own.contents).toString("utf-8").replace(/\/\*[\s\S]*?\*\//g, "").trim()) files.delete(rel);
      else styles.push(toUrl(cssOut));
    }
    const scripts = c.externalScripts.map(s => ({ src: s.src, module: false, attrs: s.attrs }));
    const shipsJs = !!jsOut && (c.interactive || router);
    if (shipsJs && jsOut) scripts.push({ src: toUrl(jsOut), module: true, attrs: { "data-sinth-entry": true } });
    if (options.devClient) inlineHead.push(`<script type="module" src="${options.devClient}"></script>`);
    if (!shipsJs && jsOut) files.delete(path.relative(cfg.outDir, path.resolve(project.root, jsOut)).replace(/\\/g, "/"));
    const assets = { styles, scripts, preloads: shipsJs ? preloads : [], inlineHead };
    if (c.server) onRequest.push({ compiled: c, assets });
    for (const inst of c.instances) {
      const head = buildHead(c.server ? inst.meta.filter(m => m.known) : inst.meta, v => project.resolveAsset(v, c.page.file));
      if (!c.server) summaries.push({ route: inst.page.route, title: head.title, description: head.metaNames.find(([k]) => k === "description")?.[1] });
      const pageHead = inst.params && c.interactive
        ? [...inlineHead, '<script type="application/json" id="sinth-params">' + JSON.stringify(inst.data ? { ...inst.params, "": inst.data } : inst.params).replace(/</g, "\\u003c") + "</script>"]
        : inlineHead;
      const html = renderDocument(head, inst.prerendered, { ...assets, inlineHead: pageHead });
      if (!c.server) files.set(inst.page.outFile, { path: path.join(cfg.outDir, inst.page.outFile), contents: Buffer.from(html) });
      pageOutputs.push({
        page: inst.page, html, interactive: c.interactive, bytes: Buffer.byteLength(html),
        js: shipsJs && jsOut ? toUrl(jsOut) : undefined, css: cssOut ? toUrl(cssOut) : undefined, ...(c.server ? { onRequest: true } : {}),
      });
    }
  }

  for (const f of await buildCustomElements(project)) {
    files.set(path.relative(cfg.outDir, f.path).replace(/\\/g, "/"), { path: f.path, contents: f.contents });
  }
  if (!project.dev) {
    copyDir(cfg.publicDir, cfg.outDir, files, cfg.outDir);
    for (const d of cfg.staticDirs) copyDir(staticDirPath(cfg, d), path.join(cfg.outDir, d), files, cfg.outDir);
    if (readsHeadersFile(cfg.platform)) {
      // Sinth's rules come first; a _headers file from public/ is appended so both apply.
      const defaults = cfg.security.headers ? securityHeaders(csp, cfg.security.hsts) : {};
      const own = (cfg.security.headers ? headersFile(defaults, cfg.base) + "\n" : "") + headerRulesFile(cfg.headers, cfg.base, Object.keys(defaults), cfg.platform.startsWith("cloudflare"));
      const user = files.get("_headers");
      if (own.trim()) files.set("_headers", { path: path.join(cfg.outDir, "_headers"), contents: Buffer.from(own + (user ? "\n" + Buffer.from(user.contents).toString("utf-8") : "")) });
    }
    if (cfg.redirects.length) {
      if (cfg.platform === "github-pages") {
        for (const r of cfg.redirects) {
          if (isPattern(r.from)) continue;
          const rel = r.from.replace(/^\/+|\/+$/g, "");
          const target = r.to.startsWith("/") && !r.to.startsWith("//") ? cfg.base + r.to.slice(1) : r.to;
          const out = (rel ? rel + "/" : "") + "index.html";
          if (!files.has(out)) files.set(out, { path: path.join(cfg.outDir, out), contents: Buffer.from(redirectPage(target)) });
        }
      } else if (cfg.platform !== "vercel") {
        const user = files.get("_redirects");
        files.set("_redirects", { path: path.join(cfg.outDir, "_redirects"), contents: Buffer.from(redirectsFile(cfg.redirects, cfg.base) + (user ? Buffer.from(user.contents).toString("utf-8") : "")) });
      }
    }
    // GitHub Pages runs Jekyll by default, which drops folders starting with "_" such as _sinth/.
    if (cfg.platform === "github-pages" && !files.has(".nojekyll")) files.set(".nojekyll", { path: path.join(cfg.outDir, ".nojekyll"), contents: Buffer.alloc(0) });
    if (cfg.site) {
      const site = cfg.site.replace(/\/$/, "");
      const urls = pageOutputs.filter(p => !p.onRequest && !/(^|\/)404$/.test(p.page.route)).map(p => `  <url><loc>${escapeHtml(site + p.page.route)}</loc></url>`);
      files.set("sitemap.xml", { path: path.join(cfg.outDir, "sitemap.xml"), contents: Buffer.from(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join("\n")}\n</urlset>\n`) });
      if (!files.has("llms.txt")) files.set("llms.txt", { path: path.join(cfg.outDir, "llms.txt"), contents: Buffer.from(llmsTxt(site, summaries)) });
      if (!files.has("robots.txt")) files.set("robots.txt", { path: path.join(cfg.outDir, "robots.txt"), contents: Buffer.from(`User-agent: *\nAllow: /\n\nSitemap: ${site}/sitemap.xml\n`) });
    }
  }

  if (!project.dev) checkBudgets(pageOutputs, files, project);
  const packages = project.dev ? [] : shippedPackages(project.root, result.metafile);
  const hosts = project.dev ? [] : externalHosts(pageOutputs.map(p => ({ route: p.page.route, html: p.html })), cfg.site);
  if (!project.dev) enforcePolicy(cfg.policy, packages, hosts);
  const defaultHeaders = cfg.security.headers ? securityHeaders(csp, cfg.security.hsts) : {};
  const pageRoutes = await pageRouteFiles(project, onRequest, project.dev ? {} : defaultHeaders, pageOutputs.filter(p => !p.onRequest).map(p => decodeURI(p.page.route)));
  if (options.write || project.dev) writePageRoutes(project, pageRoutes);
  if (options.write) {
    prepareOutDir(cfg.outDir);
    for (const f of files.values()) {
      fs.mkdirSync(path.dirname(f.path), { recursive: true });
      fs.writeFileSync(f.path, f.contents);
    }
  }
  const platformWarnings = project.dev ? [] : await writePlatformOutput(project, files, defaultHeaders, options.write, readPageRoutes(project.root, project.dev, pageRoutes.routes));

  const bundlerWarnings: Diagnostic[] = result.warnings.map(w => ({
    severity: "warning",
    code: "W0800",
    message: w.text,
    loc: w.location?.file && !w.location.file.endsWith(".sinth") ? { file: path.resolve(project.root, w.location.file.replace(/^[a-z-]+:/, "")), line: w.location.line, col: w.location.column + 1 } : undefined,
  }));
  const warnings = dedupeWarnings([...compiled.flatMap(c => c.warnings), ...bundlerWarnings, ...platformWarnings]);
  if (cfg.errorReporting === true && !project.dev && cfg.platform !== "node") {
    warnings.push({ severity: "warning", code: "W0812", message: '"errorReporting": true needs the Sinth server ("platform": "node" or sinth serve)', hint: 'On other hosts, set the path of your own route, like "/api/errors"' });
  }
  const compressed = new Map<string, number>();
  const compressedSize = (name: string): number => {
    const known = compressed.get(name);
    if (known !== undefined) return known;
    const contents = files.get(name)?.contents;
    const size = contents ? gzipSize(contents) : 0;
    compressed.set(name, size);
    return size;
  };
  const transferSize = (page: PageOutput): { html: number; js: number; css: number } => {
    const total = (kind: "js" | "css"): number => loadedFiles(page, kind, cfg.base).reduce((sum, name) => sum + compressedSize(name), 0);
    return { html: gzipSize(Buffer.from(page.html)), js: total("js"), css: total("css") };
  };
  const report = (): BuildReport => {
    const counts: Record<string, number> = {};
    for (const w of warnings) counts[w.code] = (counts[w.code] ?? 0) + 1;
    return {
      sinth: sinthVersion(),
      pages: pageOutputs.map(p => ({ route: p.page.route, file: p.page.outFile, interactive: p.interactive, ...(p.onRequest ? { onRequest: true } : {}), ...transferSize(p) })),
      packages, externalHosts: hosts, contentSecurityPolicy: (cfg.security.headers && csp) || null,
      warnings: Object.fromEntries(Object.entries(counts).sort(([a], [b]) => a.localeCompare(b))),
      files: [...files.entries()].map(([name, f]) => ({ path: name, bytes: f.contents.byteLength, sha256: sha256(f.contents) })).sort((a, b) => (a.path < b.path ? -1 : 1)),
    };
  };
  return { pages: pageOutputs, files, pageRoutes: pageRoutes.files, warnings, durationMs: Date.now() - started, transferSize, report };
}

const sinthVersion = (): string => (JSON.parse(fs.readFileSync(path.join(PACKAGE_ROOT, "package.json"), "utf-8")) as { version: string }).version;

const LOADED = { js: /<(?:script|link)\b[^>]*?\b(?:src|href)="([^"]+\.js)"/g, css: /<link\b[^>]*?\bhref="([^"]+\.css)"/g };

/** Names of the output files a page loads up front. */
function loadedFiles(page: PageOutput, kind: "js" | "css", base: string): string[] {
  return [...new Set([...page.html.matchAll(LOADED[kind])].map(m => m[1]))].map(url => (url.startsWith(base) ? url.slice(base.length) : url));
}

/** Fails the build when a page is larger than "budgets" allows. Script and style sizes include every shared chunk the page loads up front. */
function checkBudgets(pages: PageOutput[], files: Map<string, OutputFile>, project: Project): void {
  const { budgets, base } = project.config;
  const kinds = (["html", "js", "css"] as const).filter(k => budgets[k] !== undefined);
  if (!kinds.length) return;
  const over: string[] = [];
  for (const page of pages) {
    for (const kind of kinds) {
      const bytes = kind === "html" ? page.bytes : loadedFiles(page, kind, base).reduce((sum, name) => sum + (files.get(name)?.contents.byteLength ?? 0), 0);
      const limit = budgets[kind] as number;
      if (bytes > limit * 1000) over.push(`${page.page.route}: ${kind} ${(bytes / 1000).toFixed(1)} kB, budget ${limit} kB`);
    }
  }
  if (over.length) {
    throw new SinthError("E0806", `${over.length === 1 ? "A page exceeds" : `${over.length} pages or files exceed`} the size budget: ${over.slice(0, 5).join("; ")}${over.length > 5 ? "; ..." : ""}`, undefined,
      'Remove or lazy-load what the page does not need, or raise "budgets" in sinth.config.json');
  }
}

/**
 * An llms.txt (https://llmstxt.org) index of the site for AI assistants and answer engines: the home
 * page's title and description, then one line per page.
 */
function llmsTxt(site: string, pages: { route: string; title?: string; description?: string }[]): string {
  const visible = pages.filter(p => !/(^|\/)404$/.test(p.route)).sort((a, b) => a.route.localeCompare(b.route));
  const home = visible.find(p => p.route === "/");
  const oneLine = (s: string): string => s.replace(/\s+/g, " ").trim();
  const lines = [`# ${oneLine(home?.title ?? new URL(site).hostname)}`, ""];
  if (home?.description) lines.push(`> ${oneLine(home.description)}`, "");
  lines.push("## Pages", "");
  for (const p of visible) lines.push(`- [${oneLine(p.title ?? p.route)}](${site}${p.route})${p.description ? ": " + oneLine(p.description) : ""}`);
  return lines.join("\n") + "\n";
}

const ACCEPTED = /(?:\/\/|--)\s*sinth-ignore\s+(W\d{4}(?:\s*,\s*W\d{4})*)\s*:\s*\S/;

/** Each warning once, without those accepted in the source: `-- sinth-ignore W0301: reason` on the line or the line above. */
function dedupeWarnings(list: Diagnostic[]): Diagnostic[] {
  const seen = new Set<string>();
  const sources = new Map<string, string[]>();
  const accepted = ({ code, loc }: Diagnostic): boolean => {
    if (!loc?.file || !loc.line) return false;
    let lines = sources.get(loc.file);
    if (!lines) sources.set(loc.file, (lines = fs.existsSync(loc.file) ? fs.readFileSync(loc.file, "utf-8").split(/\r?\n/) : []));
    const above = lines[loc.line - 2] ?? "";
    return [lines[loc.line - 1] ?? "", /^\s*(?:\/\/|--)/.test(above) ? above : ""].some(line => ACCEPTED.exec(line)?.[1].split(/\s*,\s*/).includes(code));
  };
  return list.filter(d => {
    if (accepted(d)) return false;
    const key = `${d.code}${d.message}${d.loc?.file}${d.loc?.line}${d.loc?.col}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function isProgram(project: Project, file: string, problem?: SinthError): boolean {
  if (problem && (problem.loc?.file !== file || !/^E01|^E0302/.test(problem.code))) return false;
  if (problem?.code === "E0302" && !project.getFile(file).body.length) return false;
  try {
    return !!parseProgram(project.sourceOf(file), file).program?.length;
  } catch {
    return false;
  }
}

function checkProgram(project: Project, file: string): Diagnostic[] {
  const parsed = parseProgram(project.sourceOf(file), file);
  const imports = project.resolveImports(parsed);
  for (const i of imports) if (i.kind === "sinth") project.compile(i.specifier);
  return compileProgram(parsed, imports, PROGRAM_OPTIONS).diagnostics.warnings;
}

export function findFetches(project: Project): Map<string, Loc> {
  const found = new Map<string, Loc>();
  const walk = (dir: string): void => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, e.name);
      if (e.isDirectory()) {
        if (e.name !== "node_modules" && !e.name.startsWith(".") && full !== project.config.outDir) walk(full);
        continue;
      }
      if (!e.name.endsWith(".sinth")) continue;
      const source = fs.readFileSync(full, "utf-8");
      if (!/\bimport\s+fetch\b/.test(source)) continue;
      let file: SinthFile;
      try {
        file = parseSinth(source, full);
      } catch {
        file = parseProgram(source, full);
      }
      for (const d of file.imports) {
        if (!d.fetched) continue;
        checkAddress(d.source, d.loc);
        if (!found.has(d.source)) found.set(d.source, d.loc);
      }
    }
  };
  walk(project.root);
  return found;
}

function checkModule(project: Project, file: string): { warnings: Diagnostic[]; error?: SinthError } {
  try {
    if (TEST_FILE.test(file) || (project.getFile(file).body.length && isProgram(project, file))) return { warnings: checkProgram(project, file) };
    return { warnings: project.getFile(file).isPage ? [] : project.compile(file).diagnostics.warnings };
  } catch (err) {
    if (!(err instanceof SinthError)) throw err;
    if (!isProgram(project, file, err)) return { warnings: [], error: err };
  }
  try {
    return { warnings: checkProgram(project, file) };
  } catch (err) {
    if (!(err instanceof SinthError)) throw err;
    return { warnings: [], error: err };
  }
}

export function checkFile(project: Project, file: string): Diagnostic[] {
  const base = path.relative(project.config.pagesDir, file);
  const inPages = !base.startsWith("..") && !path.isAbsolute(base);
  try {
    if (!TEST_FILE.test(file) && (inPages || project.getFile(file).isPage) && project.getFile(file).isPage) return dedupeWarnings(project.compilePage(project.pageInfo(file)).warnings);
  } catch (err) {
    if (!(err instanceof SinthError)) throw err;
    return [err.diagnostic];
  }
  const { warnings, error } = checkModule(project, file);
  return error ? [error.diagnostic, ...warnings] : dedupeWarnings(warnings);
}

export function checkProject(project: Project): { pages: PageInfo[]; warnings: Diagnostic[]; errors: SinthError[] } {
  project.invalidate();
  return project.steady(() => checkEverything(project));
}

function checkEverything(project: Project): { pages: PageInfo[]; warnings: Diagnostic[]; errors: SinthError[] } {
  const pages = project.findPages(true);
  const errors: SinthError[] = [];
  const warnings: Diagnostic[] = [];
  const pageFiles = new Set(pages.map(p => p.file));
  for (const p of pages) {
    try {
      warnings.push(...project.compilePage(p).warnings);
    } catch (err) {
      if (err instanceof SinthError) errors.push(err);
      else throw err;
    }
  }
  const skip = new Set(["node_modules", ".git", ".sinth", ".wrangler"]);
  const walk = (dir: string): void => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, e.name);
      if (e.isDirectory()) {
        if (!skip.has(e.name) && full !== project.config.outDir) walk(full);
      } else if (e.name.endsWith(".sinth") && !pageFiles.has(full)) {
        const result = checkModule(project, full);
        warnings.push(...result.warnings);
        if (result.error && !errors.some(x => x.message === result.error?.message && x.loc?.file === result.error.loc?.file)) errors.push(result.error);
      }
    }
  };
  walk(project.root);
  return { pages, warnings: dedupeWarnings(warnings), errors };
}
