import * as esbuild from "esbuild";
import * as fs from "fs";
import * as path from "path";
import { Diagnostic, SinthError } from "../compiler/diagnostics";
import type { OutputFile } from "../project/build";
import { Platform } from "../project/config";
import type { PageRoute } from "../project/page-routes";
import type { Project } from "../project/project";
import { FUNCTIONS_DIR, scanFunctions, SERVER_ALIAS } from "../server/functions";
import { compareRoutes, hasMiddleware, routePatterns } from "../server/functions-router";
import { defaultProjectName } from "./cloudflare";
import { isPattern, vercelHeaderRoutes, vercelRedirectRoutes } from "./redirects";

/** Wrangler compatibility date for generated Worker configs. */
const COMPATIBILITY_DATE = "2025-09-01";
const IMMUTABLE = "public, max-age=31536000, immutable";

export const DEPLOY_DIR = path.join(".sinth", "deploy");

/** Hosts that read a `_headers` file from the output folder. */
export function readsHeadersFile(platform: Platform): boolean {
  return platform === "cloudflare" || platform === "cloudflare-workers" || platform === "netlify" || platform === "node" || platform === "static";
}

/** Hosts that can run the server routes in functions/. */
export function runsFunctions(platform: Platform): boolean {
  return platform !== "github-pages" && platform !== "static";
}

export function securityHeaders(csp: string | undefined, hsts = false): Record<string, string> {
  const headers: Record<string, string> = {
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    "X-Frame-Options": "SAMEORIGIN",
    "Cross-Origin-Opener-Policy": "same-origin",
  };
  if (hsts) headers["Strict-Transport-Security"] = "max-age=31536000; includeSubDomains";
  if (csp) headers["Content-Security-Policy"] = csp;
  return headers;
}

/** A `_headers` file (Cloudflare Pages and Workers, Netlify). */
export function headersFile(headers: Record<string, string>, base: string): string {
  const lines = ["/*", ...Object.entries(headers).map(([k, v]) => `  ${k}: ${v}`)];
  lines.push("", `${base}_sinth/*`, `  Cache-Control: ${IMMUTABLE}`, "");
  return lines.join("\n");
}

export function functionRoutes(project: Project, pageRoutes: PageRoute[] = []): ReturnType<typeof scanFunctions> {
  return [...scanFunctions(path.join(project.root, FUNCTIONS_DIR)), ...pageRoutes].sort(compareRoutes);
}

/**
 * Writes host-specific output next to the regular build: `.vercel/output` for Vercel and the
 * Worker plus its wrangler config for Cloudflare Workers. Returns warnings for the build summary.
 */
export async function writePlatformOutput(project: Project, files: Map<string, OutputFile>, headers: Record<string, string>, write: boolean, pageRoutes: PageRoute[] = []): Promise<Diagnostic[]> {
  const cfg = project.config;
  const warnings: Diagnostic[] = [];
  const routes = functionRoutes(project, pageRoutes);
  if (pageRoutes.length && !runsFunctions(cfg.platform)) {
    if (cfg.platform === "github-pages") throw new SinthError("E0717", `${pageRoutes[0].rel} needs a host that runs code`, undefined, 'GitHub Pages only serves files. Use "platform": "node", "vercel", "netlify", "cloudflare" or "cloudflare-workers"');
    warnings.push({ severity: "warning", code: "W0813", message: `${pageRoutes.length === 1 ? "A page is" : `${pageRoutes.length} pages are`} rendered for each request, which platform "${cfg.platform}" cannot do`, hint: 'Run the site with sinth serve, or set "platform" to the host you use' });
  }
  if (routes.length > pageRoutes.length && !runsFunctions(cfg.platform)) {
    warnings.push({
      severity: "warning", code: "W0810",
      message: `The routes in ${FUNCTIONS_DIR}/ are not deployed on platform "${cfg.platform}"`,
      hint: 'This platform only serves files. Functions run on your own server ("node"), "vercel", "netlify", "cloudflare" and "cloudflare-workers"',
    });
  }
  if (cfg.platform === "github-pages") {
    const patterns = cfg.redirects.filter(r => isPattern(r.from)).map(r => r.from);
    if (patterns.length) warnings.push({ severity: "warning", code: "W0811", message: `GitHub Pages cannot redirect patterns: ${patterns.join(", ")}`, hint: "Exact paths become redirect pages; patterns with :params or * need a host with server-side redirects" });
    if (Object.keys(cfg.headers).length) warnings.push({ severity: "warning", code: "W0811", message: "GitHub Pages ignores the \"headers\" option", hint: "Custom response headers need another platform" });
  }
  if (!write) return warnings;
  if (cfg.platform === "vercel") await writeVercelOutput(project, files, headers, routes);
  if (cfg.platform === "netlify") await writeNetlifyFunction(project, files, routes);
  if (cfg.platform === "node") await writeNodeServer(project, routes);
  if (cfg.platform === "cloudflare" && pageRoutes.length) await writePagesWorker(project, routes);
  if (cfg.platform === "cloudflare-workers") await writeWorker(project, routes);
  return warnings;
}

