import * as crypto from "crypto";
import * as esbuild from "esbuild";
import * as fs from "fs";
import * as path from "path";
import { SinthError } from "../compiler/diagnostics";
import { log } from "../cli/ui";
import { loadEnv, parseEnvFile } from "../project/env";
import { pageRoutesDir, readPageRoutes } from "../project/page-routes";
import { SERVER_ENTRY } from "../project/server-module";
import { compareRoutes, dispatch, FunctionModule, isFunctionFile, LoadedRoute, routeDef, RouteDef } from "./functions-router";

/**
 * Server routes in `functions/`, following the Cloudflare Pages Functions conventions so the same
 * files run in `sinth dev`, `sinth preview` and on Cloudflare Pages after `sinth deploy`:
 *
 *   functions/api/hello.ts        -> /api/hello
 *   functions/api/users/[id].ts   -> /api/users/:id        (context.params.id)
 *   functions/files/[[path]].ts   -> /files/a/b/c          (context.params.path = ["a", "b", "c"])
 *   functions/_middleware.ts      -> runs before every route below its folder
 *
 * A module exports `onRequest` or method handlers such as `onRequestGet` / `onRequestPost`.
 */

export const FUNCTIONS_DIR = "functions";
/** `@yannosay/sinth/server` resolves to this installation, also when Sinth runs through npx. */
export const SERVER_ALIAS = { "@yannosay/sinth/server": SERVER_ENTRY, "sinth-page-route": path.join(__dirname, "page-route.js") };
export type { FunctionContext } from "./functions-router";

/** Serves a static file or page for `next()` and `env.ASSETS`. */
export type AssetHandler = (request: Request) => Promise<Response>;

/** Every route file in a functions/ folder, most specific first. */
export function scanFunctions(dir: string): (RouteDef & { file: string })[] {
  const routes: (RouteDef & { file: string })[] = [];
  const walk = (d: string): void => {
    if (!fs.existsSync(d)) return;
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const full = path.join(d, e.name);
      if (e.isDirectory()) walk(full);
      else if (isFunctionFile(e.name)) routes.push({ ...routeDef(path.relative(dir, full).split(path.sep).join("/")), file: full });
    }
  };
  walk(dir);
  return routes.sort(compareRoutes);
}

/** Server-side variables: `.dev.vars` (Wrangler's file) wins over the .env files. */
function readDevVars(root: string, mode: "development" | "production"): Record<string, string> {
  return { ...loadEnv(root, mode), ...parseEnvFile(path.join(root, ".dev.vars")) };
}

interface RouteGroup {
  routes?: (RouteDef & { file: string })[];
  modules: Map<string, FunctionModule>;
  building?: Promise<void>;
}

export class FunctionsHost {
  private readonly functions: RouteGroup = { modules: new Map() };
  private readonly pages: RouteGroup = { modules: new Map() };
  readonly dir: string;
  private readonly cacheDir: string;
  private readonly pagesDir: string;

  constructor(private readonly root: string, private readonly mode: "development" | "production" = "development", private readonly external: string[] = []) {
    this.dir = path.join(root, FUNCTIONS_DIR);
    this.cacheDir = path.join(root, ".sinth", "functions");
    this.pagesDir = pageRoutesDir(root, mode === "development");
    if (!globalThis.crypto) (globalThis as { crypto?: unknown }).crypto = crypto.webcrypto;
  }

  get enabled(): boolean {
    return fs.existsSync(this.dir) || fs.existsSync(this.pagesDir);
  }

  invalidate(): void {
    this.functions.routes = this.functions.building = undefined;
    this.invalidatePages();
  }

  /** Compiles only the routes of pages again, so functions/ keep what they hold in memory. */
  invalidatePages(): void {
    this.pages.routes = this.pages.building = undefined;
  }

  /** Variables from .dev.vars and the .env files. */
  env(): Record<string, string> {
    return readDevVars(this.root, this.mode);
  }

  /** Compiles the routes when needed and returns them with their modules, most specific first. */
  async load(): Promise<LoadedRoute[]> {
    const loaded: LoadedRoute[] = [];
    for (const group of [this.functions, this.pages]) {
      const routes = (group.routes ??= group === this.functions ? scanFunctions(this.dir) : readPageRoutes(this.root, this.mode === "development"));
      if (!routes.length) continue;
      await (group.building ??= this.compile(group, routes));
      for (const r of routes) {
        const module = group.modules.get(r.file);
        if (module) loaded.push({ ...r, module });
      }
    }
    return loaded.sort(compareRoutes);
  }

  private async compile(group: RouteGroup, routes: (RouteDef & { file: string })[]): Promise<void> {
    group.modules.clear();
    fs.mkdirSync(this.cacheDir, { recursive: true });
    const entryPoints: Record<string, string> = {};
    for (const r of routes) entryPoints[crypto.createHash("sha1").update(r.file).digest("hex").slice(0, 16)] = r.file;
    let result: esbuild.BuildResult;
    try {
      result = await esbuild.build({
        entryPoints, bundle: true, platform: "node", format: "cjs", target: "node20", outdir: this.cacheDir,
        write: true, logLevel: "silent", external: this.external, alias: SERVER_ALIAS, sourcemap: "inline", absWorkingDir: this.root, outExtension: { ".js": ".cjs" },
        entryNames: "[name]-" + Date.now().toString(36),
      });
    } catch (err) {
      const first = (err as { errors?: esbuild.Message[] }).errors?.[0];
      group.building = undefined;
      throw new SinthError("E0803", `Function build failed: ${first?.text ?? (err as Error).message}`,
        first?.location ? { file: path.resolve(this.root, first.location.file), line: first.location.line, col: first.location.column + 1 } : undefined);
    }
    for (const w of result.warnings) log.warn(w.text);
    for (const [name, file] of Object.entries(entryPoints)) {
      const out = fs.readdirSync(this.cacheDir).filter(f => f.startsWith(name + "-")).sort().pop();
      if (!out) continue;
      const full = path.join(this.cacheDir, out);
      try {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        group.modules.set(file, require(full) as FunctionModule);
      } catch (err) {
        group.building = undefined;
        throw new SinthError("E0803", `Function failed to load: ${(err as Error).message}`, { file, line: 1, col: 1 });
      }
      for (const old of fs.readdirSync(this.cacheDir)) if (old.startsWith(name + "-") && old !== out) fs.rmSync(path.join(this.cacheDir, old), { force: true });
    }
  }

  /**
   * Runs the middleware chain and the matching route for a request. Returns null when no
   * function applies, so the caller serves the request as a static file.
   */
  async handle(request: Request, assets: AssetHandler, base = "/"): Promise<Response | null> {
    const loaded = await this.load();
    if (!loaded.length) return null;
    const env: Record<string, unknown> = { ...this.env(), ASSETS: { fetch: (input: Request | string, init?: RequestInit) => assets(new Request(input, init)) } };
    return dispatch(loaded, request, {
      env,
      assets,
      base,
      waitUntil: p => { p.catch(err => log.error(String(err))); },
    });
  }
}
