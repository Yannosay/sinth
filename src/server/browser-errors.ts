import type * as http from "http";

export const ERRORS_PATH = "/_sinth/errors";
const MAX_BYTES = 16 * 1024;
const PER_MINUTE = 120;

export interface BrowserError {
  message: string;
  stack: string;
  page: string;
}

// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u0009\u000b-\u001f\u007f-\u009f\u2028\u2029]/g;

/** Limits how many reports are logged per minute, so a visitor cannot fill the disk of the server. */
export class ReportLimit {
  private window = 0;
  private count = 0;

  allow(now = Date.now()): boolean {
    const minute = Math.floor(now / 60_000);
    if (minute !== this.window) {
      this.window = minute;
      this.count = 0;
    }
    return ++this.count <= PER_MINUTE;
  }
}

/** Reads a report sent by the page. Resolves to the HTTP status to answer when it is not acceptable. */
export async function readBrowserError(req: http.IncomingMessage): Promise<BrowserError | number> {
  if (req.method !== "POST") return 405;
  const site = req.headers["sec-fetch-site"];
  if (site !== undefined && site !== "same-origin") return 403;
  if (!/^application\/json\b/i.test(req.headers["content-type"] ?? "")) return 415;
  if (Number(req.headers["content-length"] ?? 0) > MAX_BYTES) return 413;
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > MAX_BYTES) return 413;
    chunks.push(chunk as Buffer);
  }
  let data: Record<string, unknown> | null;
  try {
    data = JSON.parse(Buffer.concat(chunks).toString("utf-8")) as Record<string, unknown> | null;
  } catch {
    return 400;
  }
  const text = (key: string, max: number): string => (typeof data?.[key] === "string" ? (data[key] as string).replace(CONTROL, " ").slice(0, max) : "");
  const message = text("message", 500);
  return message ? { message, stack: text("stack", 4000), page: text("page", 500).split(/[?#]/)[0] } : 400;
}
