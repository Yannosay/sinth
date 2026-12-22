import * as fs from "fs";
import * as http from "http";
import * as path from "path";

export const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8", ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8", ".json": "application/json; charset=utf-8", ".map": "application/json",
  ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".gif": "image/gif",
  ".webp": "image/webp", ".avif": "image/avif", ".ico": "image/x-icon", ".woff": "font/woff", ".woff2": "font/woff2",
  ".ttf": "font/ttf", ".otf": "font/otf", ".txt": "text/plain; charset=utf-8", ".xml": "application/xml",
  ".webmanifest": "application/manifest+json", ".mp4": "video/mp4", ".webm": "video/webm", ".mp3": "audio/mpeg",
  ".wav": "audio/wav", ".pdf": "application/pdf", ".wasm": "application/wasm",
};

export function mimeType(file: string): string {
  return MIME[path.extname(file).toLowerCase()] ?? "application/octet-stream";
}

export function decodePath(url: string | undefined): string | null {
  const raw = (url ?? "/").split(/[?#]/)[0];
  let decoded: string;
  try {
    decoded = decodeURIComponent(raw);
  } catch {
    return null;
  }
  if (decoded.includes("\0")) return null;
  const normalized = path.posix.normalize(decoded.replace(/\\/g, "/"));
  if (!normalized.startsWith("/") || normalized.split("/").includes("..")) return null;
  return normalized;
}

export function safeJoin(root: string, urlPath: string): string | null {
  const resolvedRoot = path.resolve(root);
  const full = path.resolve(resolvedRoot, "." + urlPath);
  if (full !== resolvedRoot && !full.startsWith(resolvedRoot + path.sep)) return null;
  return full;
}

export function fileIfExists(file: string | null): string | null {
  if (!file) return null;
  try {
    const st = fs.statSync(file);
    if (st.isFile()) return file;
    if (st.isDirectory()) {
      const idx = path.join(file, "index.html");
      if (fs.existsSync(idx)) return idx;
    }
  } catch {
    return null;
  }
  return null;
}

/**
 * Encoded slashes and backslashes. Server routes see them as part of a name, while a file lookup would
 * read them as a folder, so "/admin%2Fusers" could pass by the middleware of "/admin". No file is served for them.
 */
export function ambiguousPath(rawPath: string): boolean {
  return /%2f|%5c|\\/i.test(rawPath.split(/[?#]/)[0]);
}

/**
 * A file of the site, only when the path has exactly its spelling. Windows and macOS would also open
 * "/Admin" or "ADMIN~1" for "/admin", which middleware for "/admin" does not see.
 */
export function siteFile(root: string, urlPath: string): string | null {
  const file = fileIfExists(safeJoin(root, urlPath));
  if (!file || (process.platform !== "win32" && process.platform !== "darwin")) return file;
  try {
    const real = path.relative(fs.realpathSync.native(root), fs.realpathSync.native(file)).normalize("NFC");
    const asked = path.relative(path.resolve(root), file).normalize("NFC");
    return real === asked || (process.platform !== "win32" && real.toLowerCase() !== asked.toLowerCase()) ? file : null;
  } catch {
    return null;
  }
}

export function send(res: http.ServerResponse, status: number, body: string | Uint8Array, type: string, headers: Record<string, string> = {}): void {
  res.writeHead(status, {
    "Content-Type": type,
    "Content-Length": String(typeof body === "string" ? Buffer.byteLength(body) : body.byteLength),
    "X-Content-Type-Options": "nosniff",
    ...headers,
  });
  res.end(body);
}

export interface Asset {
  status: number;
  body: string | Uint8Array;
  type: string;
  headers?: Record<string, string>;
}

/** Maps a request path to a path inside the site when it is hosted under `base` (e.g. "/docs/"). */
export function stripBase(urlPath: string, base: string): string | null {
  if (base === "/") return urlPath;
  if (urlPath === base.slice(0, -1)) return "/";
  return urlPath.startsWith(base) ? urlPath.slice(base.length - 1) : null;
}

export function sendAsset(res: http.ServerResponse, asset: Asset, head = false): void {
  if (head) {
    res.writeHead(asset.status, { "Content-Type": asset.type, "X-Content-Type-Options": "nosniff", ...asset.headers });
    res.end();
    return;
  }
  send(res, asset.status, asset.body, asset.type, asset.headers);
}

export function assetResponse(asset: Asset): Response {
  return new Response(asset.status === 204 || asset.status === 304 ? null : asset.body, {
    status: asset.status,
    headers: { "Content-Type": asset.type, ...asset.headers },
  });
}

export function routeCandidates(urlPath: string): string[] {
  const clean = urlPath.replace(/\/+$/, "") || "/";
  if (clean === "/") return ["/index.html"];
  if (/\.[a-z0-9]+$/i.test(clean)) return [clean];
  return [clean + ".html", clean + "/index.html"];
}

export function listen(server: http.Server, port: number, host: string, attempts = 10): Promise<number> {
  return new Promise((resolve, reject) => {
    let current = port;
    const last = Math.min(port + attempts, 65535);
    const onError = (err: NodeJS.ErrnoException): void => {
      if (err.code === "EADDRINUSE" && current < last) server.listen(++current, host);
      else {
        server.off("listening", onListening);
        server.off("error", onError);
        reject(err);
      }
    };
    const onListening = (): void => {
      server.off("error", onError);
      const address = server.address();
      resolve(address && typeof address === "object" ? address.port : current);
    };
    server.on("error", onError);
    server.once("listening", onListening);
    server.listen(current, host);
  });
}

/**
 * Guards the local servers against DNS rebinding: a page on another site cannot reach them through a
 * domain it controls. IP addresses, localhost and *.localhost are always allowed; other names (a
 * tunnel, a custom dev domain) need "allowedHosts" in sinth.config.json, or `true` to allow any.
 */
export function hostAllowed(hostHeader: string | undefined, allowed: string[] | true): boolean {
  if (allowed === true || !hostHeader) return true;
  const host = hostHeader.replace(/:\d+$/, "").replace(/^\[|\]$/g, "").toLowerCase();
  if (host === "localhost" || host.endsWith(".localhost") || /^[\d.]+$/.test(host) || host.includes(":")) return true;
  return allowed.some(a => {
    const name = a.toLowerCase();
    return name.startsWith(".") ? host === name.slice(1) || host.endsWith(name) : host === name;
  });
}

export function forbiddenHost(res: http.ServerResponse, host: string | undefined): void {
  send(res, 403, `Blocked request for host "${host}". Add it to "allowedHosts" in sinth.config.json to allow it.`, "text/plain; charset=utf-8");
}

/** Largest request body the local servers accept (functions/ requests). */
export const MAX_BODY_BYTES = 64 * 1024 * 1024;

export function displayHost(host: string): string {
  return host === "127.0.0.1" || host === "::1" || host === "0.0.0.0" || host === "::" ? "localhost" : host;
}