/** Vercel Build Output API v3: https://vercel.com/docs/build-output-api */
async function writeVercelOutput(project: Project, files: Map<string, OutputFile>, headers: Record<string, string>, functions: ReturnType<typeof scanFunctions>): Promise<void> {
  const cfg = project.config;
  const out = path.join(project.root, ".vercel", "output");
  fs.rmSync(out, { recursive: true, force: true });
  const prefix = cfg.base.replace(/^\/|\/$/g, "");
  const staticDir = path.join(out, "static", prefix);
  const overrides: Record<string, { path: string }> = {};
  for (const [rel, f] of files) {
    const target = path.join(staticDir, rel);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, f.contents);
    // Clean URLs: /about serves about.html. index.html files are served for their folder already.
    if (rel.endsWith(".html") && !/(^|\/)(index|404)\.html$/.test(rel)) {
      const key = (prefix ? prefix + "/" : "") + rel;
      overrides[key] = { path: key.slice(0, -5) };
    }
  }
  const escapedBase = cfg.base.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const routes: Record<string, unknown>[] = [
    { src: `^${escapedBase}_sinth/(.*)$`, headers: { "Cache-Control": IMMUTABLE }, continue: true },
  ];
  if (Object.keys(headers).length) routes.push({ src: "^/(.*)$", headers, continue: true });
  routes.push(...vercelHeaderRoutes(cfg.headers, cfg.base), ...vercelRedirectRoutes(cfg.redirects, cfg.base));
  if (functions.length) {
    const dir = path.join(out, "functions", `${SERVERLESS_NAME}.func`);
    await writeServerless(project, files, functions, dir, "vercelHandler");
    fs.writeFileSync(path.join(dir, ".vc-config.json"), JSON.stringify({ runtime: "nodejs22.x", handler: "index.mjs", launcherType: "Nodejs", shouldAddHelpers: false, supportsResponseStreaming: true }, null, 2) + "\n");
    for (const pattern of serverlessPatterns(functions, cfg.base)) {
      const src = pattern.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\/\*$/, "/.*");
      routes.push({ src: `^${src}$`, dest: `/${SERVERLESS_NAME}` });
    }
  }
  routes.push({ handle: "filesystem" });
  if (files.has("404.html")) routes.push({ src: "^/(.*)$", status: 404, dest: `${cfg.base}404.html` });
  const config = { version: 3, routes, overrides };
  fs.writeFileSync(path.join(out, "config.json"), JSON.stringify(config, null, 2) + "\n");
}

const SERVERLESS_NAME = "sinth-server";
const SERVERLESS_LIMIT = 200 * 1024 * 1024;

