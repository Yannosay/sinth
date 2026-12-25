import type { ImportDecl, SinthFile } from "../compiler/ast";
import type { ResolvedImport } from "../compiler/codegen";
import { buildHead, DocumentAssets, renderDocument } from "../compiler/html";
import { parseSinth } from "../compiler/parser";
import { prerenderPage, PrerenderHost } from "../compiler/prerender";
import type { FunctionContext, FunctionModule, Handler, Params } from "./functions-router";

/**
 * Renders a page for each request. A page with a `.server.ts` file next to it becomes a server route
 * made of this file, the sources the page needs and its `load` function. It has no Node.js imports,
 * so it runs on every host that runs functions/.
 */

export interface PageImport {
  defaultName?: string;
  namespace?: string;
  named: { name: string; alias: string }[];
  kind: ResolvedImport["kind"];
  specifier: string;
  json?: unknown;
  functions?: string[];
  vars?: string[];
}

export interface PageBundle {
  /** Path of the page below the project root, for messages. */
  name: string;
  file: string;
  params: string[];
  sources: Record<string, { source: string; imports: PageImport[] }>;
  assets: DocumentAssets;
  interactive: boolean;
  /** Response headers of every page, like the content security policy. */
  headers: Record<string, string>;
  base: string;
  /** Resolved URLs of images and icons named in the page's metadata. */
  metaAssets: Record<string, string>;
  /** Prerendered pages that this route's pattern also matches. They win. */
  prerendered: string[];
}

export interface PageResponse {
  status: number;
  headers: Headers;
}

export interface PageContext extends FunctionContext {
  /** Status and headers of the rendered page, for example to set a cookie. */
  response: PageResponse;
  /** Renders the page with this data, for example from `onRequestPost` when a form has errors. */
  render(data?: unknown): Promise<Response>;
}

/** Loads the data of a page. The page reads it as `data`; a returned `Response` is sent instead of the page. */
export type PageLoad = (context: PageContext) => unknown;

const METHODS = ["onRequestPost", "onRequestPut", "onRequestPatch", "onRequestDelete", "onRequestOptions"];
const PRIVATE = "private, no-store";

type Page = (params: Record<string, string>, data: unknown) => string;

function compilePage(bundle: PageBundle): Page {
  const files = new Map<string, SinthFile>();
  const getFile = (id: string): SinthFile => {
    let file = files.get(id);
    if (!file) {
      file = parseSinth(bundle.sources[id].source, id);
      file.isPage = id === bundle.file;
      files.set(id, file);
    }
    return file;
  };
  const page = getFile(bundle.file);
  page.params = bundle.params;
  page.server = true;
  const resolveAsset = (value: string): string => bundle.metaAssets[value] ?? (/^([a-z]+:|\/|#)/i.test(value) ? value : bundle.base + value.replace(/^\.\//, ""));

  let reported = false;
  return (params, data) => {
    const imports = new Map<string, ResolvedImport[]>();
    const host: PrerenderHost = {
      getFile,
      getImports: file => {
        let list = imports.get(file.path);
        if (!list) {
          list = bundle.sources[file.path].imports.map(i => ({
            decl: { defaultName: i.defaultName, namespace: i.namespace, named: i.named } as ImportDecl, kind: i.kind, specifier: i.specifier, json: i.json === undefined ? undefined : structuredClone(i.json),
            exports: i.functions && { functions: new Map(i.functions.map(n => [n, undefined])), vars: new Map((i.vars ?? []).map(n => [n, undefined])) } as unknown as ResolvedImport["exports"],
          }));
          imports.set(file.path, list);
        }
        return list;
      },
    };
    const result = prerenderPage(page, host, params, { data });
    if (result.error && !bundle.interactive) throw result.error;
    if (result.error) console.error(`${bundle.name}: the page could not be rendered on the server and is rendered in the browser`, result.error);
    if (!result.complete && !bundle.interactive && !reported) {
      reported = true;
      console.error(`${bundle.name}: some values could not be computed on the server and stay empty. Compute them in load`);
    }
    const head = buildHead(result.meta.filter(m => m.known), resolveAsset);
    const inlineHead = bundle.interactive
      ? [...bundle.assets.inlineHead, `<script type="application/json" id="sinth-params">${JSON.stringify({ ...params, "": { data } }).replace(/</g, "\\u003c")}</script>`]
      : bundle.assets.inlineHead;
    return renderDocument(head, result.html, { ...bundle.assets, inlineHead });
  };
}

/** What the browser would read after JSON, so the server and the browser render the same values. */
function plain(data: unknown): unknown {
  return data === undefined ? null : JSON.parse(JSON.stringify(data)) as unknown;
}

function pageParams(params: Params): Record<string, string> {
  return Object.fromEntries(Object.entries(params).filter((e): e is [string, string] => typeof e[1] === "string"));
}

function sitePath(functionPath: string, base: string): string {
  let path = functionPath.startsWith(base) ? "/" + functionPath.slice(base.length) : functionPath;
  if (path.length > 1) path = path.replace(/\/+$/, "") || "/";
  try {
    return decodeURIComponent(path);
  } catch {
    return path;
  }
}

/** A response with cookies belongs to one visitor, whatever caching the page asks for. */
function guardCaching(headers: Headers): void {
  if (!headers.has("Cache-Control") || (headers.has("Set-Cookie") && !/\b(private|no-store)\b/i.test(headers.get("Cache-Control") ?? ""))) headers.set("Cache-Control", PRIVATE);
}

export function pageRoute(bundle: PageBundle, server: FunctionModule): FunctionModule {
  let page: Page | undefined;
  const prerendered = new Set(bundle.prerendered);

  const contextFor = (context: FunctionContext): PageContext => {
    const response: PageResponse = { status: 200, headers: new Headers() };
    return {
      ...context, response,
      render: async data => {
        page ??= compilePage(bundle);
        const html = page(pageParams(context.params), plain(data));
        const headers = new Headers(bundle.headers);
        headers.set("Content-Type", "text/html; charset=utf-8");
        for (const [name, value] of response.headers) {
          if (name === "set-cookie") headers.append(name, value);
          else headers.set(name, value);
        }
        guardCaching(headers);
        return new Response(context.request.method === "HEAD" ? null : html, { status: response.status, headers });
      },
    };
  };

  const show: Handler = async context => {
    const path = sitePath(context.functionPath, bundle.base);
    if (prerendered.has(path)) return context.next();
    if (/\.[a-z0-9]+$/i.test(path)) {
      const file = await context.next();
      if (file.status !== 404) return file;
    }
    const own = contextFor(context);
    const data = await (server.load as PageLoad)(own);
    if (!(data instanceof Response)) return own.render(data);
    const headers = new Headers(data.headers);
    for (const [name, value] of own.response.headers) if (name === "set-cookie") headers.append(name, value);
    guardCaching(headers);
    return new Response(data.body, { status: data.status, statusText: data.statusText, headers });
  };

  const out: FunctionModule = { onRequestGet: show, onRequestHead: show };
  for (const method of METHODS) {
    const own = server[method];
    const list = (Array.isArray(own) ? own : [own]).filter((h): h is (context: PageContext) => Response | Promise<Response> => typeof h === "function");
    if (list.length) out[method] = list.map((handler): Handler => context => handler(contextFor(context)));
  }
  return out;
}
