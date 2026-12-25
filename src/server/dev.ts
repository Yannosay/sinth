import * as crypto from "crypto";
import * as fs from "fs";
import * as http from "http";
import * as os from "os";
import * as path from "path";
import { formatDiagnostic, SinthError } from "../compiler/diagnostics";
import { escapeHtml } from "../compiler/html";
import { buildProject, BuildOutput } from "../project/build";
import { staticDirPath } from "../project/config";
import { Project } from "../project/project";
import { c, count, formatMs, log, printDiagnostic } from "../cli/ui";
import { DEV_CLIENT } from "./client";
import { FunctionsHost } from "./functions";
import { BodyTooLargeError, clientClosed, sendResponse, toRequest } from "./http";
import { matchRedirect } from "../deploy/redirects";
import { ambiguousPath, Asset, assetResponse, decodePath, displayHost, fileIfExists, forbiddenHost, hostAllowed, listen, mimeType, routeCandidates, safeJoin, send, sendAsset, stripBase } from "./static";

interface PageHash {
  route: string;
  js?: string;
  css?: string;
  jsHash: string;
  cssHash: string;
  head: string;
  body: string;
  onRequest?: boolean;
}

const CLIENT_URL = "/__sinth/client.js";
const HTML = "text/html; charset=utf-8";
const NO_STORE = { "Cache-Control": "no-store" };
const IGNORED = /(^|[\\/])(node_modules|\.git|\.sinth|\.wrangler|dist)([\\/]|$)/;
const WATCHED_EXT = /\.(sinth|md|mdx|ya?ml|csv|toml|css|scss|sass|js|mjs|ts|tsx|jsx|json|svg|png|jpe?g|gif|webp|avif|ico|woff2?|ttf|otf|txt|xml|webmanifest|html)$/i;

function hash(data: Uint8Array | string | undefined): string {
  if (!data) return "";
  return crypto.createHash("sha1").update(data).digest("base64").slice(0, 12);
}