/**
 * URLs that start the function. With middleware it sees every request: hosts differ in how they treat
 * letter case and encoded characters, and a page behind a sign-in must not be reachable around it.
 */
function serverlessPatterns(routes: ReturnType<typeof scanFunctions>, base: string): string[] {
  if (hasMiddleware(routes)) return ["/*"];
  return routePatterns(routes).map(p => (base === "/" ? p : base.slice(0, -1) + p));
}

/** One function with every route and a copy of the site, which `next()` and `env.ASSETS` read. */
async function writeServerless(project: Project, files: Map<string, OutputFile>, routes: ReturnType<typeof scanFunctions>, dir: string, factory: "vercelHandler" | "netlifyHandler", footer: string[] = []): Promise<void> {
  const cfg = project.config;
  if (cfg.server.external.length) {
    throw new SinthError("E0803", `"server.external" cannot be used on platform "${cfg.platform}"`, undefined, 'Functions there are one bundled file. Use a package without native modules, or "platform": "node" with a container');
  }
  const total = [...files.values()].reduce((sum, f) => sum + f.contents.byteLength, 0);
  if (total > SERVERLESS_LIMIT) {
    throw new SinthError("E0803", `The site is ${Math.round(total / 1024 / 1024)} MB, too large to run with ${FUNCTIONS_DIR}/ on platform "${cfg.platform}"`, undefined, "Hosts limit functions to about 250 MB, and the function holds a copy of the site. Move large files such as videos to object storage");
  }
  for (const [rel, f] of files) {
    const target = path.join(dir, "site", rel);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, f.contents);
  }
  const contents = [
    `import { ${factory} } from ${JSON.stringify(path.join(__dirname, "..", "server", "serverless.js"))};`,
    `export default ${factory}({`,
    `  base: ${JSON.stringify(cfg.base)},`,
    '  dir: fileURLToPath(new URL("./site", import.meta.url)),',
    ...routeTable(routes),
    "});",
    ...footer,
  ];
  await bundleForNode(project, routes, contents, path.join(dir, "index.mjs"));
  fs.writeFileSync(path.join(dir, "package.json"), '{ "type": "module" }\n');
}

/** Netlify Frameworks API: https://docs.netlify.com/build/frameworks/frameworks-api/ */
async function writeNetlifyFunction(project: Project, files: Map<string, OutputFile>, routes: ReturnType<typeof scanFunctions>): Promise<void> {
  const dir = path.join(project.root, ".netlify", "v1", "functions", SERVERLESS_NAME);
  fs.rmSync(dir, { recursive: true, force: true });
  if (!routes.length) return;
  const config = { name: "Sinth server", path: serverlessPatterns(routes, project.config.base), nodeBundler: "none", includedFiles: ["**"], preferStatic: false };
  await writeServerless(project, files, routes, dir, "netlifyHandler", [`export const config = ${JSON.stringify(config)};`]);
  fs.renameSync(path.join(dir, "index.mjs"), path.join(dir, `${SERVERLESS_NAME}.mjs`));
}

export function userWranglerConfig(root: string): string | undefined {
  return ["wrangler.jsonc", "wrangler.json", "wrangler.toml"].map(f => path.join(root, f)).find(f => fs.existsSync(f));
}

/**
 * Cloudflare Workers with static assets. With functions/, the routes are bundled into a Worker that
 * runs only for their URLs; everything else is served straight from the assets.
 */
