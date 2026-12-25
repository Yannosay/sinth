import { DESCRIPTION, RouteDescription } from "./api";
import type { LoadedRoute } from "./functions-router";
import { METHOD_EXPORTS } from "./functions-router";

type Json = Record<string, unknown>;

const ERROR = { type: "object", properties: { message: { type: "string" } }, required: ["message"] };
const INVALID = {
  type: "object", required: ["message"],
  properties: { message: { type: "string" }, issues: { type: "array", items: { type: "object", properties: { path: { type: "string" }, message: { type: "string" } }, required: ["path", "message"] } } },
};

function parameters(place: "path" | "query", schema: Json | undefined, always: string[]): Json[] {
  const properties = (schema?.properties ?? {}) as Record<string, Json>;
  const required = new Set((schema?.required ?? []) as string[]);
  return [...new Set([...always, ...Object.keys(properties)])].map(name => {
    const { description, ...rest } = properties[name] ?? { type: "string" };
    return { name, in: place, required: place === "path" || required.has(name), ...(description ? { description } : {}), schema: rest };
  });
}

export function openApi(routes: LoadedRoute[], info: { title: string; version: string; url?: string }): { document: Json; undescribed: string[] } {
  const paths: Record<string, Json> = {};
  const undescribed: string[] = [];
  for (const r of routes) {
    if (r.middleware || r.page) continue;
    const address = "/" + r.segments.map(s => (s.kind === "static" ? s.value : `{${s.name}}`)).join("/");
    const names = r.segments.flatMap(s => (s.kind === "static" ? [] : [s.name]));
    for (const [method, name] of Object.entries(METHOD_EXPORTS)) {
      const exported = r.module[name];
      const handler = Array.isArray(exported) ? (exported as unknown[]).find(h => typeof h === "function" && DESCRIPTION in h) ?? exported[exported.length - 1] as unknown : exported;
      if (typeof handler !== "function") continue;
      const d = (handler as { [DESCRIPTION]?: RouteDescription })[DESCRIPTION];
      if (!d) {
        undescribed.push(`${method} ${address}`);
        continue;
      }
      const list = [...parameters("path", d.params, names), ...parameters("query", d.query, [])];
      const checks = !!(d.params || d.query || d.body);
      (paths[address] ??= {})[method.toLowerCase()] = {
        ...(d.summary ? { summary: d.summary } : {}), ...(d.description ? { description: d.description } : {}), ...(d.tags ? { tags: d.tags } : {}),
        ...(list.length ? { parameters: list } : {}),
        ...(d.body ? { requestBody: { required: true, content: { "application/json": { schema: d.body } } } } : {}),
        responses: {
          200: { description: "Success", ...(d.returns ? { content: { "application/json": { schema: d.returns } } } : {}) },
          ...(checks ? { 400: { description: "Invalid input", content: { "application/json": { schema: INVALID } } } } : {}),
          default: { description: "Error", content: { "application/json": { schema: ERROR } } },
        },
      };
    }
    if (typeof r.module.onRequest === "function") undescribed.push(`ANY ${address}`);
  }
  return { document: { openapi: "3.1.0", info: { title: info.title, version: info.version }, ...(info.url ? { servers: [{ url: info.url }] } : {}), paths }, undescribed };
}
