"use strict";
const fs = require("fs");
const os = require("os");
const path = require("path");
const esbuild = require("esbuild");
const { compileFiles } = require("../dist/index");
const { commands } = require("../dist/cli/index");
const { parseSinth } = require("../dist/compiler/parser");
const { loadConfig } = require("../dist/project/config");
const { checkProject } = require("../dist/project/build");
const { Project } = require("../dist/project/project");
const { suggest } = require("../dist/compiler/diagnostics");

const ROOT = path.join(__dirname, "..");
const DOCS = path.join(ROOT, "docs");
const ALIASES = { init: "create", start: "dev", format: "fmt" };
const SERVER_TYPES = fs.readFileSync(path.join(ROOT, "dist/server/index.d.ts"), "utf-8");
const library = name => fs.readFileSync(path.join(ROOT, "lib", name, "index.sinth"), "utf-8");
const builtins = { "sinth:ui": library("ui"), "sinth:data": library("data") };
const CONFIG = Object.keys(JSON.parse(fs.readFileSync(path.join(ROOT, "schema/sinth.config.schema.json"), "utf-8")).properties);
const ENTRY = { slug: "a", title: "A", summary: "S", text: "T", body: "B", html: "<p>H</p>", name: "N", id: 1, price: 1, lang: "en", page: "intro" };

const slug = heading => heading.toLowerCase().replace(/\[([^\]]+)\]\([^)]+\)/g, "$1").replace(/[`*_~]/g, "").replace(/[^\w\s-]/g, "").trim().replace(/\s+/g, "-").replace(/-+/g, "-").replace(/^-|-$/g, "");
const problems = [];
const counts = { examples: 0, live: 0, commands: 0, links: 0, configs: 0, modules: 0 };

const pages = new Map(fs.readdirSync(DOCS, { withFileTypes: true }).filter(d => d.isDirectory()).flatMap(d => fs.readdirSync(path.join(DOCS, d.name)).filter(f => f.endsWith(".md")).map(f => `${d.name}/${f}`))
  .map(file => [file, fs.readFileSync(path.join(DOCS, file), "utf-8").replace(/\r\n/g, "\n")]));
const extras = new Map(["README.md", ...["SKILL.md", ...fs.readdirSync(path.join(ROOT, "skills/sinth/references")).map(f => `references/${f}`)].map(f => `skills/sinth/${f}`)]
  .map(file => [file, fs.readFileSync(path.join(ROOT, file), "utf-8").replace(/\r\n/g, "\n")]));
const lineOf = (text, at) => text.slice(0, at).split("\n").length;

function usedAttributes(source, component) {
  const names = new Set();
  const slots = new Set();
  const visit = node => {
    if (!node || typeof node !== "object") return;
    if (Array.isArray(node)) return node.forEach(visit);
    if (node.name === component && Array.isArray(node.attrs)) for (const a of node.attrs) if (!/^(class|style|id|key)$/.test(a.name)) names.add(a.name);
    for (const [key, value] of Object.entries(node)) if (key !== "loc") visit(value);
  };
  visit(parseSinth(source, "example.sinth"));
  return { names: [...names], slots };
}

const stubComponent = (source, name) => `component ${name}(${usedAttributes(source, name).names.map(a => (/^on[A-Z]/.test(a) ? `fn ${a} = null` : `any ${a} = null`)).join(", ")}) { Div { $slot } }`;

function stubModule(sources, target) {
  const importer = sources.find(s => s.includes(target)) ?? "";
  const statement = new RegExp(`import\\s+(?:lazy\\s+)?(?:\\{([^}]*)\\}|(\\w+)|\\* as (\\w+))\\s+from\\s+"${target.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`).exec(importer);
  const names = statement?.[1]?.split(",").map(n => n.trim().split(/\s+as\s+/)) ?? (statement?.[2] ? [[statement[2]]] : []);
  return names.map(([name, alias]) => (/^[A-Z]/.test(name) ? stubComponent(importer, alias ?? name).replace(alias ?? name, name) : `var any ${name} = null`)).join("\n") || "component Part() { Div }";
}

function check(files) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "sinth-docs-")));
  try {
    for (const [name, text] of files) {
      const file = path.join(root, name);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, text);
    }
    const { config } = loadConfig(root, "production");
    return { root, errors: checkProject(new Project(root, config, false)).errors };
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
}

