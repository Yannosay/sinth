import * as esbuild from "esbuild";
import * as fs from "fs";
import * as path from "path";
import { SinthError } from "../compiler/diagnostics";
import type { DocumentAssets } from "../compiler/html";
import { matchRoute, RouteDef, routeDef } from "../server/functions-router";
import type { PageBundle } from "../server/page-route";
import type { CompiledPage, Project } from "./project";

/** Writes the server routes of pages that are rendered for each request. */

export interface PageRoute extends RouteDef {
  file: string;
}

const METHODS = ["Get", "Head", "Post", "Put", "Patch", "Delete", "Options"].map(m => "onRequest" + m);

export function pageRoutesDir(root: string, dev: boolean): string {
  return path.join(root, ".sinth", dev ? "pages-dev" : "pages");
}

/** Routes written by the last build, for `sinth serve` and `sinth preview`, or the given ones with full paths. */
export function readPageRoutes(root: string, dev: boolean, routes?: PageRoute[]): PageRoute[] {
  const dir = pageRoutesDir(root, dev);
  const index = path.join(dir, "routes.json");
  routes ??= fs.existsSync(index) ? JSON.parse(fs.readFileSync(index, "utf-8")) as PageRoute[] : [];
  return routes.map(r => ({ ...r, file: path.join(dir, r.file) }));
}

async function exportsLoad(file: string, project: Project): Promise<boolean> {
  try {
    const result = await esbuild.build({ entryPoints: [file], bundle: false, format: "esm", write: false, metafile: true, logLevel: "silent", outdir: project.root, absWorkingDir: project.root });
    return Object.values(result.metafile.outputs).some(o => o.exports.includes("load"));
  } catch (err) {
    const first = (err as { errors?: esbuild.Message[] }).errors?.[0];
    throw new SinthError("E0803", `Function build failed: ${first?.text ?? (err as Error).message}`, first?.location ? { file, line: first.location.line, col: first.location.column + 1 } : { file, line: 1, col: 1 });
  }
}

export interface PageRouteInput {
  compiled: CompiledPage;
  assets: DocumentAssets;
}

/** Returns the text of every file for `writePageRoutes`, so the dev server can tell what changed. */
export async function pageRouteFiles(project: Project, pages: PageRouteInput[], headers: Record<string, string>, prerendered: string[]): Promise<{ routes: PageRoute[]; files: Map<string, string> }> {
  const files = new Map<string, string>();
  const routes: PageRoute[] = [];
  const dir = pageRoutesDir(project.root, project.dev);
  const rel = (file: string): string => path.relative(project.root, file).split(path.sep).join("/");
  const id = (file: string): string => (path.isAbsolute(file) ? project.stableId(file) : file);
  for (const [i, { compiled, assets }] of pages.entries()) {
    const server = compiled.server as string;
    if (!(await exportsLoad(server, project))) {
      throw new SinthError("E0716", `${rel(server)} must export a function named 'load'`, { file: server, line: 1, col: 1 }, "For example: export const load = async ({ request, params }) => ({ name: \"Ada\" })");
    }
    const route = routeDef(compiled.page.route.slice(1));
    const sources: PageBundle["sources"] = {};
    for (const file of compiled.graph) {
      sources[id(file)] = {
        source: fs.readFileSync(file, "utf-8"),
        imports: project.resolveImports(project.getFile(file)).map(imp => ({
          defaultName: imp.decl.defaultName, namespace: imp.decl.namespace, named: imp.decl.named.map(({ name, alias }) => ({ name, alias })), kind: imp.kind, specifier: id(imp.specifier), json: imp.json,
          functions: imp.exports && [...imp.exports.functions.keys()], vars: imp.exports && [...imp.exports.vars.keys()],
        })),
      };
    }
    const metaAssets: Record<string, string> = {};
    for (const m of compiled.instances[0].meta) for (const value of m.known ? [m.value].flat() : []) if (typeof value === "string") metaAssets[value] = project.resolveAsset(value, compiled.page.file);
    const bundle: PageBundle = {
      name: rel(compiled.page.file), file: id(compiled.page.file), params: project.getFile(compiled.page.file).params ?? [], sources, assets,
      interactive: compiled.interactive, headers, base: project.config.base, metaAssets,
      prerendered: prerendered.filter(p => matchRoute(route, p.split("/").filter(Boolean), false)),
    };
    const from = path.relative(dir, server).split(path.sep).join("/");
    const name = `page-${i}.js`;
    files.set(name, [
      `import * as server from ${JSON.stringify(from)};`,
      'import { pageRoute } from "sinth-page-route";',
      `const handlers = pageRoute(${JSON.stringify(bundle)}, server);`,
      ...METHODS.map(m => `export const ${m} = handlers.${m};`), "",
    ].join("\n"));
    routes.push({ ...route, rel: rel(server), page: true, file: name });
  }
  return { routes, files };
}

export function writePageRoutes(project: Project, made: { routes: PageRoute[]; files: Map<string, string> }): void {
  const dir = pageRoutesDir(project.root, project.dev);
  fs.rmSync(dir, { recursive: true, force: true });
  if (!made.routes.length) return;
  fs.mkdirSync(dir, { recursive: true });
  for (const [name, text] of made.files) fs.writeFileSync(path.join(dir, name), text);
  fs.writeFileSync(path.join(dir, "routes.json"), JSON.stringify(made.routes));
}