function errorPage(title: string, message: string): string {
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Sinth error</title>
<style>body{margin:0;background:#0A0A0B;color:#F5F5F6;font-family:ui-sans-serif,system-ui,sans-serif}main{max-width:920px;margin:8vh auto;padding:0 16px}h1{font-size:18px;color:#f87171}pre{background:#141416;border:1px solid #2a2a2e;border-radius:12px;padding:20px;white-space:pre-wrap;font:13px/1.6 ui-monospace,Menlo,Consolas,monospace}</style>
<script type="module" src="${CLIENT_URL}"></script></head><body><main><h1>${escapeHtml(title)}</h1><pre>${escapeHtml(message)}</pre><p>Fix the problem and save. This page reloads automatically.</p></main></body></html>`;
}

export interface DevServerOptions {
  port: number;
  host: string;
  open: boolean;
  /** Fail when the port is taken instead of moving to the next free one (desktop dev needs a fixed address). */
  strictPort?: boolean;
  /** Called when sinth.config.json changes, which needs a new server. */
  onConfig?: () => void;
}

export interface DevServer {
  url: string;
  root: string;
  rebuild(): void;
  stop(): Promise<void>;
}

function networkAddresses(): string[] {
  return Object.values(os.networkInterfaces()).flat().filter(a => a && a.family === "IPv4" && !a.internal).map(a => (a as os.NetworkInterfaceInfo).address);
}

export async function startDevServer(project: Project, opts: DevServerOptions): Promise<DevServer> {
  const cfg = project.config;
  const clients = new Set<http.ServerResponse>();
  let output: BuildOutput | null = null;
  let lastError: { title: string; message: string } | null = null;
  let hashes: PageHash[] = [];
  let building: Promise<void> | null = null;
  const waiting = new Set<string>();
  let restart = false;
  let pageRoutes = "";
  const functions = new FunctionsHost(project.root, "development", cfg.server.external);

  const broadcast = (msg: unknown): void => {
    const data = `data: ${JSON.stringify(msg)}\n\n`;
    for (const res of clients) res.write(data);
  };

  const computeHashes = (out: BuildOutput): PageHash[] => out.pages.map(p => {
    const headEnd = p.html.indexOf("</head>");
    const fileFor = (url?: string): Uint8Array | undefined => (url ? out.files.get(url.slice(cfg.base.length))?.contents : undefined);
    return {
      route: p.page.route, js: p.js, css: p.css, jsHash: hash(fileFor(p.js)), cssHash: hash(fileFor(p.css)),
      head: hash(p.html.slice(0, headEnd).replace(/\?t=\d+/g, "")), body: hash(p.onRequest ? [...out.pageRoutes.values()].join() : p.html.slice(headEnd)), onRequest: p.onRequest,
    };
  });

  const rebuild = async (files: string[] = []): Promise<void> => {
    const started = Date.now();
    const changed = files[files.length - 1];
    if (files.length) project.onlyEdited(files);
    try {
      const out = await buildProject(project, { write: false, devClient: CLIENT_URL });
      output = out;
      lastError = null;
      const pagesChanged = [...out.pageRoutes].join() !== pageRoutes;
      pageRoutes = [...out.pageRoutes].join();
      const serverCode = files.some(f => !/\.(sinth|css|scss|sass)$/i.test(f)) && out.pageRoutes.size > 0;
      if (pagesChanged || serverCode) functions.invalidatePages();
      const next = computeHashes(out);
      const routesChanged = next.map(p => p.route).join() !== hashes.map(p => p.route).join();
      hashes = next;
      for (const w of out.warnings) printDiagnostic(w);
      broadcast({ type: "update", pages: next, full: routesChanged || serverCode });
      if (changed) log.success(`${c.gray(path.relative(project.root, changed).replace(/\\/g, "/") + (files.length > 1 ? ` and ${files.length - 1} more` : ""))} ${c.dim("updated in " + formatMs(Date.now() - started))}`);
    } catch (err) {
      if (!(err instanceof SinthError)) {
        log.error((err as Error).stack ?? String(err));
        lastError = { title: "Internal error", message: String((err as Error).stack ?? err) };
      } else {
        printDiagnostic(err.diagnostic);
        lastError = { title: err.diagnostic.message, message: formatDiagnostic(err.diagnostic, false) };
      }
      broadcast({ type: "error", ...lastError });
    }
  };

  const runQueue = (): void => {
    const files = restart ? [] : [...waiting];
    waiting.clear();
    restart = false;
    building = rebuild(files).finally(() => {
      building = null;
      if (waiting.size || restart) runQueue();
    });
  };

  const queueRebuild = (file?: string): void => {
    if (!file || !/\.(sinth|css|scss|sass)$/i.test(file)) project.forgetBuildModules();
    if (file) waiting.add(file);
    else restart = true;
    if (!building) runQueue();
  };

  const started = Date.now();
  await rebuild();

  const findPage = (sitePath: string): string | undefined => {
    if (!output) return undefined;
    for (const cand of routeCandidates(sitePath)) {
      const f = output.files.get(cand.slice(1));
      if (f && cand.endsWith(".html")) return Buffer.from(f.contents).toString("utf-8");
    }
    return undefined;
  };

  const resolve = (urlPath: string): Asset => {
    const sitePath = stripBase(urlPath, cfg.base);
    const notFound = (): Asset => ({ status: 404, body: findPage("/404") ?? errorPage("404 Not Found", `No page or file matches ${urlPath}`), type: HTML });
    if (sitePath === null) return urlPath === "/" ? { status: 302, body: "", type: "text/plain", headers: { Location: cfg.base } } : notFound();
    const isPageRequest = !/\.[a-z0-9]+$/i.test(sitePath) || sitePath.endsWith(".html");
    if (isPageRequest && lastError && !output) return { status: 500, body: errorPage(lastError.title, lastError.message), type: HTML };
    const html = isPageRequest ? findPage(sitePath) : undefined;
    if (html) return { status: 200, body: html, type: HTML, headers: NO_STORE };
    const mem = output?.files.get(sitePath.slice(1));
    if (mem) return { status: 200, body: mem.contents, type: mimeType(sitePath), headers: NO_STORE };
    const fromPublic = fileIfExists(safeJoin(cfg.publicDir, sitePath));
    const fromStatic = cfg.staticDirs.some(d => sitePath.startsWith("/" + d + "/")) ? fileIfExists(safeJoin(cfg.srcDir, sitePath)) : null;
    const file = fromPublic ?? fromStatic;
    if (file) return { status: 200, body: fs.readFileSync(file), type: mimeType(file), headers: NO_STORE };
    return notFound();
  };

  const lookup = (rawPath: string): Asset => {
    const urlPath = decodePath(rawPath);
    return !urlPath || ambiguousPath(rawPath) ? { status: 404, body: findPage("/404") ?? errorPage("404 Not Found", "No page or file matches this address"), type: HTML } : resolve(urlPath);
  };

  const handle = async (req: http.IncomingMessage, res: http.ServerResponse): Promise<void> => {
    if (!hostAllowed(req.headers.host, cfg.allowedHosts === true || [...cfg.allowedHosts, opts.host])) return forbiddenHost(res, req.headers.host);
    const urlPath = decodePath(req.url);
    if (!urlPath) return send(res, 400, "Bad request", "text/plain");
    const sitePath = stripBase(urlPath, cfg.base);
    const redirect = sitePath === null ? null : matchRedirect(cfg.redirects, sitePath, (req.url ?? "").match(/\?[^#]*/)?.[0]);
    if (redirect) return send(res, redirect.status, "", "text/plain", { Location: redirect.location });
    if (urlPath === "/__sinth/events") {
      res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-cache", Connection: "keep-alive" });
      res.write(`data: ${JSON.stringify({ type: "init", pages: hashes, error: lastError, base: cfg.base })}\n\n`);
      clients.add(res);
      req.on("close", () => clients.delete(res));
      return;
    }
    if (urlPath === CLIENT_URL) return send(res, 200, DEV_CLIENT, "text/javascript; charset=utf-8", NO_STORE);
    const head = req.method === "HEAD";
    if (functions.enabled) {
      try {
        const response = await functions.handle(await toRequest(req, res), async r => assetResponse(lookup(new URL(r.url).pathname)), cfg.base);
        if (response) return await sendResponse(res, response, head);
      } catch (err) {
        if (clientClosed(err)) return;
        if (err instanceof BodyTooLargeError) return send(res, 413, err.message, "text/plain; charset=utf-8", { Connection: "close" });
        if (err instanceof SinthError) printDiagnostic(err.diagnostic);
        else log.error((err as Error).stack ?? String(err));
        if (!res.headersSent) send(res, 500, errorPage("Function error", err instanceof SinthError ? formatDiagnostic(err.diagnostic, false) : String((err as Error).stack ?? err)), HTML);
        return;
      }
    }
    if (req.method !== "GET" && !head) return send(res, 405, "Method not allowed", "text/plain");
    sendAsset(res, lookup(req.url ?? "/"), head);
  };
  const server = http.createServer((req, res) => {
    handle(req, res).catch(err => {
      log.error((err as Error).stack ?? String(err));
      if (!res.headersSent) send(res, 500, "Internal error", "text/plain");
      else res.end();
    });
  });

  const port = await listen(server, opts.port, opts.host, opts.strictPort ? 0 : 10).catch((err: NodeJS.ErrnoException) => {
    if (err.code === "EADDRINUSE") throw new SinthError("E0805", `Port ${opts.port} is already in use`, undefined, "Stop the other server on that port, or pass a different --port");
    throw err;
  });
  const url = `http://${displayHost(opts.host)}:${port}${cfg.base}`;
  const onNetwork = opts.host === "0.0.0.0" || opts.host === "::";
  console.log(`  ${c.gray("Local:")}   ${c.cyan(url)}`);
  if (!onNetwork) console.log(`  ${c.gray("Network:")} ${c.gray("off, turn on with --host")}`);
  else for (const address of networkAddresses()) console.log(`  ${c.gray("Network:")} ${c.cyan(`http://${address}:${port}${cfg.base}`)}`);
  const initial = output as BuildOutput | null;
  console.log(`  ${c.gray("Ready:")}   ${c.gray(`${initial ? `${count(initial.pages.length, "page")} ` : ""}in ${formatMs(Date.now() - started)}`)}`);
  log.blank();
  if (port !== opts.port) log.warn(`Port ${opts.port} is in use, using ${port} instead`);

  let watcher: fs.FSWatcher | undefined;
  let poll: NodeJS.Timeout | undefined;
  const timers = new Map<string, NodeJS.Timeout>();
  const onChange = (file: string): void => {
    const isEnv = /^\.env(\..+)?$/.test(path.basename(file)) || path.basename(file) === ".dev.vars";
    if (IGNORED.test(path.relative(project.root, file)) || file.startsWith(cfg.outDir) || (!WATCHED_EXT.test(file) && !isEnv)) return;
    clearTimeout(timers.get(file));
    timers.set(file, setTimeout(() => {
      timers.delete(file);
      const inStatic = file.startsWith(cfg.publicDir + path.sep) || cfg.staticDirs.some(d => file.startsWith(staticDirPath(cfg, d) + path.sep));
      if (inStatic && !file.endsWith(".css") && !file.endsWith(".sinth")) {
        broadcast({ type: "reload" });
        return;
      }
      if (file.startsWith(functions.dir + path.sep)) {
        functions.invalidate();
        log.success(`${c.gray(path.relative(project.root, file).replace(/\\/g, "/"))} ${c.dim("reloaded")}`);
        return;
      }
      if (isEnv) {
        functions.invalidate();
        log.success(`${c.gray(path.basename(file))} ${c.dim("reloaded")}`);
        queueRebuild();
        return;
      }
      if (path.basename(file) === "sinth.config.json") {
        if (opts.onConfig) opts.onConfig();
        else log.warn("sinth.config.json changed. Restart the dev server to apply it.");
        return;
      }
      queueRebuild(file);
    }, 40));
  };

  try {
    watcher = fs.watch(project.root, { recursive: true }, (_event, name) => {
      if (name) onChange(path.join(project.root, name.toString()));
    });
    watcher.on("error", () => undefined);
  } catch {
    log.warn("Recursive file watching is not supported here; falling back to polling");
    const mtimes = new Map<string, number>();
    const scan = (dir: string): void => {
      for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, e.name);
        if (IGNORED.test(full)) continue;
        if (e.isDirectory()) scan(full);
        else {
          const m = fs.statSync(full).mtimeMs;
          const prev = mtimes.get(full);
          mtimes.set(full, m);
          if (prev !== undefined && prev !== m) onChange(full);
        }
      }
    };
    poll = setInterval(() => scan(project.root), 400).unref();
  }

  if (opts.open) openBrowser(url);

  const shutdown = (): void => void stop().then(() => process.exit(0));
  const stop = async (): Promise<void> => {
    process.off("SIGINT", shutdown);
    process.off("SIGTERM", shutdown);
    watcher?.close();
    clearInterval(poll);
    for (const timer of timers.values()) clearTimeout(timer);
    for (const res of clients) res.end();
    const closed = new Promise<void>(done => server.close(() => done()));
    server.closeAllConnections?.();
    await Promise.all([closed, building]);
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
  return { url, root: project.root, rebuild: () => queueRebuild(), stop };
}

/**
 * Opens a URL in the default browser. On Windows this avoids `cmd /c start`, which would interpret
 * characters such as & and ^ in the URL as shell syntax.
 */
export function openBrowser(url: string): void {
  if (!/^https?:\/\//.test(url)) return;
  import("child_process").then(cp => {
    const [cmd, args] = process.platform === "win32" ? ["rundll32", ["url.dll,FileProtocolHandler", url]]
      : process.platform === "darwin" ? ["open", [url]] : ["xdg-open", [url]];
    const child = cp.spawn(cmd, args, { stdio: "ignore", detached: true });
    child.on("error", () => log.warn(`Could not open a browser. Open ${url} yourself.`));
    child.unref();
  }).catch(() => undefined);
}