function complete(files, main) {
  const expected = new Set();
  const lines = files.get(main).split("\n");
  lines.forEach((line, i) => { if (/-- error\b/.test(line)) expected.add(i); });
  const offsets = new Map();
  for (let round = 0; round < 60; round++) {
    const { root, errors } = check(files);
    const error = errors[0];
    if (!error) return expected.size ? `The line marked '-- error' compiles: ${lines[[...expected][0]]}` : undefined;
    const file = error.loc?.file ? path.relative(root, path.resolve(root, error.loc.file)).replace(/\\/g, "/") : main;
    const text = files.get(file) ?? files.get(main);
    const at = (error.loc?.line ?? 1) - 1;
    const line = text.split("\n")[at] ?? "";
    if (file === main && /-- error\b/.test(line)) {
      const own = at - (offsets.get(main) ?? 0);
      expected.delete(own);
      files.set(main, text.split("\n").map((l, i) => (i === at ? "" : l)).join("\n"));
      continue;
    }
    const add = declaration => {
      files.set(file, `${declaration}\n${text}`);
      offsets.set(file, (offsets.get(file) ?? 0) + 1);
    };
    const [, name] = /'([^']+)'/.exec(error.message) ?? [];
    if (error.code === "E0302" && /^Unknown name/.test(error.message) && /^[\w-]+$/.test(name)) {
      add(`var any ${name} = null`);
      continue;
    }
    if (error.code === "E0301" && !/Did you mean/.test(error.hint ?? "")) {
      add(stubComponent(text, name));
      continue;
    }
    if (error.code === "E0601" && name) {
      const [target] = name.split("?");
      const place = path.posix.join(target.startsWith("/") ? "" : path.posix.dirname(file), target).replace(/^(\.\.\/)+/, "");
      const picked = [...text.matchAll(/import \{([^}]*)\} from "([^"]+\.json)"/g)].filter(m => m[2] === name).flatMap(m => m[1].split(",").map(n => n.trim().split(/\s+as\s+/)[0]));
      const contents = /\.json$/.test(place) ? JSON.stringify(picked.length ? Object.fromEntries(picked.map(n => [n, [ENTRY]])) : [ENTRY]) : /\.(ts|js|mjs)$/.test(place) ? (name.includes("?build") ? `export default () => (${JSON.stringify([ENTRY])});` : [...text.matchAll(/import \{([^}]*)\} from/g)].flatMap(m => m[1].split(",")).map(n => `export const ${n.trim().split(/\s+as\s+/)[0]} = () => null;`).join("\n")) : /\.(scss|css|txt)$/.test(place) ? "" : stubModule([...files.values()], name);
      files.set(/\.\w+$/.test(place) ? place : `${place}.sinth`, contents);
      continue;
    }
    const missing = /Cannot find package '([^']+)'/.exec(error.message)?.[1];
    if (missing) {
      const names = [...files.values()].flatMap(source => [...source.matchAll(new RegExp(`import \\{([^}]*)\\} from "${missing}"`, "g"))]).flatMap(m => m[1].split(",")).map(n => n.trim());
      files.set(`node_modules/${missing}/package.json`, JSON.stringify({ name: missing, main: "index.js" }));
      files.set(`node_modules/${missing}/index.js`, names.map(n => `exports.${n} = () => "";`).join("\n"));
      files.set("content/posts/a.md", "text");
      continue;
    }
    if (error.code === "E0607" && name) {
      files.set(".env", `${files.get(".env") ?? ""}${name}=value\n`);
      continue;
    }
    return `${error.code}: ${error.message}\n    ${line.trim()}${error.hint ? `\n    ${error.hint}` : ""}`;
  }
  return "Too many unknown names";
}

