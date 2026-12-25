import { SinthFile, TypeDecl, TypeField, TypeRef } from "./ast";
import { Loc, SinthError, suggest } from "./diagnostics";

const definitions = new WeakMap<TypeRef, TypeDecl>();

export interface TypeSource {
  named: { name: string; alias: string }[];
  namespace?: string;
  all: boolean;
  types: ReadonlyMap<string, TypeDecl>;
}

export function definition(type: TypeRef | undefined): TypeDecl | undefined {
  return type && definitions.get(type);
}

export function typeName(t: TypeRef): string {
  return (t.name ?? t.base) + "[]".repeat(t.array) + (t.nullable ? "?" : "");
}

export function plainTypeName(t: TypeRef): string {
  return t.base + "[]".repeat(t.array) + (t.nullable ? "?" : "");
}

function changed(type: TypeRef, change: Partial<TypeRef>): TypeRef {
  const out = { ...type, ...change };
  const decl = definitions.get(type);
  if (decl) definitions.set(out, decl);
  return out;
}

export function itemType(type: TypeRef): TypeRef {
  return changed(type, { array: type.array - 1, nullable: false });
}

export function listType(type: TypeRef): TypeRef {
  return changed(type, { array: type.array + 1, nullable: false });
}

export function maybe(type: TypeRef): TypeRef {
  return type.nullable ? type : changed(type, { nullable: true });
}

export function present(type: TypeRef): TypeRef {
  return type.nullable ? changed(type, { nullable: false }) : type;
}

export function fieldOf(type: TypeRef | undefined, name: string): TypeField | undefined {
  return type?.array ? undefined : definition(type)?.fields?.find(f => f.name === name);
}

export function linkTypes(file: SinthFile, sources: TypeSource[]): void {
  const known = new Map<string, TypeDecl>();
  for (const s of sources) {
    if (s.all) for (const [name, decl] of s.types) known.set(name, decl);
    if (s.namespace) for (const [name, decl] of s.types) known.set(`${s.namespace}.${name}`, decl);
    for (const { name, alias } of s.named) {
      const decl = s.types.get(name);
      if (decl) known.set(alias, decl);
    }
  }
  const own = new Set<string>();
  for (const decl of file.types) {
    if (own.has(decl.name)) throw new SinthError("E0202", `Type '${decl.name}' is already declared in this file`, decl.loc);
    own.add(decl.name);
    known.set(decl.name, decl);
  }
  for (const { ref, loc } of file.typeRefs) {
    const decl = known.get(ref.name as string);
    if (!decl) {
      const close = suggest(ref.name as string, [...known.keys()]);
      throw new SinthError("E0201", `Unknown type '${ref.name}'`, loc, close ? `Did you mean '${close}'?` : `Declare it with: type ${ref.name} { str name }, or import it from the .sinth file that declares it`);
    }
    definitions.set(ref, decl);
    ref.base = decl.fields ? "obj" : typeof decl.values?.[0] === "number" ? "num" : "str";
  }
  for (const decl of file.types) rejectEndless(decl, decl, new Set(), decl.loc);
}

function rejectEndless(decl: TypeDecl, start: TypeDecl, seen: Set<TypeDecl>, loc: Loc): void {
  if (seen.has(decl)) return;
  seen.add(decl);
  for (const f of decl.fields ?? []) {
    const next = f.type.array || f.type.nullable ? undefined : definition(f.type);
    if (!next) continue;
    if (next === start) throw new SinthError("E0203", `Type '${start.name}' contains itself without end`, loc, `Make the field optional (${typeName(f.type)}? ${f.name}) or a list (${typeName(f.type)}[] ${f.name})`);
    rejectEndless(next, start, seen, loc);
  }
}

export function startValue(t: TypeRef | undefined): unknown {
  if (!t || t.nullable) return null;
  if (t.array) return [];
  const decl = definition(t);
  if (decl?.fields) return Object.fromEntries(decl.fields.map(f => [f.name, startValue(f.type)]));
  if (decl?.values) return decl.values[0];
  if (t.base === "str") return "";
  if (t.base === "num" || t.base === "int") return 0;
  return t.base === "bool" ? false : null;
}

export function misfit(value: unknown, type: TypeRef, at = ""): string | undefined {
  const where = at || "The value";
  const kind = value === null || value === undefined ? "missing" : Array.isArray(value) ? "a list" : typeof value === "string" ? "text" : typeof value === "object" ? "an object" : `a ${typeof value}`;
  if (value === null || value === undefined) return type.nullable || type.base === "any" ? undefined : `${where} is missing, expected ${typeName(type)}`;
  if (type.array) {
    if (!Array.isArray(value)) return `${where} is ${kind}, expected ${typeName(type)}`;
    for (const [i, item] of value.entries()) {
      const problem = misfit(item, itemType(type), `${at}[${i}]`);
      if (problem) return problem;
    }
    return undefined;
  }
  const decl = definition(type);
  if (decl?.values) return decl.values.includes(value as string | number) ? undefined : `${where} is ${JSON.stringify(value)}, expected ${decl.values.map(v => JSON.stringify(v)).join(" or ")}`;
  const expected = { str: "string", num: "number", int: "number", bool: "boolean", obj: "object" }[type.base as string];
  if (expected && (typeof value !== expected || Array.isArray(value) || (type.base === "int" && !Number.isInteger(value)))) return `${where} is ${kind}, expected ${typeName(type)}`;
  for (const f of decl?.fields ?? []) {
    const problem = misfit((value as Record<string, unknown>)[f.name], f.type, at ? `${at}.${f.name}` : f.name);
    if (problem) return problem;
  }
  return undefined;
}

export function fits(target: TypeRef, actual: TypeRef, same: (a: TypeRef, b: TypeRef) => boolean): boolean {
  const to = definition(target);
  const from = definition(actual);
  if (!to || !from || to === from || target.array !== actual.array) return true;
  if (to.values && from.values) return from.values.every(v => to.values?.includes(v));
  if (!to.fields || !from.fields) return true;
  return to.fields.every(f => {
    const given = from.fields?.find(g => g.name === f.name);
    return given ? same(f.type, given.type) : f.type.nullable;
  });
}
