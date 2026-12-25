import { inspect } from "util";
import { pathToFileURL } from "url";
import { createRequire } from "module";
import { nativeImport } from "./native-import";

interface TestCase {
  name: string;
  body?: () => unknown;
  before?: (() => unknown)[];
  after?: (() => unknown)[];
  skipped?: boolean;
}

interface Suite {
  tests: TestCase[];
  running?: boolean;
  cleanup: (() => void)[];
  [key: string]: unknown;
}

export interface TestResult {
  name: string;
  status: "passed" | "failed" | "skipped";
  ms: number;
  message?: string;
  at?: { file: string; line: number };
}

const DOM_NAMES = [
  "window", "document", "Node", "Element", "HTMLElement", "HTMLInputElement", "HTMLTextAreaElement", "HTMLSelectElement", "HTMLDetailsElement", "HTMLAnchorElement", "SVGElement",
  "DocumentFragment", "Event", "CustomEvent", "KeyboardEvent", "MouseEvent", "MutationObserver", "localStorage", "sessionStorage", "location", "history", "getComputedStyle", "customElements", "DOMParser", "FormData",
];

const [file, marker, timeout, only] = process.argv.slice(2);

async function prepareDom(): Promise<void> {
  let jsdom: { JSDOM: new (html: string, options: object) => { window: Record<string, unknown> } };
  try {
    const load = createRequire(__filename);
    jsdom = load(load.resolve("jsdom", { paths: [process.cwd(), file, __dirname] })) as typeof jsdom;
  } catch {
    return;
  }
  const { window } = new jsdom.JSDOM("<!DOCTYPE html><html><body></body></html>", { url: "http://localhost/", pretendToBeVisual: true });
  for (const name of DOM_NAMES) {
    const value = window[name];
    if (value !== undefined) Object.defineProperty(globalThis, name, { value: name === "getComputedStyle" ? (value as () => unknown).bind(window) : value, configurable: true, writable: true });
  }
  for (const name of ["requestAnimationFrame", "cancelAnimationFrame"]) Object.defineProperty(globalThis, name, { value: (window[name] as () => unknown).bind(window), configurable: true, writable: true });
  Object.defineProperty(globalThis, "__sinth_dom__", { value: true });
}

function place(err: unknown): TestResult["at"] {
  for (const line of String((err as Error | undefined)?.stack ?? "").split("\n")) {
    const found = /\(?((?:[A-Za-z]:)?[^():\s][^():]*\.sinth):(\d+):\d+\)?/.exec(line.replace("file:///", process.platform === "win32" ? "" : "/"));
    if (found && !/[\\/]lib[\\/]test[\\/]/.test(found[1])) return { file: found[1], line: Number(found[2]) };
  }
  return undefined;
}

function describe(err: unknown): string {
  if (!(err instanceof Error)) return `Threw ${inspect(err)}`;
  return err.name === "Error" || err.name === "ExpectationError" ? err.message : `${err.name}: ${err.message}`;
}

async function limited(body: () => unknown): Promise<void> {
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`Did not finish within ${timeout} ms`)), Number(timeout));
  });
  try {
    await Promise.race([Promise.resolve(body()), late]);
  } finally {
    clearTimeout(timer);
  }
}

async function main(): Promise<void> {
  const results: TestResult[] = [];
  const suite = ((globalThis as Record<string, unknown>).__sinth_tests__ = { tests: [], path: [], before: [], after: [], cleanup: [] }) as Suite;
  const report = (): void => { process.stdout.write(`\n${marker}${JSON.stringify(results)}\n`); };
  let stray: unknown;
  process.on("unhandledRejection", err => { stray ??= err; });
  process.on("uncaughtException", err => { stray ??= err; });
  try {
    await prepareDom();
    await nativeImport(pathToFileURL(file).href);
  } catch (err) {
    results.push({ name: "", status: "failed", ms: 0, message: describe(err), at: place(err) });
    report();
    process.exit(1);
  }
  suite.running = true;
  for (const t of suite.tests) {
    if (t.skipped || (only && !t.name.toLowerCase().includes(only.toLowerCase()))) {
      if (t.skipped) results.push({ name: t.name, status: "skipped", ms: 0 });
      continue;
    }
    const started = performance.now();
    let problem: { err: unknown } | undefined;
    stray = undefined;
    const attempt = async (body: () => unknown): Promise<void> => {
      try {
        await limited(body);
      } catch (err) {
        problem ??= { err };
      }
    };
    for (const hook of t.before ?? []) if (!problem) await attempt(hook);
    if (!problem && t.body) await attempt(t.body);
    for (const hook of t.after ?? []) await attempt(hook);
    for (const clean of suite.cleanup.splice(0)) await attempt(clean);
    await new Promise(resolve => setImmediate(resolve));
    if (!problem && stray !== undefined) problem = { err: stray };
    const ms = Math.round(performance.now() - started);
    results.push(problem ? { name: t.name, status: "failed", ms, message: describe(problem.err), at: place(problem.err) } : { name: t.name, status: "passed", ms });
  }
  report();
  process.exit(results.some(r => r.status === "failed") ? 1 : 0);
}

void main();
