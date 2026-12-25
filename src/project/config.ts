import { UI_LOOKS, UiLook } from "../compiler/looks";
import { themeProblem, UiTheme } from "../compiler/theme";
import * as fs from "fs";
import * as path from "path";
import { registerSource, SinthError, Span, suggest } from "../compiler/diagnostics";
import { HeaderRules, Redirect, REDIRECT_STATUSES } from "../deploy/redirects";

export interface CloudflareConfig {
  projectName?: string;
  accountId?: string;
  productionBranch?: string;
  /** Custom domains `sinth deploy` attaches to the project, like ["app.example.com"]. */
  domains?: string[];
}

/** A host name such as app.example.com (no scheme, port or path). */
export const DOMAIN = /^(?=.{4,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;

export interface SecurityConfig {
  headers: boolean;
  /** Send Strict-Transport-Security, so browsers only use HTTPS for the site from then on. */
  hsts: boolean;
  csp: boolean | string;
}

/** The production server: `sinth serve` and the output of `platform: "node"`. */
export interface ServerConfig {
  port: number;
  host: string;
  /** Read the client address, scheme and host from X-Forwarded-* headers set by a reverse proxy. */
  trustProxy: boolean;
  /** Largest accepted request body in megabytes. */
  maxBodyMb: number;
  /** Seconds the server keeps answering after SIGTERM while its health check already reports 503. */
  drainSeconds: number;
  /** npm packages functions/ loads from node_modules instead of bundling them (native modules such as better-sqlite3). */
  external: string[];
}

/** Size limits per page in kilobytes; a build that exceeds one fails. */
export interface BudgetConfig {
  js?: number;
  css?: number;
  html?: number;
}

/** Where the site is hosted. Decides which host-specific files the build writes and how `sinth deploy` uploads. */
export type Platform = "cloudflare" | "cloudflare-workers" | "vercel" | "netlify" | "github-pages" | "node" | "static";
export const PLATFORMS: Platform[] = ["cloudflare", "cloudflare-workers", "vercel", "netlify", "github-pages", "node", "static"];

export type PageTransition = "none" | "move" | "blur" | "fade";
export const PAGE_TRANSITIONS: PageTransition[] = ["none", "move", "blur", "fade"];

export interface SinthConfig {
  platform: Platform;
  /** Folder holding pages, components, libraries and assets: the project root, or app/ (absolute after loading). */
  srcDir: string;
  outDir: string;
  pagesDir: string;
  publicDir: string;
  staticDirs: string[];
  libraryPaths: string[];
  /** The Sinth version whose defaults the project uses. It only changes when the project says so. */
  edition: Edition;
  site?: string;
  base: string;
  minify: boolean;
  sourcemap: boolean;
  port: number;
  host: string;
  previewPort: number;
  target: string[];
  router: boolean;
  pageTransition: PageTransition;
  security: SecurityConfig;
  cloudflare: CloudflareConfig;
  /** Normalized from the config's object form (`{ "/old": "/new" }`). */
  redirects: Redirect[];
  headers: HeaderRules;
  /** Extra host names the dev and preview servers answer to (DNS rebinding protection), or true for any. */
  allowedHosts: string[] | true;
  server: ServerConfig;
  budgets: BudgetConfig;
  /** What to do with accessibility problems in prerendered pages. */
  accessibility: "warn" | "error" | false;
  policy: PolicyConfig;
  /** Sends errors in visitors' browsers to the Sinth server (true) or to a route of the site. */
  errorReporting: boolean | string;
  ui: { look: UiLook; theme: UiTheme };
}

export interface PolicyConfig {
  /** SPDX names of the licenses that packages in the browser bundle may have. */
  licenses?: string[];
  licenseExceptions?: string[];
  /** Hosts besides the site itself that pages may contact; also narrows the generated Content Security Policy. */
  hosts?: string[];
}

type Partialish = Partial<Omit<SinthConfig, "security" | "cloudflare" | "redirects" | "server">> & {
  redirects?: Record<string, string | { to: string; status?: number }>;
  security?: Partial<SecurityConfig>;
  cloudflare?: CloudflareConfig;
  server?: Partial<ServerConfig>;
  development?: Partialish;
  production?: Partialish;
  sharedRuntime?: unknown;
  inlineJS?: unknown;
  inlineCSS?: unknown;
};

export const EDITIONS = [5, 6] as const;
export type Edition = typeof EDITIONS[number];
export const CURRENT_EDITION: Edition = 6;

const EDITION_DEFAULTS: Record<Edition, Partial<SinthConfig>> = {
  5: { pageTransition: "none" },
  6: { pageTransition: "move" },
};

export const DEFAULT_CONFIG: SinthConfig = {
  edition: 5,
  platform: "cloudflare",
  srcDir: ".",
  outDir: "dist",
  pagesDir: "pages",
  publicDir: "public",
  staticDirs: ["assets"],
  libraryPaths: ["libraries"],
  base: "/",
  minify: false,
  sourcemap: false,
  port: 3000,
  host: "127.0.0.1",
  previewPort: 4000,
  target: ["es2021", "chrome91", "firefox90", "safari15", "edge91"],
  router: true,
  pageTransition: "none",
  security: { headers: true, hsts: false, csp: true },
  cloudflare: {},
  redirects: [],
  headers: {},
  allowedHosts: [],
  server: { port: 3000, host: "0.0.0.0", trustProxy: false, maxBodyMb: 10, drainSeconds: 0, external: [] },
  budgets: {},
  accessibility: "warn",
  policy: {},
  errorReporting: false,
  ui: { look: "plain", theme: {} },
};

const KNOWN_KEYS = new Set([
  "edition",
  "platform", "srcDir", "outDir", "pagesDir", "publicDir", "staticDirs", "libraryPaths", "site", "base", "minify", "sourcemap", "port", "host",
  "previewPort", "target", "router", "pageTransition", "security", "cloudflare", "development", "production", "$schema", "redirects", "headers", "allowedHosts", "server", "budgets",
  "accessibility", "policy", "errorReporting", "ui",
  "sharedRuntime", "inlineJS", "inlineCSS",
]);

const LEGACY_KEYS = new Set(["sharedRuntime", "inlineJS", "inlineCSS"]);

export interface LoadedConfig {
  config: SinthConfig;
  file?: string;
  warnings: string[];
}

function validate(raw: Record<string, unknown>, file: string, warnings: string[], text: string): void {
  const place = (key: string): Span => {
    const at = text.search(new RegExp(`"${key}"\\s*:`));
    if (at === -1) return { file, line: 1, col: 1 };
    const before = text.slice(0, at).split("\n");
    return { file, line: before.length, col: before[before.length - 1].length + 1, length: key.length + 2 };
  };
  for (const key of Object.keys(raw)) {
    if (LEGACY_KEYS.has(key)) warnings.push(`Option '${key}' is no longer needed: code splitting and asset bundling are automatic`);
    if (KNOWN_KEYS.has(key)) continue;
    const near = suggest(key, KNOWN_KEYS);
    warnings.push(`Unknown option '${key}' in ${path.basename(file)} is ignored${near ? `. Did you mean '${near}'?` : ""}`);
  }
  const check = (key: string, type: string, ok: (v: unknown) => boolean): void => {
    if (key in raw && !ok(raw[key])) throw new SinthError("E0900", `Option '${key}' in ${path.basename(file)} must be ${type}`, place(key));
  };
  check("edition", `a Sinth version with its own defaults: ${EDITIONS.join(" or ")}`, v => EDITIONS.includes(v as Edition));
  const str = (v: unknown): boolean => typeof v === "string";
  const strArr = (v: unknown): boolean => Array.isArray(v) && v.every(x => typeof x === "string");
  for (const k of ["srcDir", "outDir", "pagesDir", "publicDir", "site", "base", "host"]) check(k, "a string", str);
  for (const k of ["staticDirs", "libraryPaths", "target"]) check(k, "an array of strings", strArr);
  for (const k of ["minify", "sourcemap", "router"]) check(k, "true or false", v => typeof v === "boolean");
  for (const k of ["port", "previewPort"]) check(k, "a port number (1-65535)", v => Number.isInteger(v) && (v as number) > 0 && (v as number) < 65536);
  check("platform", `one of ${PLATFORMS.map(p => `"${p}"`).join(", ")}`, v => PLATFORMS.includes(v as Platform));
  check("site", "an absolute URL like https://example.com", v => typeof v === "string" && /^https?:\/\/[^\s]+$/.test(v));
  const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
  check("redirects", 'an object like { "/old": "/new" } (status 301, 302, 303, 307 or 308)', v => isObj(v) && Object.entries(v).every(([from, to]) =>
    from.startsWith("/") && (typeof to === "string" || (isObj(to) && typeof to.to === "string" && (to.status === undefined || REDIRECT_STATUSES.includes(to.status as number))))));
  check("cloudflare", 'an object; "domains" must be host names like ["app.example.com"]', v => isObj(v) && (v.domains === undefined || (Array.isArray(v.domains) && v.domains.every(d => typeof d === "string" && DOMAIN.test(d.toLowerCase())))));
  const isPort = (v: unknown): boolean => Number.isInteger(v) && (v as number) > 0 && (v as number) < 65536;
  const known = (v: unknown, rules: Record<string, (x: unknown) => boolean>): boolean => isObj(v) && Object.entries(v).every(([k, x]) => rules[k]?.(x));
  const positive = (v: unknown): boolean => typeof v === "number" && v > 0;
  check("security", 'an object with "headers", "hsts" (true or false) and "csp" (true, false or a policy)', v => known(v, { headers: x => typeof x === "boolean", hsts: x => typeof x === "boolean", csp: x => typeof x === "boolean" || typeof x === "string" }));
  check("server", 'an object with "port", "host", "trustProxy", "maxBodyMb", "drainSeconds" (0 to 300) and "external" (package names)', v => known(v, { port: isPort, host: str, trustProxy: x => typeof x === "boolean", maxBodyMb: positive, drainSeconds: x => typeof x === "number" && x >= 0 && x <= 300, external: strArr }));
  check("pageTransition", `one of ${PAGE_TRANSITIONS.map(t => `"${t}"`).join(", ")}`, v => PAGE_TRANSITIONS.includes(v as PageTransition));
  check("budgets", 'an object with sizes in kB, like { "js": 60, "css": 30 }', v => known(v, { js: positive, css: positive, html: positive }));
  check("accessibility", '"warn", "error" or false', v => v === "warn" || v === "error" || v === false);
  check("ui", `an object with "look" (${UI_LOOKS.map(l => `"${l}"`).join(", ")}) and "theme"`, v => known(v, { look: x => UI_LOOKS.includes(x as UiLook), theme: () => true }));
  const problem = isObj(raw.ui) && raw.ui.theme !== undefined ? themeProblem(raw.ui.theme) : undefined;
  if (problem) throw new SinthError("E0900", `${problem} (in ${path.basename(file)})`, place("ui"));
  check("errorReporting", 'true, false or a path on this site like "/api/errors"', v => typeof v === "boolean" || (typeof v === "string" && /^\/(?!\/)[^\s?#]*$/.test(v)));
  check("policy", 'an object with "licenses", "licenseExceptions" (arrays of names) and "hosts" (host names like "cdn.example.com" or "*.example.com")', v => known(v, {
    licenses: strArr, licenseExceptions: strArr, hosts: x => Array.isArray(x) && x.every(h => typeof h === "string" && /^(\*\.)?[a-z0-9-]+(\.[a-z0-9-]+)*(:\d+)?$/i.test(h)),
  }));
  check("allowedHosts", "an array of host names or true", v => v === true || (Array.isArray(v) && v.every(x => typeof x === "string")));
  check("headers", 'an object like { "/api/*": { "Cache-Control": "no-store" } }', v => isObj(v) && Object.entries(v).every(([p, h]) =>
    p.startsWith("/") && isObj(h) && Object.entries(h).every(([k, x]) => /^[A-Za-z0-9-]+$/.test(k) && typeof x === "string" && !/[\r\n]/.test(x))));
}

function normalizeRedirects(raw: Partialish["redirects"]): Redirect[] {
  return Object.entries(raw ?? {}).map(([from, to]) => (typeof to === "string" ? { from, to, status: 301 } : { from, to: to.to, status: to.status ?? 301 }));
}

/** The project folder without symbolic links, since esbuild reports files by their real path. */
export function realRoot(root: string): string {
  try {
    return fs.realpathSync(root);
  } catch {
    return path.resolve(root);
  }
}

export function loadConfig(projectRoot: string, mode: "development" | "production"): LoadedConfig {
  const root = realRoot(projectRoot);
  const warnings: string[] = [];
  const file = path.join(root, "sinth.config.json");
  let raw: Partialish = {};
  if (fs.existsSync(file)) {
    const text = fs.readFileSync(file, "utf-8").replace(/^\uFEFF/, "");
    try {
      raw = JSON.parse(text) as Partialish;
    } catch (err) {
      const m = (err as Error).message.match(/position (\d+)/);
      const pos = m ? Number(m[1]) : 0;
      const line = text.slice(0, pos).split("\n").length;
      throw new SinthError("E0901", `Invalid JSON in sinth.config.json: ${(err as Error).message}`, { file, line, col: 1 });
    }
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new SinthError("E0901", "sinth.config.json must contain a JSON object", { file, line: 1, col: 1 });
    registerSource(file, text);
    validate(raw as Record<string, unknown>, file, warnings, text);
    const env = raw[mode];
    if (env) validate(env as Record<string, unknown>, file, warnings, text);
  }
  const envOverrides = raw[mode] ?? {};
  const merged: SinthConfig = {
    ...DEFAULT_CONFIG,
    ...EDITION_DEFAULTS[envOverrides.edition ?? raw.edition ?? DEFAULT_CONFIG.edition],
    ...stripNested(raw),
    ...stripNested(envOverrides),
    security: { ...DEFAULT_CONFIG.security, ...(raw.security ?? {}), ...(envOverrides.security ?? {}) },
    cloudflare: { ...(raw.cloudflare ?? {}) },
    ui: { ...DEFAULT_CONFIG.ui, ...(raw.ui ?? {}), ...(envOverrides.ui ?? {}) },
    server: { ...DEFAULT_CONFIG.server, ...(raw.server ?? {}), ...(envOverrides.server ?? {}) },
    budgets: { ...(raw.budgets ?? {}), ...(envOverrides.budgets ?? {}) },
    policy: { ...(raw.policy ?? {}), ...(envOverrides.policy ?? {}) },
    redirects: normalizeRedirects({ ...(raw.redirects ?? {}), ...(envOverrides.redirects ?? {}) }),
    headers: { ...(raw.headers ?? {}), ...(envOverrides.headers ?? {}) },
  };
  if (mode === "production" && raw.minify === undefined && envOverrides.minify === undefined) merged.minify = true;
  if (mode === "development" && raw.sourcemap === undefined && envOverrides.sourcemap === undefined) merged.sourcemap = true;
  const srcSet = raw.srcDir !== undefined || envOverrides.srcDir !== undefined;
  merged.srcDir = path.resolve(root, srcSet ? merged.srcDir : detectSrcDir(root));
  const src = merged.srcDir;
  merged.staticDirs = merged.staticDirs.map(d => d.replace(/^\.\//, "").replace(/\/+$/, ""));
  merged.libraryPaths = merged.libraryPaths.map(d => path.resolve(src, d));
  merged.outDir = path.resolve(root, merged.outDir);
  merged.pagesDir = path.resolve(src, merged.pagesDir);
  const publicSet = raw.publicDir !== undefined || envOverrides.publicDir !== undefined;
  merged.publicDir = path.resolve(root, merged.publicDir);
  // Like Nuxt, public/ normally sits next to app/, but app/public works too.
  if (!publicSet && src !== path.resolve(root) && !isDir(merged.publicDir) && isDir(path.join(src, "public"))) merged.publicDir = path.join(src, "public");
  if (!merged.base.startsWith("/")) merged.base = "/" + merged.base;
  if (!merged.base.endsWith("/")) merged.base += "/";
  if (!isDir(src) && srcSet) throw new SinthError("E0903", `srcDir '${path.relative(root, src) || "."}' does not exist`, { file, line: 1, col: 1 });
  if (merged.outDir === path.resolve(root)) throw new SinthError("E0902", "outDir cannot be the project root", { file, line: 1, col: 1 });
  return { config: merged, file: fs.existsSync(file) ? file : undefined, warnings };
}

function isDir(p: string): boolean {
  try {
    return fs.statSync(p).isDirectory();
  } catch {
    return false;
  }
}

/**
 * Uses app/ as the source folder (like Nuxt) when it exists and the root has no pages/ folder and
 * no .sinth files of its own, so projects that keep everything in the root are unaffected.
 */
export function detectSrcDir(root: string): string {
  if (!isDir(path.join(root, "app"))) return ".";
  if (isDir(path.join(root, "pages"))) return ".";
  try {
    if (fs.readdirSync(root).some(f => f.endsWith(".sinth"))) return ".";
  } catch {
    return ".";
  }
  return "app";
}

/** Resolves a static asset folder (like "assets") inside the source folder. */
export function staticDirPath(config: SinthConfig, dir: string): string {
  return path.resolve(config.srcDir, dir);
}

function stripNested(raw: Partialish): Partial<SinthConfig> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(raw)) {
    if (k === "development" || k === "production" || k === "security" || k === "cloudflare" || k === "redirects" || k === "headers" || k === "server" || k === "budgets" || k === "policy" || k === "$schema" || LEGACY_KEYS.has(k)) continue;
    if (v !== undefined) out[k] = v;
  }
  return out as Partial<SinthConfig>;
}