async function writeWorker(project: Project, routes: ReturnType<typeof scanFunctions>): Promise<void> {
  const cfg = project.config;
  const dir = path.join(project.root, DEPLOY_DIR);
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  const rel = (p: string): string => path.relative(dir, p).split(path.sep).join("/") || ".";
  const assets: Record<string, unknown> = {
    directory: rel(cfg.outDir),
    not_found_handling: "404-page",
    html_handling: "auto-trailing-slash",
  };
  const config: Record<string, unknown> = {
    $schema: rel(path.join(project.root, "node_modules", "wrangler", "config-schema.json")),
    name: workerName(project),
    compatibility_date: COMPATIBILITY_DATE,
    assets,
  };
  if (!fs.existsSync(path.join(project.root, "node_modules", "wrangler"))) delete config.$schema;
  // Wrangler attaches these and creates their DNS records on deploy.
  const domains = cfg.cloudflare.domains ?? [];
  if (domains.length) config.routes = domains.map(d => ({ pattern: d.toLowerCase(), custom_domain: true }));
  if (routes.length) {
    await bundleWorker(project, routes, path.join(dir, "worker.js"));
    config.main = "worker.js";
    assets.binding = "ASSETS";
    assets.run_worker_first = routePatterns(routes).map(p => (cfg.base === "/" ? p : cfg.base.slice(0, -1) + p));
  }
  fs.writeFileSync(path.join(dir, "wrangler.json"), JSON.stringify(config, null, 2) + "\n");
}

/**
 * Cloudflare Pages reads functions/ itself, but not the routes of pages. When there are any, one Worker
 * holds both: https://developers.cloudflare.com/pages/functions/advanced-mode/
 */
async function writePagesWorker(project: Project, routes: ReturnType<typeof scanFunctions>): Promise<void> {
  const cfg = project.config;
  await bundleWorker(project, routes, path.join(cfg.outDir, "_worker.js"));
  const include = serverlessPatterns(routes, cfg.base);
  fs.writeFileSync(path.join(cfg.outDir, "_routes.json"), JSON.stringify({ version: 1, include: include.length > 100 ? ["/*"] : include, exclude: [] }, null, 2) + "\n");
}

function workerName(project: Project): string {
  return project.config.cloudflare.projectName ?? defaultProjectName(project.root);
}

async function bundleWorker(project: Project, routes: ReturnType<typeof scanFunctions>, outfile: string): Promise<void> {
  const router = path.join(__dirname, "..", "server", "functions-router.js");
  const imports = routes.map((r, i) => `import * as m${i} from ${JSON.stringify(r.file)};`);
  const table = routes.map((r, i) => `  { rel: ${JSON.stringify(r.rel)}, segments: ${JSON.stringify(r.segments)}, middleware: ${r.middleware}, module: m${i} },`);
  const contents = [
    `import { dispatch } from ${JSON.stringify(router)};`,
    ...imports,
    "const routes = [",
    ...table,
    "];",
    "export default {",
    "  async fetch(request, env, ctx) {",
    "    const assets = r => env.ASSETS.fetch(r);",
    "    const response = await dispatch(routes, request, { env, assets, waitUntil: p => ctx.waitUntil(p), passThroughOnException: () => ctx.passThroughOnException(), base: " + JSON.stringify(project.config.base) + " });",
    "    return response ?? assets(request);",
    "  },",
    "};",
  ].join("\n");
  try {
    await esbuild.build({
      stdin: { contents, resolveDir: project.root, sourcefile: "sinth-worker.js", loader: "js" },
      bundle: true, format: "esm", platform: "neutral", target: "es2022", outfile,
      mainFields: ["module", "main"], conditions: ["workerd", "worker", "browser"],
      minify: project.config.minify, logLevel: "silent", absWorkingDir: project.root,
      alias: SERVER_ALIAS,
    });
  } catch (err) {
    throw functionBuildError(err, project);
  }
}

function functionBuildError(err: unknown, project: Project): SinthError {
  const first = (err as { errors?: esbuild.Message[] }).errors?.[0];
  return new SinthError("E0803", `Function build failed: ${first?.text ?? (err as Error).message}`,
    first?.location ? { file: path.resolve(project.root, first.location.file), line: first.location.line, col: first.location.column + 1 } : undefined,
    /No loader is configured for "\.node"/.test(first?.text ?? "") ? 'Native modules cannot be bundled: list the package in "server": { "external": ["name"] }' : undefined);
}

