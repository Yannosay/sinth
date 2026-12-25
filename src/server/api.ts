import type { FunctionContext, Handler } from "./functions-router";

export type HeaderValues = Headers | Record<string, string> | [string, string][];

export interface Issue {
  path: string;
  message: string;
}

type JsonSchema = Record<string, unknown>;
type Check<T> = (value: unknown, path: string, issues: Issue[], fromText: boolean) => T;

export interface Field<T> {
  readonly check: Check<T>;
  readonly schema: JsonSchema;
  readonly required: boolean;
  optional(): Field<T | undefined>;
  default(value: T): Field<T>;
  describe(text: string): Field<T>;
}

export interface StandardSchema<T = unknown> {
  readonly "~standard": {
    readonly version: 1;
    readonly vendor: string;
    readonly validate: (value: unknown) => StandardResult<T> | Promise<StandardResult<T>>;
    readonly types?: { readonly input: unknown; readonly output: T };
  };
}

type StandardResult<T> = { readonly value: T; readonly issues?: undefined } | { readonly issues: readonly { readonly message: string; readonly path?: readonly (PropertyKey | { readonly key: PropertyKey })[] }[] };
export type Shape = Record<string, Field<unknown>>;
export type Input = Shape | Field<unknown> | StandardSchema;
type Optional<S> = { [K in keyof S]: S[K] extends Field<infer T> ? (undefined extends T ? K : never) : never }[keyof S];
type Flat<T> = { [K in keyof T]: T[K] };
export type ShapeOf<S> = Flat<{ [K in Exclude<keyof S, Optional<S>>]: S[K] extends Field<infer T> ? T : never } & { [K in Optional<S>]?: S[K] extends Field<infer T> ? T : never }>;
export type InputOf<I> = I extends StandardSchema<infer T> ? T : I extends Field<infer T> ? T : I extends Shape ? ShapeOf<I> : undefined;

export class HttpError extends Error {
  readonly status: number;
  readonly details?: Record<string, unknown>;
  readonly headers?: HeaderValues;

  constructor(status: number, message?: string, options: { details?: Record<string, unknown>; headers?: HeaderValues; cause?: unknown } = {}) {
    super(message ?? STATUS_TEXT[status] ?? `Status ${status}`);
    if (!Number.isInteger(status) || status < 400 || status > 599) throw new RangeError(`An HttpError needs a status from 400 to 599, got ${status}`);
    this.name = "HttpError";
    this.status = status;
    this.details = options.details;
    this.headers = options.headers;
    if (options.cause !== undefined) Object.defineProperty(this, "cause", { value: options.cause, configurable: true, writable: true });
  }
}

const STATUS_TEXT: Record<number, string> = {
  400: "Bad request", 401: "Sign in first", 402: "Payment required", 403: "Not allowed", 404: "Not found", 405: "Method not allowed", 409: "Conflict", 410: "Gone",
  413: "Too large", 415: "Unsupported content type", 422: "Invalid input", 429: "Too many requests", 500: "Internal error", 502: "Bad gateway", 503: "Not available right now", 504: "Gateway timeout",
};

function kindOf(value: unknown): string {
  if (value === undefined) return "nothing";
  if (value === null) return "null";
  return Array.isArray(value) ? "a list" : typeof value === "string" ? "text" : typeof value === "object" ? "an object" : typeof value === "boolean" ? "true or false" : `a ${typeof value}`;
}

function field<T>(check: Check<T>, schema: JsonSchema, required = true): Field<T> {
  return {
    check, schema, required,
    optional: () => field<T | undefined>((v, path, issues, text) => (v === undefined || v === null || (text && v === "") ? undefined : check(v, path, issues, text)), schema, false),
    default: value => field<T>((v, path, issues, text) => (v === undefined || (text && v === "") ? value : check(v, path, issues, text)), { ...schema, default: value }, false),
    describe: text => field(check, { ...schema, description: text }, required),
  };
}

function wrong(issues: Issue[], path: string, message: string): never[] & undefined {
  issues.push({ path, message });
  return undefined as never;
}

export interface TextRules {
  min?: number;
  max?: number;
  pattern?: RegExp;
  format?: "email" | "url" | "date" | "uuid";
  trim?: boolean;
}

