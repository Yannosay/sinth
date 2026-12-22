import { SinthFile } from "./ast";
import { ResolvedImport } from "./codegen";

function identifiers(value: unknown, out: Set<string>): Set<string> {
  if (Array.isArray(value)) for (const item of value) identifiers(item, out);
  else if (value && typeof value === "object") {
    const node = value as Record<string, unknown>;
    if (node.k === "id" && typeof node.name === "string") out.add(node.name);
    for (const [key, item] of Object.entries(node)) if (key !== "loc") identifiers(item, out);
  }
  return out;
}

/**
 * Page constants made from imported data, when nothing else in the page reads that data. Only then
 * can the build replace them by their values and leave the rest of the data out of the script.
 */
export function dataConstants(file: SinthFile, imports: ResolvedImport[]): string[] {
  const data = new Set(imports.filter(i => i.kind === "json" && i.specifier !== "sinth:env").flatMap(i => [i.decl.defaultName, i.decl.namespace, ...i.decl.named.map(s => s.alias)]).filter((n): n is string => !!n));
  if (!data.size) return [];
  const constants = file.vars.filter(v => v.kind === "const" && v.init);
  const candidates = constants.filter(v => [...identifiers(v.init, new Set())].some(n => data.has(n)));
  const rest = { ...file, imports: [], meta: [], vars: file.vars.filter(v => !candidates.includes(v)) };
  const used = identifiers(rest, new Set());
  const raw = [...file.scripts, ...file.styles, ...file.components.flatMap(c => [...c.scripts, ...c.styles])].map(s => s.raw).join("\n");
  const readElsewhere = [...data].some(name => used.has(name) || new RegExp(`(^|[^\\w$])${name.replace(/\$/g, "\\$&")}(?![\\w$])`).test(raw));
  return readElsewhere ? [] : candidates.map(v => v.name);
}

/** True for values that are the same after JSON.stringify and JSON.parse. */
export function isPlainData(value: unknown): boolean {
  if (value === null || typeof value === "string" || typeof value === "boolean") return true;
  if (typeof value === "number") return Number.isFinite(value) && !Object.is(value, -0);
  if (Array.isArray(value)) return value.every(isPlainData);
  if (typeof value !== "object") return false;
  const proto: unknown = Object.getPrototypeOf(value);
  return (proto === Object.prototype || proto === null) && !("__proto__" in value && Object.hasOwn(value, "__proto__")) && Object.values(value as object).every(isPlainData);
}

/** True when one object can be reached twice. Copies would no longer be equal, as in `if p == post`. */
export function sharesObjects(values: unknown[], seen = new Set<unknown>()): boolean {
  return values.some(value => {
    if (value === null || typeof value !== "object") return false;
    if (seen.has(value)) return true;
    seen.add(value);
    return sharesObjects(Object.values(value), seen);
  });
}

const BROWSER_NAMES = ["window", "document", "navigator", "location", "history", "screen", "localStorage", "sessionStorage", "matchMedia", "fetch", "innerWidth", "innerHeight", "devicePixelRatio"];

/** True when a file reads something only the browser has, so the page needs its script. */
export function usesBrowser(file: SinthFile): boolean {
  const names = identifiers({ ...file, imports: [] }, new Set());
  return file.scripts.length > 0 || BROWSER_NAMES.some(n => names.has(n));
}
