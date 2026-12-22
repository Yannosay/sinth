import * as fs from "fs";
import * as path from "path";
import { ambiguousPath, decodePath, mimeType, routeCandidates, siteFile, stripBase } from "./static";

/** Looks up files of a finished build. Shared by the self-hosted server and the functions on Vercel and Netlify. */

interface HeaderRule {
  pattern: RegExp;
  headers: Record<string, string>;
}

export interface Found {
  status: number;
  file?: string;
  location?: string;
}

const PRIVATE_FILES = new Set(["_headers", "_redirects", "_worker.js", "_routes.json"]);
export const REVALIDATE = "public, max-age=0, must-revalidate";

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

export class StaticSite {
  private readonly rules: HeaderRule[];

  constructor(readonly dir: string, private readonly base: string) {
    this.rules = parseHeadersFile(path.join(dir, "_headers"));
  }

  headersFor(urlPath: string): Record<string, string> {
    const out: Record<string, string> = {};
    for (const r of this.rules) if (r.pattern.test(urlPath)) Object.assign(out, r.headers);
    return out;
  }

  /** `rawPath` is the path as the client sent it, still encoded. */
  find(rawPath: string): Found {
    const urlPath = decodePath(rawPath);
    if (!urlPath || ambiguousPath(rawPath)) return { status: 404 };
    const sitePath = stripBase(urlPath, this.base);
    if (sitePath === null) return urlPath === "/" ? { status: 302, location: this.base } : { status: 404 };
    if (sitePath.endsWith(".html") && sitePath !== "/404.html" && siteFile(this.dir, sitePath)) return { status: 308, location: urlPath.replace(/(index)?\.html$/, "") || "/" };
    for (const candidate of routeCandidates(sitePath)) {
      const file = siteFile(this.dir, candidate);
      if (!file || PRIVATE_FILES.has(path.basename(file))) continue;
      const trailing = sitePath.length > 1 && sitePath.endsWith("/");
      if (trailing && path.basename(file) !== "index.html") return { status: 308, location: urlPath.replace(/\/+$/, "") };
      return { status: 200, file };
    }
    return { status: 404 };
  }

  notFoundPage(): string | null {
    return siteFile(this.dir, "/404.html");
  }

  /** The site as a Fetch handler, for `next()` and `env.ASSETS`. */
  async respond(request: Request): Promise<Response> {
    const { pathname } = new URL(request.url);
    const found = this.find(pathname);
    if (found.location) return new Response(null, { status: found.status, headers: { Location: encodeURI(found.location) } });
    const file = found.file ?? this.notFoundPage();
    const body = file ? await fs.promises.readFile(file) : "404 Not Found";
    const headers = new Headers({ "Cache-Control": REVALIDATE, "X-Content-Type-Options": "nosniff", ...this.headersFor(decodePath(pathname) ?? "/") });
    headers.set("Content-Type", file ? mimeType(file) : "text/plain; charset=utf-8");
    return new Response(request.method === "HEAD" ? null : body, { status: found.status, headers });
  }
}