const FORMATS: Record<NonNullable<TextRules["format"]>, { test: (v: string) => boolean; name: string; json: string }> = {
  email: { test: v => v.length <= 254 && /^[^\s@<>()[\]\\,;:"]+@[^\s@.<>]+(\.[^\s@.<>]+)+$/.test(v), name: "an email address", json: "email" },
  url: { test: v => URL.canParse(v) && /^https?:$/.test(new URL(v).protocol), name: "an http or https address", json: "uri" },
  date: { test: v => /^\d{4}-\d{2}-\d{2}$/.test(v) && new Date(`${v}T00:00:00Z`).toJSON()?.slice(0, 10) === v, name: "a date like 2026-01-31", json: "date" },
  uuid: { test: v => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v), name: "a UUID", json: "uuid" },
};

export function str(rules: TextRules = {}): Field<string> {
  const { min = 0, max = 100_000, pattern, format, trim } = rules;
  const test = pattern && new RegExp(pattern.source, pattern.flags.replace(/[gy]/g, ""));
  return field<string>((given, path, issues) => {
    if (typeof given !== "string") return wrong(issues, path, given === undefined ? "is required" : `must be text, got ${kindOf(given)}`);
    const v = trim ? given.trim() : given;
    if (v.length < min) return wrong(issues, path, min === 1 ? "must not be empty" : `needs at least ${min} characters`);
    if (v.length > max) return wrong(issues, path, `must not be longer than ${max} characters`);
    if (format && !FORMATS[format].test(v)) return wrong(issues, path, `must be ${FORMATS[format].name}`);
    if (test && !test.test(v)) return wrong(issues, path, "has the wrong format");
    return v;
  }, { type: "string", ...(min ? { minLength: min } : {}), ...(rules.max !== undefined ? { maxLength: max } : {}), ...(pattern ? { pattern: pattern.source } : {}), ...(format ? { format: FORMATS[format].json } : {}) });
}

export interface NumberRules {
  min?: number;
  max?: number;
}

function number(rules: NumberRules, whole: boolean): Field<number> {
  const { min, max } = rules;
  return field<number>((given, path, issues, fromText) => {
    const v = fromText && typeof given === "string" && given.trim() !== "" ? Number(given) : given;
    if (given === undefined) return wrong(issues, path, "is required");
    if (typeof v !== "number" || !Number.isFinite(v)) return wrong(issues, path, `must be a number, got ${kindOf(given)}`);
    if (whole && !Number.isSafeInteger(v)) return wrong(issues, path, "must be a whole number");
    if (min !== undefined && v < min) return wrong(issues, path, `must be at least ${min}`);
    if (max !== undefined && v > max) return wrong(issues, path, `must be at most ${max}`);
    return v;
  }, { type: whole ? "integer" : "number", ...(min !== undefined ? { minimum: min } : {}), ...(max !== undefined ? { maximum: max } : {}) });
}

export const num = (rules: NumberRules = {}): Field<number> => number(rules, false);
export const int = (rules: NumberRules = {}): Field<number> => number(rules, true);

export function bool(): Field<boolean> {
  return field<boolean>((given, path, issues, fromText) => {
    if (typeof given === "boolean") return given;
    if (fromText && typeof given === "string") {
      if (["true", "1", "on", "yes"].includes(given)) return true;
      if (["false", "0", "off", "no"].includes(given)) return false;
    }
    return wrong(issues, path, given === undefined ? "is required" : `must be true or false, got ${kindOf(given)}`);
  }, { type: "boolean" });
}

export function oneOf<const V extends string | number>(...values: V[]): Field<V> {
  return field<V>((given, path, issues, fromText) => {
    const found = values.find(v => v === given || (fromText && String(v) === given));
    return found !== undefined ? found : wrong(issues, path, given === undefined ? "is required" : `must be one of ${values.map(v => JSON.stringify(v)).join(", ")}`);
  }, { enum: values });
}

export function list<T>(item: Field<T>, rules: { min?: number; max?: number } = {}): Field<T[]> {
  const { min = 0, max = 10_000 } = rules;
  return field<T[]>((given, path, issues, fromText) => {
    const v = fromText && given !== undefined && !Array.isArray(given) ? [given] : given;
    if (!Array.isArray(v)) return wrong(issues, path, given === undefined ? "is required" : `must be a list, got ${kindOf(given)}`);
    if (v.length < min) return wrong(issues, path, `needs at least ${min} ${min === 1 ? "item" : "items"}`);
    if (v.length > max) return wrong(issues, path, `must not have more than ${max} items`);
    return v.map((x, i) => item.check(x, `${path}[${i}]`, issues, fromText));
  }, { type: "array", items: item.schema, ...(min ? { minItems: min } : {}), ...(rules.max !== undefined ? { maxItems: max } : {}) });
}

export function shape<S extends Shape>(fields: S): Field<ShapeOf<S>> {
  const names = Object.keys(fields);
  return field<ShapeOf<S>>((given, path, issues, fromText) => {
    if (typeof given !== "object" || given === null || Array.isArray(given)) return wrong(issues, path, given === undefined ? "is required" : `must be an object, got ${kindOf(given)}`);
    const out: Record<string, unknown> = {};
    for (const name of names) {
      const value = fields[name].check(Object.hasOwn(given, name) ? (given as Record<string, unknown>)[name] : undefined, path ? `${path}.${name}` : name, issues, fromText);
      if (value !== undefined) out[name] = value;
    }
    return out as ShapeOf<S>;
  }, { type: "object", properties: Object.fromEntries(names.map(n => [n, fields[n].schema])), required: names.filter(n => fields[n].required) });
}

const isStandard = (input: Input): input is StandardSchema => typeof input === "object" && input !== null && "~standard" in input || typeof input === "function" && "~standard" in (input as object);
const isField = (input: Input): input is Field<unknown> => typeof (input as Field<unknown>).check === "function" && typeof (input as Field<unknown>).describe === "function";
const asField = (input: Shape | Field<unknown>): Field<unknown> => (isField(input) ? input : shape(input));

export async function validate<I extends Input>(input: I, value: unknown, fromText = false): Promise<{ value: InputOf<I>; issues: Issue[] }> {
  if (isStandard(input)) {
    const result = await input["~standard"].validate(value);
    if (!result.issues) return { value: result.value as InputOf<I>, issues: [] };
    const path = (parts: readonly (PropertyKey | { readonly key: PropertyKey })[] = []): string => parts.map(p => String(typeof p === "object" ? p.key : p)).join(".");
    return { value: undefined as InputOf<I>, issues: result.issues.map(i => ({ path: path(i.path), message: i.message })) };
  }
  const issues: Issue[] = [];
  const checked = asField(input).check(value, "", issues, fromText);
  return { value: checked as InputOf<I>, issues };
}

export interface RouteContext<P, Q, B> extends Omit<FunctionContext, "params"> {
  params: P;
  query: Q;
  body: B;
}

export interface RouteOptions<P extends Input, Q extends Input, B extends Input> {
  summary?: string;
  description?: string;
  tags?: string[];
  params?: P;
  query?: Q;
  body?: B;
  returns?: Shape | Field<unknown>;
  hidden?: boolean;
}

export interface RouteDescription {
  summary?: string;
  description?: string;
  tags?: string[];
  params?: JsonSchema;
  query?: JsonSchema;
  body?: JsonSchema;
  returns?: JsonSchema;
}

export const DESCRIPTION = Symbol.for("sinth.route");

function collect(entries: Iterable<[string, unknown]>): Record<string, unknown> {
  const out = Object.create(null) as Record<string, unknown>;
  for (const [name, value] of entries) out[name] = Object.hasOwn(out, name) ? [...(Array.isArray(out[name]) ? out[name] : [out[name]]), value] : value;
  return out;
}

async function readBody(request: Request): Promise<{ value: unknown; fromText: boolean }> {
  const type = (request.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
  if (type === "application/json" || type.endsWith("+json")) {
    const text = await request.text();
    if (!text.trim()) return { value: undefined, fromText: false };
    try {
      return { value: JSON.parse(text), fromText: false };
    } catch {
      throw new HttpError(400, "The body is not valid JSON");
    }
  }
  if (type === "application/x-www-form-urlencoded" || type === "multipart/form-data") {
    try {
      return { value: collect((await request.formData()).entries()), fromText: true };
    } catch {
      throw new HttpError(400, "The form cannot be read");
    }
  }
  if (!type && !(await request.clone().text())) return { value: undefined, fromText: false };
  throw new HttpError(415, "Send the body as JSON or as a form");
}

export function errorResponse(err: HttpError): Response {
  const headers = new Headers(err.headers);
  headers.set("content-type", "application/json");
  headers.set("cache-control", "no-store");
  return new Response(JSON.stringify({ message: err.message, ...err.details }), { status: err.status, headers });
}

const isHttpError = (err: unknown): err is HttpError => err instanceof Error && err.name === "HttpError" && typeof (err as HttpError).status === "number";

export function route<P extends Input = Record<never, never>, Q extends Input = Record<never, never>, B extends Input = never>(
  options: RouteOptions<P, Q, B>, handler: (context: RouteContext<InputOf<P>, InputOf<Q>, [B] extends [never] ? undefined : InputOf<B>>) => unknown): Handler {
  const schemaOf = (input: Input | undefined): JsonSchema | undefined => (!input ? undefined : isStandard(input) ? {} : asField(input).schema);
  const run: Handler = async context => {
    try {
      const issues: Issue[] = [];
      const read = async (input: Input | undefined, value: unknown, fromText: boolean, place: string): Promise<unknown> => {
        if (!input) return undefined;
        const result = await validate(input, value, fromText);
        issues.push(...result.issues.map(i => ({ path: [place, i.path].filter(Boolean).join("."), message: i.message })));
        return result.value;
      };
      const params = options.params ? await read(options.params, { ...context.params }, true, "params") : context.params;
      const query = options.query ? await read(options.query, collect(new URL(context.request.url).searchParams), true, "query") : {};
      let body: unknown;
      if (options.body) {
        const given = await readBody(context.request);
        body = await read(options.body, given.value, given.fromText, "body");
      }
      if (issues.length) {
        const [first] = issues;
        throw new HttpError(400, `${first.path.replace(/^(body|query|params)\.(?=.)/, "")} ${first.message}`, { details: { issues } });
      }
      const result = await handler({ ...context, params, query, body } as never);
      if (result instanceof Response) return result;
      return result === undefined ? new Response(null, { status: 204 }) : Response.json(result);
    } catch (err) {
      if (isHttpError(err)) return errorResponse(err);
      throw err;
    }
  };
  const { summary, description, tags } = options;
  const described: RouteDescription = { summary, description, tags, params: schemaOf(options.params), query: schemaOf(options.query), body: schemaOf(options.body), returns: schemaOf(options.returns) };
  if (!options.hidden) Object.defineProperty(run, DESCRIPTION, { value: described });
  return run;
}

export interface CorsOptions {
  origin: "*" | string | string[] | ((origin: string) => boolean);
  methods?: string[];
  headers?: string[];
  expose?: string[];
  credentials?: boolean;
  maxAge?: number;
}

export function cors(options: CorsOptions): Handler {
  const { origin, methods = ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE"], headers, expose, credentials = false, maxAge = 600 } = options;
  if (origin === "*" && credentials) throw new TypeError('cors: "credentials" needs a list of origins, browsers refuse it together with "*"');
  const listed = typeof origin === "string" ? [origin] : origin;
  const accepts = (from: string): boolean => origin === "*" || (typeof listed === "function" ? listed(from) : listed.includes(from));
  return async ({ request, next }) => {
    const from = request.headers.get("origin");
    const preflight = request.method === "OPTIONS" && request.headers.has("access-control-request-method");
    const allowed = !!from && accepts(from);
    const response = preflight ? new Response(null, { status: 204 }) : await next();
    const out = new Response(response.body, response);
    if (origin !== "*") out.headers.append("vary", "Origin");
    if (!allowed) return out;
    out.headers.set("access-control-allow-origin", origin === "*" ? "*" : from);
    if (credentials) out.headers.set("access-control-allow-credentials", "true");
    if (preflight) {
      out.headers.set("access-control-allow-methods", methods.join(", "));
      const wanted = headers?.join(", ") ?? request.headers.get("access-control-request-headers");
      if (wanted) out.headers.set("access-control-allow-headers", wanted);
      if (!headers) out.headers.append("vary", "Access-Control-Request-Headers");
      out.headers.set("access-control-max-age", String(maxAge));
    } else if (expose?.length) out.headers.set("access-control-expose-headers", expose.join(", "));
    return out;
  };
}
