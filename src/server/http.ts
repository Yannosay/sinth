import * as http from "http";
import { MAX_BODY_BYTES } from "./static";

export class BodyTooLargeError extends Error {
  constructor(limit: number) {
    super(`Request body is larger than ${Math.round(limit / 1024 / 1024 * 10) / 10} MB`);
  }
}

export interface RequestOptions {
  trustProxy?: boolean;
  maxBodyBytes?: number;
  /** Aborts the request as well, for example when the server shuts down. */
  signal?: AbortSignal;
  requestId?: string;
}

/** True for errors that only mean the client went away. */
export function clientClosed(err: unknown): boolean {
  const code = (err as NodeJS.ErrnoException | undefined)?.code;
  return code === "ERR_STREAM_PREMATURE_CLOSE" || code === "ECONNRESET" || code === "EPIPE" || code === "ERR_STREAM_DESTROYED";
}

const first = (value: string | string[] | undefined): string | undefined => (Array.isArray(value) ? value[0] : value)?.split(",")[0].trim() || undefined;

async function readBody(req: http.IncomingMessage, limit: number): Promise<Buffer> {
  if (Number(req.headers["content-length"] ?? 0) > limit) throw new BodyTooLargeError(limit);
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += (chunk as Buffer).byteLength;
    if (size > limit) throw new BodyTooLargeError(limit);
    chunks.push(chunk as Buffer);
  }
  return Buffer.concat(chunks);
}

/** Converts a Node request into a Fetch API Request whose signal aborts when the client disconnects. */
export async function toRequest(req: http.IncomingMessage, res: http.ServerResponse, options: RequestOptions = {}): Promise<Request> {
  const headers = new Headers();
  for (const [k, v] of Object.entries(req.headers)) {
    if (v === undefined || k.startsWith(":")) continue;
    for (const value of Array.isArray(v) ? v : [v]) headers.append(k, value);
  }
  const proxied = !!options.trustProxy;
  const secure = (req.socket as { encrypted?: boolean }).encrypted === true;
  const proto = (proxied && first(req.headers["x-forwarded-proto"])) || (secure ? "https" : "http");
  const host = (proxied && first(req.headers["x-forwarded-host"])) || req.headers.host || "localhost";
  headers.set("x-real-ip", (proxied && first(req.headers["x-forwarded-for"])) || req.socket.remoteAddress || "");
  if (options.requestId) headers.set("x-request-id", options.requestId);

  const abort = new AbortController();
  const stop = (): void => abort.abort();
  res.on("close", stop);
  if (options.signal?.aborted) stop();
  else if (options.signal) {
    options.signal.addEventListener("abort", stop, { once: true });
    res.on("close", () => options.signal?.removeEventListener("abort", stop));
  }

  let url: string;
  try {
    url = new URL(`${proto === "https" ? "https" : "http"}://${host}${(req.url ?? "/").startsWith("/") ? req.url : "/"}`).href;
  } catch {
    throw new URIError("Invalid request URL");
  }
  const body = req.method === "GET" || req.method === "HEAD" ? undefined : await readBody(req, options.maxBodyBytes ?? MAX_BODY_BYTES);
  return new Request(url, { method: req.method, headers, body: body?.byteLength ? body : undefined, signal: abort.signal });
}

/** Streams a Fetch API Response to a Node response, at the pace of the client. */
export async function sendResponse(res: http.ServerResponse, response: Response, head = false): Promise<void> {
  const headers: Record<string, string | string[]> = {};
  response.headers.forEach((value, key) => { if (key !== "set-cookie") headers[key] = value; });
  const cookies = (response.headers as Headers & { getSetCookie?(): string[] }).getSetCookie?.() ?? [];
  if (cookies.length) headers["set-cookie"] = cookies;
  if (res.destroyed) {
    await response.body?.cancel().catch(() => undefined);
    return;
  }
  if (response.statusText) res.writeHead(response.status, response.statusText, headers);
  else res.writeHead(response.status, headers);
  if (!response.body || head) {
    await response.body?.cancel().catch(() => undefined);
    res.end();
    return;
  }
  res.flushHeaders();
  const reader = response.body.getReader();
  let closed = false;
  const onClose = (): void => {
    closed = true;
    reader.cancel().catch(() => undefined);
  };
  res.on("close", onClose);
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done || closed) break;
      if (!res.write(value)) {
        await new Promise<void>(resolve => {
          const go = (): void => {
            res.off("drain", go);
            res.off("close", go);
            resolve();
          };
          res.on("drain", go);
          res.on("close", go);
        });
      }
    }
  } finally {
    res.off("close", onClose);
  }
  res.end();
}
