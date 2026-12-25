"use strict";
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const FILE = path.join(ROOT, "stability/surface.json");
const LIBRARIES = ["ui", "data", "system", "test", "desktop"];

const sorted = object => Object.fromEntries(Object.entries(object).sort(([a], [b]) => (a < b ? -1 : 1)));
const named = (names, value) => sorted(Object.fromEntries([...names].map(name => [name, value(name)])));

const typeText = type => (type ? `${type.name ?? type.base}${"[]".repeat(type.array)}${type.nullable ? "?" : ""}` : "any");
const params = list => Object.fromEntries(list.map(p => [p.name, `${typeText(p.type)}${p.bindable ? " bind" : ""}${p.defaultValue || p.optional || p.rest ? "" : " required"}`]));

function libraries(root) {
  const { parseSinth } = require("../dist/compiler/parser");
  const { collectExports } = require("../dist/compiler/codegen");
  const out = {};
  for (const library of LIBRARIES) {
    const file = path.join(root, "lib", library, "index.sinth");
    if (!fs.existsSync(file)) continue;
    const { components, functions, vars, types } = collectExports(parseSinth(fs.readFileSync(file, "utf-8"), file));
    out[`sinth:${library}`] = {
      components: named(components.keys(), name => ({ params: params(components.get(name).params), slots: named(components.get(name).slots.keys(), slot => [...components.get(name).slots.get(slot)].sort()) })),
      functions: named(functions.keys(), name => params(functions.get(name).params)),
      values: named(vars.keys(), name => vars.get(name).kind),
      types: [...types.keys()].sort(),
    };
  }
  return out;
}

function options(schema, prefix = "") {
  const out = {};
  for (const [name, rule] of Object.entries(schema.properties ?? {})) {
    const key = prefix + name;
    out[key] = { accepts: rule.enum ?? rule.type ?? (rule.$ref || rule.oneOf ? "object" : "any"), ...(rule.default === undefined ? {} : { default: rule.default }) };
    Object.assign(out, options(rule, `${key}.`));
  }
  return out;
}

function current(root = ROOT) {
  const load = file => require(path.join(root, "dist", file));
  const { ELEMENTS, SPECIAL_ELEMENTS } = load("compiler/elements");
  const { commands } = load("cli/index");
  const words = fs.existsSync(path.join(root, "dist/tools/words.js")) ? load("tools/words") : undefined;
  const codes = fs.existsSync(path.join(root, "dist/tools/codes.js")) ? load("tools/codes") : undefined;
  const schema = JSON.parse(fs.readFileSync(path.join(root, "schema/sinth.config.schema.json"), "utf-8"));
  return {
    language: {
      elements: { ...named(Object.keys(ELEMENTS), name => ELEMENTS[name].tag), ...named(SPECIAL_ELEMENTS, () => "") },
      ...(words && { keywords: Object.keys(words.KEYWORDS).sort(), types: Object.keys(words.TYPES).sort(), metadata: Object.keys(words.METADATA).sort(), attributes: Object.keys(words.ATTRIBUTES).sort(), modifiers: Object.keys(words.MODIFIERS).sort() }),
    },
    libraries: libraries(root),
    config: sorted({ ...options(schema.definitions.options), ...options({ properties: { cloudflare: schema.properties.cloudflare } }) }),
    commands: named(Object.keys(commands ?? {}), name => Object.keys(commands[name].flags).sort()),
    packages: { "@yannosay/sinth": Object.keys(load("index")).sort(), "@yannosay/sinth/server": Object.keys(load("server/index")).sort() },
    ...(codes && { codes: [...Object.keys(codes.CODES), ...Object.keys(codes.ACCESSIBILITY)].sort() }),
  };
}

function broken(before, now, at = "") {
  if (Array.isArray(before) && Array.isArray(now)) return before.filter(name => !now.includes(name)).map(name => `${at}: '${name}' is gone`);
  if (before && now && typeof before === "object" && typeof now === "object") {
    const gone = Object.keys(before).flatMap(name => (name in now ? broken(before[name], now[name], at ? `${at} > ${name}` : name) : [`${at}: '${name}' is gone`]));
    const demanded = at.endsWith("params") || /> functions > \w+$/.test(at) ? Object.keys(now).filter(name => !(name in before) && String(now[name]).endsWith(" required")).map(name => `${at}: '${name}' is new and must be given`) : [];
    return [...gone, ...demanded];
  }
  if (before === now || before === `${now} required`) return [];
  return [`${at}: was ${JSON.stringify(before)}, is ${JSON.stringify(now)}`];
}

module.exports = { broken, current, recorded: () => JSON.parse(fs.readFileSync(FILE, "utf-8")) };

if (require.main === module) {
  const now = current();
  const problems = fs.existsSync(FILE) ? broken(module.exports.recorded(), now) : [];
  if (problems.length && !process.argv.includes("--new-major")) {
    console.error(`This would break projects that use Sinth:\n\n${problems.map(p => `  ${p}`).join("\n")}\n\nKeep the old form working, or record the change for the next major version with --new-major.`);
    process.exit(1);
  }
  fs.mkdirSync(path.dirname(FILE), { recursive: true });
  fs.writeFileSync(FILE, JSON.stringify(now, null, 2) + "\n");
  console.log(`Recorded the public interface in ${path.relative(process.cwd(), FILE)}`);
}