function examples(file, text) {
  const blocks = [...text.matchAll(/```sinth( live| fragment)?\n([\s\S]*?)```/g)].map(m => ({ mode: m[1]?.trim(), source: m[2], line: lineOf(text, m.index), name: /^-- ([\w./[\]-]+\.sinth)\s*\n/.exec(m[2])?.[1] }));
  for (const block of blocks) {
    if (block.mode === "fragment") continue;
    counts.examples++;
    if (block.mode === "live") {
      counts.live++;
      try {
        compileFiles({ "/pages/index.sinth": block.source }, { builtins });
      } catch (err) {
        problems.push(`${file}:${block.line} ${err.code ?? ""} ${err.message}`);
        continue;
      }
    }
    const main = block.name ?? "pages/index.sinth";
    const files = new Map(blocks.filter(b => b.name && b.name !== main).map(b => [b.name, b.source]));
    files.set(main, block.source.replace(/\{ \.\.\. \}/g, "{ }"));
    for (const m of text.matchAll(/```(?:ts|js|json)\n\/\/ ([\w./[\]-]+)\n([\s\S]*?)```/g)) if (/^(content|lib|data|pages)\//.test(m[1]) && !files.has(m[1])) files.set(m[1], m[2]);
    const problem = complete(files, main);
    if (problem) problems.push(`${file}:${block.line} ${problem}`);
  }
}

function commandLines(file, text) {
  const spans = [...text.matchAll(/```(?:bash|powershell|sh|yaml|)\n([\s\S]*?)```/g), ...text.matchAll(/(?<!`)`([^`\n]+)`(?!`)/g)];
  for (const span of spans) {
    for (const m of span[1].matchAll(/(?:^|\n|npx |&& |run: |\s{2,}|^\$ )(?:@yannosay\/)?sinth ([a-z][a-z-]*)([^\n#|&]*)/g)) {
      const name = ALIASES[m[1]] ?? m[1];
      if (["version", "help"].includes(name)) continue;
      counts.commands++;
      const place = `${file}:${lineOf(text, span.index)}`;
      if (!commands[name]) {
        problems.push(`${place} There is no command 'sinth ${name}'${suggest(name, Object.keys(commands)) ? `, but 'sinth ${suggest(name, Object.keys(commands))}'` : ""}`);
        continue;
      }
      if (commands[name].passThrough) continue;
      for (const [, flag] of m[2].matchAll(/(?<=[\s[])--([a-z][a-z-]*)/g)) {
        const known = commands[name].flags;
        if (!(flag in known) && !(flag.replace(/^no-/, "") in known) && flag !== "help" && flag !== "root") problems.push(`${place} 'sinth ${name}' has no flag --${flag}`);
      }
    }
  }
}

function links(file, text) {
  const plain = text.replace(/```[\s\S]*?```/g, block => block.replace(/[^\n]/g, " "));
  for (const m of plain.matchAll(/\]\(([^)\s]+)\)/g)) {
    if (/^[a-z]+:/.test(m[1])) continue;
    counts.links++;
    const [target, anchor] = m[1].split("#");
    const to = target ? path.posix.normalize(path.posix.join(path.posix.dirname(file), target)) : file;
    const page = pages.get(to) ?? extras.get(to);
    const place = `${file}:${lineOf(text, m.index)}`;
    if (page === undefined) {
      if (!fs.existsSync(path.join(pages.has(file) ? DOCS : ROOT, to))) problems.push(`${place} The link ${m[1]} leads nowhere`);
      continue;
    }
    if (anchor && ![...page.matchAll(/^#{1,6} (.+)$/gm)].some(h => slug(h[1]) === anchor)) problems.push(`${place} The heading #${anchor} does not exist in ${to}`);
  }
}

function configs(file, text) {
  for (const m of text.matchAll(/```json\n([\s\S]*?)```/g)) {
    let value;
    try {
      value = JSON.parse(m[1]);
    } catch (err) {
      problems.push(`${file}:${lineOf(text, m.index)} ${err.message}`);
      continue;
    }
    const keys = Object.keys(value);
    if (!keys.length || !keys.every(k => CONFIG.includes(k)) || /^\{ "version"|"name"/.test(m[1])) continue;
    counts.configs++;
    const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "sinth-docs-")));
    try {
      if (value.srcDir) fs.mkdirSync(path.join(root, value.srcDir));
      fs.writeFileSync(path.join(root, "sinth.config.json"), m[1].replace('"…"', `"${"a".repeat(32)}"`));
      const { warnings } = loadConfig(root, "production");
      for (const w of warnings) problems.push(`${file}:${lineOf(text, m.index)} ${w}`);
    } catch (err) {
      problems.push(`${file}:${lineOf(text, m.index)} ${err.message}`);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  }
}

function modules(file, text) {
  for (const m of text.matchAll(/```(ts|js)\n([\s\S]*?)```/g)) {
    counts.modules++;
    const place = `${file}:${lineOf(text, m.index)}`;
    try {
      esbuild.transformSync(m[2], { loader: m[1] });
    } catch (err) {
      problems.push(`${place} ${err.errors?.[0]?.text ?? err.message}`);
    }
    for (const found of m[2].matchAll(/import (?:type )?\{([^}]*)\} from "@yannosay\/sinth\/server"/g)) {
      for (const name of found[1].split(",").map(n => n.trim().replace(/^type /, "").split(" as ")[0])) {
        const all = [SERVER_TYPES, ...["api", "live", "rate-limit", "session", "page-route"].map(f => fs.readFileSync(path.join(ROOT, "dist/server", `${f}.d.ts`), "utf-8"))].join("\n");
        if (!new RegExp(`\\b${name}\\b`).test(all)) problems.push(`${place} '${name}' is not in @yannosay/sinth/server`);
      }
    }
  }
}

const only = process.argv[2];
for (const [file, text] of [...pages, ...extras]) {
  if (only && !file.includes(only)) continue;
  examples(file, text);
  commandLines(file, text);
  links(file, text);
  configs(file, text);
  modules(file, text);
}
for (const p of problems) console.error(`${p}\n`);
console.log(`${counts.examples} examples (${counts.live} to try), ${counts.commands} commands, ${counts.links} links, ${counts.configs} configurations and ${counts.modules} server modules checked: ${problems.length ? `${problems.length} problems` : "all correct"}`);
process.exit(problems.length ? 1 : 0);
