import * as crypto from "crypto";
import type * as http from "http";
import { dispatch, LoadedRoute } from "./functions-router";
import { BodyTooLargeError, clientClosed, sendResponse, toRequest } from "./http";
import { StaticSite } from "./static-site";

/** Runs `functions/` on hosts that start code per request: Vercel (Node.js requests) and Netlify (Fetch requests). */

export interface ServerlessConfig {
  /** Copy of the built site next to the function, for `next()` and `env.ASSETS`. */
  dir: string;
  base: string;
  routes: LoadedRoute[];
}

type WaitUntil = (promise: Promise<unknown>) => void;
export type FetchHandler = (request: Request, waitUntil?: WaitUntil) => Promise<Response>;

function logError(msg: string, requestId: string, err: unknown, fields: Record<string, unknown> = {}): void {
  process.stderr.write(JSON.stringify({ time: new Date().toISOString(), level: "error", msg, requestId, ...fields, error: err instanceof Error ? err.stack ?? err.message : String(err) }) + "\n");
}

export function createFetchHandler(config: ServerlessConfig): FetchHandler {
  const site = new StaticSite(config.dir, config.base);
  if (!globalThis.crypto) (globalThis as { crypto?: unknown }).crypto = crypto.webcrypto;
  return async (incoming, waitUntil) => {
    const requestId = crypto.randomUUID();
    const headers = new Headers(incoming.headers);
    headers.set("x-request-id", requestId);
    const request = new Request(incoming, { headers });
    const assets = (r: Request): Promise<Response> => site.respond(r);
    const background: Promise<unknown>[] = [];
    let response: Response;
    try {
      const result = await dispatch(config.routes, request, {
        base: config.base, assets,
        env: { ...process.env, ASSETS: { fetch: (input: Request | string, init?: RequestInit) => assets(new Request(input, init)) } },
        waitUntil: p => {
          const guarded = Promise.resolve(p).catch((err: unknown) => logError("Background work failed", requestId, err));
          if (waitUntil) waitUntil(guarded);
          else background.push(guarded);
        },
      });
      if (result) response = result;
      else if (request.method === "GET" || request.method === "HEAD") response = await assets(request);
      else response = new Response("Method not allowed", { status: 405, headers: { Allow: "GET, HEAD" } });
      await Promise.all(background);
    } catch (err) {
      logError("Request failed", requestId, err, { method: request.method, path: new URL(request.url).pathname });
      response = new Response(`Internal server error (request ${requestId})`, { status: 500, headers: { "Content-Type": "text/plain; charset=utf-8" } });
    }
    const out = new Response(response.body, response);
    out.headers.set("X-Request-Id", requestId);
    if (!out.headers.has("X-Content-Type-Options")) out.headers.set("X-Content-Type-Options", "nosniff");
    return out;
  };
}

const VERCEL_CONTEXT = Symbol.for("@vercel/request-context");

function vercelWaitUntil(): WaitUntil | undefined {
  const context = (globalThis as unknown as Record<symbol, { get?(): { waitUntil?: WaitUntil } | undefined } | undefined>)[VERCEL_CONTEXT]?.get?.();
  return context?.waitUntil ? p => context.waitUntil?.(p) : undefined;
}

export function vercelHandler(config: ServerlessConfig): (req: http.IncomingMessage, res: http.ServerResponse) => Promise<void> {
  const handle = createFetchHandler(config);
  return async (req, res) => {
    try {
      await sendResponse(res, await handle(await toRequest(req, res, { trustProxy: true }), vercelWaitUntil()), req.method === "HEAD");
    } catch (err) {
      if (clientClosed(err)) return;
      const status = err instanceof BodyTooLargeError ? 413 : err instanceof URIError ? 400 : 500;
      if (status === 500) logError("Request failed", "", err);
      if (res.headersSent) res.destroy();
      else {
        res.writeHead(status, { "Content-Type": "text/plain; charset=utf-8" });
        res.end(status === 413 ? "Request body too large" : status === 400 ? "Bad request" : "Internal server error");
      }
    }
  };
}

export function netlifyHandler(config: ServerlessConfig): (request: Request, context?: { ip?: string; waitUntil?: WaitUntil }) => Promise<Response> {
  const handle = createFetchHandler(config);
  return (request, context) => {
    const headers = new Headers(request.headers);
    headers.set("x-real-ip", context?.ip ?? "");
    return handle(new Request(request, { headers }), context?.waitUntil ? p => context.waitUntil?.(p) : undefined);
  };
}