const DOCKERFILE = (install: boolean, port: number): string => `FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production PORT=${port}
${install ? "COPY package.json ./\nRUN npm install --omit=dev --no-audit --no-fund\n" : ""}COPY . .
USER node
EXPOSE ${port}
HEALTHCHECK --interval=30s --timeout=3s CMD node -e "fetch('http://127.0.0.1:'+process.env.PORT+'/_sinth/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"
CMD ["node", "server.mjs"]
`;

/** Versions of the external packages as installed in the project, for the package.json next to the server. */
function externalVersions(project: Project): Record<string, string> {
  const out: Record<string, string> = {};
  for (const name of project.config.server.external) {
    const file = path.join(project.root, "node_modules", name, "package.json");
    if (!fs.existsSync(file)) throw new SinthError("E0803", `"server.external" lists '${name}', which is not installed`, undefined, `Run: npm install ${name}`);
    out[name] = (JSON.parse(fs.readFileSync(file, "utf-8")) as { version: string }).version;
  }
  return out;
}

/**
 * A self-contained folder for any machine or container with Node.js: the site, and one bundled
 * server file with functions/ and no dependencies apart from "server.external".
 */
async function writeNodeServer(project: Project, routes: ReturnType<typeof scanFunctions>): Promise<void> {
  const cfg = project.config;
  const dir = path.join(project.root, DEPLOY_DIR);
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  fs.cpSync(cfg.outDir, path.join(dir, "site"), { recursive: true });
  const dependencies = externalVersions(project);
  fs.writeFileSync(path.join(dir, "package.json"), JSON.stringify({ name: defaultProjectName(project.root), private: true, type: "module", ...(cfg.server.external.length ? { dependencies } : {}) }, null, 2) + "\n");
  fs.writeFileSync(path.join(dir, "Dockerfile"), DOCKERFILE(cfg.server.external.length > 0, cfg.server.port));
  fs.writeFileSync(path.join(dir, ".dockerignore"), "node_modules\n");
  const { external, ...server } = cfg.server;
  const contents = [
    `import { serveStandalone } from ${JSON.stringify(path.join(__dirname, "..", "server", "standalone.js"))};`,
    "serveStandalone({",
    `  ...${JSON.stringify({ ...server, base: cfg.base, redirects: cfg.redirects, browserErrors: cfg.errorReporting === true })},`,
    '  dir: fileURLToPath(new URL("./site", import.meta.url)),',
    ...routeTable(routes),
    "});",
  ];
  await bundleForNode(project, routes, contents, path.join(dir, "server.mjs"), external);
}

function routeTable(routes: ReturnType<typeof scanFunctions>): string[] {
  return [
    "  routes: [",
    ...routes.map((r, i) => `    { rel: ${JSON.stringify(r.rel)}, segments: ${JSON.stringify(r.segments)}, middleware: ${r.middleware}, module: m${i} },`),
    "  ],",
  ];
}

async function bundleForNode(project: Project, routes: ReturnType<typeof scanFunctions>, lines: string[], outfile: string, external: string[] = []): Promise<void> {
  const contents = ['import { fileURLToPath } from "url";', ...routes.map((r, i) => `import * as m${i} from ${JSON.stringify(r.file)};`), ...lines].join("\n");
  try {
    await esbuild.build({
      stdin: { contents, resolveDir: project.root, sourcefile: "sinth-server.js", loader: "js" },
      bundle: true, format: "esm", platform: "node", target: "node18", outfile,
      banner: { js: 'import { createRequire as $$createRequire } from "module"; const require = $$createRequire(import.meta.url);' },
      external, alias: SERVER_ALIAS, minify: false, logLevel: "silent", absWorkingDir: project.root, legalComments: "none",
    });
  } catch (err) {
    throw functionBuildError(err, project);
  }
}
