/**
 * Sends errors that visitors run into to a route of the same site. Included only when
 * "errorReporting" is set in sinth.config.json. Sends the message, the stack and the path of the
 * page: no query strings, no form data, no cookies of its own.
 */

const MAX_REPORTS = 10;
const seen = new Set<string>();
let started = false;

const withoutQuery = (text: string): string => text.replace(/(https?:\/\/[^\s?#)]+)[?#][^\s):]*/g, "$1");

function send(url: string, err: unknown): void {
  const error = err as { name?: unknown; message?: unknown; stack?: unknown } | null | undefined;
  const text = error && typeof error === "object" && error.message !== undefined ? `${String(error.name ?? "Error")}: ${String(error.message)}` : String(err);
  const message = withoutQuery(text).slice(0, 500);
  const stack = withoutQuery(String(error && typeof error === "object" ? error.stack ?? "" : "")).slice(0, 4000);
  const key = message + stack;
  if (seen.has(key) || seen.size >= MAX_REPORTS) return;
  seen.add(key);
  const body = JSON.stringify({ message, stack, page: location.pathname });
  void fetch(url, { method: "POST", body, headers: { "Content-Type": "application/json" }, keepalive: true, credentials: "omit" }).catch(() => undefined);
}

export function reportErrors(url: string): void {
  if (started) return;
  started = true;
  const report = (err: unknown): void => {
    try {
      send(url, err);
    } catch {
      return;
    }
  };
  (globalThis as { __sinth_error__?: (err: unknown) => void }).__sinth_error__ = report;
  addEventListener("error", e => {
    if (e.error) report(e.error);
  });
  addEventListener("unhandledrejection", e => report(e.reason));
}
