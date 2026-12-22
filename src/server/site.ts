import * as crypto from "crypto";
import * as fs from "fs";
import * as http from "http";
import * as path from "path";
import { pipeline } from "stream";
import { promisify } from "util";
import * as zlib from "zlib";
import { matchRedirect, Redirect } from "../deploy/redirects";
import { dispatch, LoadedRoute } from "./functions-router";
import { BodyTooLargeError, clientClosed, sendResponse, toRequest } from "./http";
import { bearerMatches, Metrics, METRICS_PATH } from "./metrics";
import { decodePath, fileIfExists, forbiddenHost, hostAllowed, mimeType, routeCandidates, safeJoin, stripBase } from "./static";

/**
 * The production web server: static files with validators, ranges and compression, redirects,
 * headers, server functions, health checks and graceful shutdown. Used by `sinth serve`, by
 * `sinth preview` and, bundled without dependencies, by `platform: "node"` builds.
 */

export const HEALTH_PATH = "/_sinth/health";
export type LogFormat = "json" | "text" | "off";

export interface LogEntry {
  time: string;
  level: "info" | "error";
  msg: string;
  [field: string]: unknown;
}

export interface SiteOptions {
  dir: string;
  base: string;
  redirects: Redirect[];
  /** Loaded functions/ routes. Called for every request, so a dev-like host may return new modules. */
  routes?: () => Promise<LoadedRoute[]>;
  env?: Record<string, unknown>;
  /** Use X-Forwarded-For, -Proto and -Host. Only enable it behind a proxy that sets them. */
  trustProxy?: boolean;
  maxBodyBytes?: number;
  /** Restricts the Host header (local preview). Without it any host is served. */
  allowedHosts?: string[] | true;
  log?: (entry: LogEntry) => void;
  /** Serves Prometheus metrics to requests that send this bearer token. Without it there are none. */
  metricsToken?: string;
}

export interface SiteServer {
  server: http.Server;
  /** Reports 503 from the health check while still answering, so load balancers stop sending visitors. */
  drain(): void;
  /** Stops accepting connections, ends live streams, waits for running requests and `waitUntil` work. */
  close(timeoutMs?: number): Promise<void>;
}

interface HeaderRule {
  pattern: RegExp;
  headers: Record<string, string>;
}

const COMPRESSIBLE = /^(text\/|image\/svg\+xml|application\/(json|xml|javascript|manifest\+json|wasm))/;
const MIN_COMPRESS = 1024;
const MAX_COMPRESS = 8 * 1024 * 1024;
const CACHE_BYTES = 64 * 1024 * 1024;
const PRIVATE_FILES = new Set(["_headers", "_redirects"]);
const REVALIDATE = "public, max-age=0, must-revalidate";
const brotli = promisify<zlib.InputType, zlib.BrotliOptions, Buffer>(zlib.brotliCompress);
const gzip = promisify<zlib.InputType, zlib.ZlibOptions, Buffer>(zlib.gzip);

export function parseHeadersFile(file: string): HeaderRule[] {
  if (!fs.existsSync(file)) return [];
  const rules: HeaderRule[] = [];
  let current: HeaderRule | null = null;
  for (const line of fs.readFileSync(file, "utf-8").split(/\r?\n/)) {
    if (!line.trim() || line.trim().startsWith("#")) continue;
    if (!/^\s/.test(line)) {
      current = { pattern: new RegExp("^" + line.trim().replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*") + "$"), headers: {} };
      rules.push(current);
    } else if (current) {
      const idx = line.indexOf(":");
      if (idx > 0) current.headers[line.slice(0, idx).trim()] = line.slice(idx + 1).trim();
    }
  }
  return rules;
}

/** Compressed bodies by file version, dropping the least recently used ones beyond CACHE_BYTES. */
class BodyCache {
  private readonly entries = new Map<string, Promise<Buffer>>();
  private readonly sizes = new Map<string, number>();
  private total = 0;

  get(key: string, create: () => Promise<Buffer>): Promise<Buffer> {
    const hit = this.entries.get(key);
    if (hit) {
      this.entries.delete(key);
      this.entries.set(key, hit);
      return hit;
    }
    const made = create();
    this.entries.set(key, made);
    made.then(body => {
      this.sizes.set(key, body.byteLength);
      this.total += body.byteLength;
      for (const old of [...this.entries.keys()]) {
        if (this.total <= CACHE_BYTES) break;
        if (old !== key && this.sizes.has(old)) this.drop(old);
      }
    }, () => this.entries.delete(key));
    return made;
  }

  private drop(key: string): void {
    this.total -= this.sizes.get(key) ?? 0;
    this.sizes.delete(key);
    this.entries.delete(key);
  }
}

/** The best encoding the client accepts, honouring `q=0`. */
export function pickEncoding(accept: string | string[] | undefined): "br" | "gzip" | null {
  const offered = new Map<string, number>();
  for (const part of String(accept ?? "").toLowerCase().split(",")) {
    const [name, ...params] = part.trim().split(";");
    const q = params.map(p => p.trim().match(/^q=([\d.]+)$/)?.[1]).find(Boolean);
    if (name) offered.set(name, q === undefined ? 1 : Number(q));
  }
  const allows = (name: string): boolean => (offered.get(name) ?? offered.get("*") ?? 0) > 0;
  return allows("br") ? "br" : allows("gzip") ? "gzip" : null;
}

/** Parses a single byte range. Returns null when the header should be ignored, "invalid" for 416. */
export function parseRange(header: string | undefined, size: number): { start: number; end: number } | "invalid" | null {
  const m = header?.match(/^bytes=(\d*)-(\d*)$/);
  if (!m || (!m[1] && !m[2])) return null;
  const start = m[1] ? Number(m[1]) : Math.max(0, size - Number(m[2]));
  const end = m[1] && m[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
  return start > end || start >= size ? "invalid" : { start, end };
}

function unchanged(req: http.IncomingMessage, etag: string, modified: Date): boolean {
  const match = req.headers["if-none-match"];
  if (match) return match === "*" || match.split(",").some(t => t.trim().replace(/^W\//, "") === etag.replace(/^W\//, ""));
  const since = Date.parse(req.headers["if-modified-since"] ?? "");
  return Number.isFinite(since) && Math.floor(modified.getTime() / 1000) <= Math.floor(since / 1000);
}

interface Found {
  status: number;
  file?: string;
  location?: string;
}

export function createSiteServer(opts: SiteOptions): SiteServer {
  const rules = parseHeadersFile(path.join(opts.dir, "_headers"));
  const cache = new BodyCache();
  const background = new Set<Promise<unknown>>();
  const shutdown = new AbortController();
  const metrics = opts.metricsToken ? new Metrics() : undefined;
  let draining = false;
  if (!globalThis.crypto) (globalThis as { crypto?: unknown }).crypto = crypto.webcrypto;
  const log = (level: LogEntry["level"], msg: string, fields: Record<string, unknown> = {}): void => opts.log?.({ time: new Date().toISOString(), level, msg, ...fields });

  const headersFor = (urlPath: string): Record<string, string> => {
    const out: Record<string, string> = {};
    for (const r of rules) if (r.pattern.test(urlPath)) Object.assign(out, r.headers);
    return out;
  };

  const find = (urlPath: string): Found => {
    const sitePath = stripBase(urlPath, opts.base);
    if (sitePath === null) return urlPath === "/" ? { status: 302, location: opts.base } : { status: 404 };
    if (sitePath.endsWith(".html") && sitePath !== "/404.html" && fileIfExists(safeJoin(opts.dir, sitePath))) return { status: 308, location: urlPath.replace(/(index)?\.html$/, "") || "/" };
    for (const candidate of routeCandidates(sitePath)) {
      const file = fileIfExists(safeJoin(opts.dir, candidate));
      if (!file || PRIVATE_FILES.has(path.basename(file))) continue;
      const trailing = sitePath.length > 1 && sitePath.endsWith("/");
      if (trailing && path.basename(file) !== "index.html") return { status: 308, location: urlPath.replace(/\/+$/, "") };
      return { status: 200, file };
    }
    return { status: 404 };
  };

  const serveFile = async (req: http.IncomingMessage, res: http.ServerResponse, found: Found, urlPath: string): Promise<void> => {
    const head = req.method === "HEAD";
    const file = found.file ?? fileIfExists(path.join(opts.dir, "404.html"));
    const headers: Record<string, string> = { "X-Content-Type-Options": "nosniff", ...headersFor(urlPath) };
    if (!file) {
      const body = "404 Not Found";
      res.writeHead(404, { ...headers, "Content-Type": "text/plain; charset=utf-8", "Content-Length": String(body.length) });
      res.end(head ? undefined : body);
      return;
    }
    const stat = await fs.promises.stat(file);
    const type = mimeType(file);
    const etag = `W/"${stat.size.toString(36)}-${Math.floor(stat.mtimeMs).toString(36)}"`;
    headers["Content-Type"] = type;
    if (found.status === 200) {
      if (!Object.keys(headers).some(k => k.toLowerCase() === "cache-control")) headers["Cache-Control"] = REVALIDATE;
      headers.ETag = etag;
      headers["Last-Modified"] = stat.mtime.toUTCString();
      headers["Accept-Ranges"] = "bytes";
    }
    const compressible = COMPRESSIBLE.test(type) && stat.size >= MIN_COMPRESS && stat.size <= MAX_COMPRESS;
    if (compressible) headers.Vary = "Accept-Encoding";
    if (found.status === 200 && unchanged(req, etag, stat.mtime)) {
      delete headers["Content-Type"];
      res.writeHead(304, headers);
      res.end();
      return;
    }
    const ifRange = req.headers["if-range"];
    const range = found.status === 200 && (!ifRange || ifRange === headers["Last-Modified"]) ? parseRange(req.headers.range, stat.size) : null;
    if (range === "invalid") {
      res.writeHead(416, { ...headers, "Content-Range": `bytes */${stat.size}`, "Content-Length": "0" });
      res.end();
      return;
    }
    const encoding = compressible && !range ? pickEncoding(req.headers["accept-encoding"]) : null;
    if (encoding) {
      const body = await cache.get(`${encoding}:${etag}:${file}`, async () => {
        const raw = await fs.promises.readFile(file);
        return encoding === "br" ? brotli(raw, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 6 } }) : gzip(raw, { level: 6 });
      });
      res.writeHead(found.status, { ...headers, "Content-Encoding": encoding, "Content-Length": String(body.byteLength) });
      res.end(head ? undefined : body);
      return;
    }
    const { start, end } = range ?? { start: 0, end: stat.size - 1 };
    if (range) headers["Content-Range"] = `bytes ${start}-${end}/${stat.size}`;
    res.writeHead(range ? 206 : found.status, { ...headers, "Content-Length": String(Math.max(0, end - start + 1)) });
    if (head || stat.size === 0) {
      res.end();
      return;
    }
    await new Promise<void>((resolve, reject) => {
      pipeline(fs.createReadStream(file, { start, end }), res, err => (err && !clientClosed(err) ? reject(err) : resolve()));
    });
  };

  /** The static site as a Fetch handler, for `next()` and `env.ASSETS`. */
  const assets = async (request: Request): Promise<Response> => {
    const urlPath = decodePath(new URL(request.url).pathname) ?? "/";
    const found = find(urlPath);
    if (found.location) return new Response(null, { status: found.status, headers: { Location: encodeURI(found.location) } });
    const file = found.file ?? fileIfExists(path.join(opts.dir, "404.html"));
    const body = file ? await fs.promises.readFile(file) : "404 Not Found";
    const headers = new Headers({ "Cache-Control": REVALIDATE, ...headersFor(urlPath) });
    headers.set("Content-Type", file ? mimeType(file) : "text/plain; charset=utf-8");
    return new Response(request.method === "HEAD" ? null : body, { status: found.status, headers });
  };

  const plain = (res: http.ServerResponse, status: number, body: string, headers: Record<string, string> = {}): void => {
    res.writeHead(status, { "Content-Type": "text/plain; charset=utf-8", "Content-Length": String(Buffer.byteLength(body)), "X-Content-Type-Options": "nosniff", ...headers });
    res.end(body);
  };

  const handle = async (req: http.IncomingMessage, res: http.ServerResponse, requestId: string): Promise<void> => {
    if (opts.allowedHosts !== undefined && !hostAllowed(req.headers.host, opts.allowedHosts)) return forbiddenHost(res, req.headers.host);
    const urlPath = decodePath(req.url);
    if (!urlPath) return plain(res, 400, "Bad request");
    if (urlPath === HEALTH_PATH) {
      const body = JSON.stringify({ status: draining ? "stopping" : "ok", uptime: Math.round(process.uptime()) });
      return plain(res, draining ? 503 : 200, body, { "Content-Type": "application/json", "Cache-Control": "no-store" });
    }
    if (metrics && opts.metricsToken && urlPath === METRICS_PATH) {
      if (!bearerMatches(req.headers.authorization, opts.metricsToken)) return plain(res, 401, "Unauthorized", { "WWW-Authenticate": "Bearer", "Cache-Control": "no-store" });
      return plain(res, 200, metrics.render(), { "Content-Type": "text/plain; version=0.0.4; charset=utf-8", "Cache-Control": "no-store" });
    }
    const search = (req.url ?? "").match(/\?[^#]*/)?.[0] ?? "";
    const sitePath = stripBase(urlPath, opts.base);
    const redirect = sitePath === null ? null : matchRedirect(opts.redirects, sitePath, search);
    if (redirect) return plain(res, redirect.status, "", { Location: redirect.location });

    const routes = (await opts.routes?.()) ?? [];
    if (routes.length) {
      const request = await toRequest(req, res, { trustProxy: opts.trustProxy, maxBodyBytes: opts.maxBodyBytes, signal: shutdown.signal, requestId });
      const response = await dispatch(routes, request, {
        env: { ...opts.env, ASSETS: { fetch: (input: Request | string, init?: RequestInit) => assets(new Request(input, init)) } },
        assets, base: opts.base,
        waitUntil: p => {
          const tracked = Promise.resolve(p).catch((err: unknown) => log("error", "Background work failed", { requestId, error: errorText(err) })).finally(() => background.delete(tracked));
          background.add(tracked);
        },
      });
      if (response) return sendResponse(res, response, req.method === "HEAD");
    }
    if (req.method !== "GET" && req.method !== "HEAD") return plain(res, 405, "Method not allowed", { Allow: "GET, HEAD" });
    const found = find(urlPath);
    if (found.location) return plain(res, found.status, "", { Location: encodeURI(found.location) + search });
    return serveFile(req, res, found, urlPath);
  };

  const server = http.createServer((req, res) => {
    const started = process.hrtime.bigint();
    const incoming = opts.trustProxy ? req.headers["x-request-id"] : undefined;
    const requestId = typeof incoming === "string" && /^[\w.-]{1,128}$/.test(incoming) ? incoming : crypto.randomUUID();
    res.setHeader("X-Request-Id", requestId);
    if (draining) res.setHeader("Connection", "close");
    const pathname = (req.url ?? "/").split("?")[0];
    const internal = pathname === HEALTH_PATH || pathname === METRICS_PATH;
    if (metrics && !internal) metrics.active++;
    res.on("close", () => {
      if (internal) return;
      const ms = Number(process.hrtime.bigint() - started) / 1e6;
      if (metrics) {
        metrics.active--;
        metrics.record(req.method, res.statusCode, ms / 1000, String(res.getHeader("content-type")).startsWith("text/event-stream"));
      }
      log("info", "request", { requestId, method: req.method, path: pathname, status: res.statusCode, ms: Math.round(ms * 10) / 10, aborted: res.writableFinished ? undefined : true });
    });
    handle(req, res, requestId).catch((err: unknown) => {
      if (clientClosed(err)) return;
      const status = err instanceof BodyTooLargeError ? 413 : err instanceof URIError ? 400 : 500;
      if (status === 500) log("error", "Request failed", { requestId, method: req.method, path: pathname, error: errorText(err) });
      if (res.headersSent) res.destroy();
      else plain(res, status, status === 413 ? "Request body too large" : status === 400 ? "Bad request" : `Internal server error (request ${requestId})`, status === 413 ? { Connection: "close" } : {});
    });
  });
  // Longer than the usual 60 s idle timeout of load balancers, so they never reuse a closing connection.
  server.keepAliveTimeout = 65_000;
  server.headersTimeout = 66_000;

  return {
    server,
    drain() {
      draining = true;
    },
    async close(timeoutMs = 10_000) {
      draining = true;
      shutdown.abort();
      const closed = new Promise<void>(resolve => server.close(() => resolve()));
      server.closeIdleConnections?.();
      const idle = setInterval(() => server.closeIdleConnections?.(), 100);
      let timer: NodeJS.Timeout | undefined;
      const timeout = new Promise<void>(resolve => {
        timer = setTimeout(resolve, timeoutMs);
      });
      await Promise.race([closed.then(() => Promise.allSettled([...background])), timeout]);
      clearTimeout(timer);
      clearInterval(idle);
      server.closeAllConnections?.();
    },
  };
}

function errorText(err: unknown): string {
  return err instanceof Error ? err.stack ?? err.message : String(err);
}

export function logger(format: LogFormat): ((entry: LogEntry) => void) | undefined {
  if (format === "off") return undefined;
  if (format === "json") return entry => (entry.level === "error" ? process.stderr : process.stdout).write(JSON.stringify(entry) + "\n");
  return entry => {
    const line = entry.msg === "request" ? `${entry.method} ${entry.path} ${entry.status} ${entry.ms}ms` : `${entry.msg}${entry.error ? `\n${entry.error}` : ""}`;
    (entry.level === "error" ? process.stderr : process.stdout).write(`${entry.time.slice(11, 19)} ${line}\n`);
  };
}

/** Milliseconds to keep answering after SIGTERM: the environment variable, then the configured seconds. */
export function drainMs(variable: string | undefined, seconds: number): number {
  const value = variable ? Number(variable) : seconds;
  return (Number.isFinite(value) && value >= 0 ? Math.min(value, 300) : seconds) * 1000;
}

/** Closes the server on SIGTERM (after `drain` milliseconds) and SIGINT; a second signal exits at once. */
export function closeOnSignals(site: SiteServer, log?: (entry: LogEntry) => void, drain = 0): void {
  let closing = false;
  const stop = (signal: string): void => {
    if (closing) process.exit(1);
    closing = true;
    log?.({ time: new Date().toISOString(), level: "info", msg: "Shutting down", signal });
    site.drain();
    setTimeout(() => void site.close().then(() => process.exit(0)), signal === "SIGTERM" ? drain : 0);
  };
  process.on("SIGTERM", () => stop("SIGTERM"));
  process.on("SIGINT", () => stop("SIGINT"));
}
