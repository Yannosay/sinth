"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { project } = require("./helpers");
const { buildProject, checkProject } = require("../dist/project/build");
const fs = require("node:fs");
const path = require("node:path");
const esbuild = require("esbuild");
const cases = require("../website/samples/checks.json");

const pkg = (name, version, license) => ({
  [`node_modules/${name}/package.json`]: JSON.stringify({ name, version, license, type: "module", main: "index.js" }),
  [`node_modules/${name}/index.js`]: "export const draw = () => {};",
});

async function run(item, source) {
  const p = project({ "sinth.config.json": JSON.stringify(item.config), "pages/index.sinth": source, ...pkg("gpl-chart", "2.1.0", "GPL-3.0-only"), ...pkg("mit-chart", "1.0.0", "MIT") });
  const { errors, warnings } = checkProject(p);
  if (errors.length || item.command === "sinth check") return { error: errors[0]?.diagnostic, warnings };
  return buildProject(p, { write: false }).then(out => ({ warnings: out.warnings }), err => ({ error: err.diagnostic, warnings: [] }));
}

test("the mistakes shown on the website produce exactly the errors shown there", async () => {
  for (const item of cases) {
    const { error } = await run(item, item.source);
    assert.deepEqual([error?.code, error?.message, error?.hint], [item.code, item.message, item.hint], item.id);
    if (error.loc && item.command === "sinth check") assert.equal(error.loc.line, item.line, item.id);
    const lines = item.source.split("\n");
    lines[item.line - 1] = item.fix;
    const fixed = await run(item, lines.join("\n"));
    assert.equal(fixed.error, undefined, item.id);
    assert.deepEqual(fixed.warnings, [], item.id);
  }
});

test("embed options accept only known values, and the embed script passes all of them", () => {
  const website = path.join(__dirname, "../website");
  const mod = { exports: {} };
  new Function("module", "exports", esbuild.transformSync(fs.readFileSync(path.join(website, "lib/embed.ts"), "utf-8"), { loader: "ts", format: "cjs" }).code)(mod, mod.exports);
  const { parseEmbedOptions, changedEmbedOptions, EMBED_DEFAULTS } = mod.exports;
  assert.deepEqual(parseEmbedOptions({}), EMBED_DEFAULTS);
  assert.deepEqual(parseEmbedOptions({ view: "x", theme: ["dark"], look: "constructor", accent: "red;}", title: 5, tabs: "nope", size: "900", bar: "maybe", readonly: null }), EMBED_DEFAULTS);
  const set = { view: "preview", theme: "auto", look: "facet", accent: "#0a7d5a", title: "demo.sinth", tabs: "console,preview", size: "16", bar: "false", readonly: "" };
  const options = parseEmbedOptions(set);
  assert.deepEqual(options, { ...set, tabs: ["preview", "console"], size: 16, bar: false, readonly: true });
  assert.deepEqual(parseEmbedOptions(Object.fromEntries(changedEmbedOptions(options))), options);
  const names = JSON.parse(/const OPTIONS = (\[[^\]]*\])/.exec(fs.readFileSync(path.join(website, "public/embed.js"), "utf-8"))[1]);
  assert.deepEqual(names.sort(), Object.keys(EMBED_DEFAULTS).sort());
});

test("the gallery shows every component of sinth:ui once", () => {
  const library = fs.readFileSync(path.join(__dirname, "../lib/ui/index.sinth"), "utf-8");
  const names = [...library.matchAll(/^component (\w+)\(/gm)].map(m => m[1]).sort();
  const gallery = fs.readFileSync(path.join(__dirname, "../website/components/GalleryExample.sinth"), "utf-8");
  assert.deepEqual([...gallery.matchAll(/^    "(\w+)" =>/gm)].map(m => m[1]).sort(), names);
  const listed = fs.readFileSync(path.join(__dirname, "../website/content/gallery.ts"), "utf-8");
  assert.deepEqual([...listed.matchAll(/^    (\w+): "/gm)].map(m => m[1]).sort(), names);
});

test("the website publishes every file of the skill", () => {
  const files = [];
  const walk = (dir, base) => { for (const e of fs.readdirSync(dir, { withFileTypes: true })) e.isDirectory() ? walk(path.join(dir, e.name), `${base}${e.name}/`) : files.push(base + e.name); };
  walk(path.join(__dirname, "../skills/sinth"), "");
  assert.ok(files.includes("SKILL.md"));
  const pages = path.join(__dirname, "../website/pages/skills/sinth");
  for (const file of files) assert.ok(fs.existsSync(path.join(pages, `${file}.ts`)), file);
});

test("the browser compiler adds the chosen look to sinth:ui only", async () => {
  const bundle = fs.readFileSync(path.join(__dirname, "../dist/browser/sinth.js")).toString("base64");
  const { compileFiles } = await import(`data:text/javascript;base64,${bundle}`);
  const css = (source, look) => compileFiles({ "/pages/index.sinth": source }, { look }).css;
  const page = 'import { Navbar } from "sinth:ui"\nNavbar(brand: "a") { "b" }';
  assert.match(css(page, "facet"), /backdrop-filter/);
  for (const look of ["plain", undefined, "toString"]) assert.doesNotMatch(css(page, look), /backdrop-filter/);
  assert.doesNotMatch(css('Main { "a" }', "facet"), /backdrop-filter/);
});

test("page styles name their own classes, so they cannot reach the header, the footer or an example", () => {
  const pages = path.join(__dirname, "..", "website", "pages");
  const files = fs.readdirSync(pages, { recursive: true }).map(String).filter(name => name.endsWith(".sinth"));
  assert.ok(files.length > 5);
  for (const file of files) {
    const [, style = ""] = fs.readFileSync(path.join(pages, file), "utf-8").split(/^style \{/m);
    assert.deepEqual([...style.matchAll(/^ {2}(?: {2})?([a-z][\w-]*)[^{\n]*\{/gm)].map(m => m[1]), [], file);
  }
});

test("the playground lets every loop report its rounds without changing what the code does", async () => {
  const { outputFiles } = await esbuild.build({ entryPoints: [path.join(__dirname, "..", "website", "lib", "loops.ts")], bundle: true, write: false, format: "cjs", platform: "node" });
  const mod = { exports: {} };
  new Function("module", "exports", "require", outputFiles[0].text)(mod, mod.exports, require);
  const code = 'let log = [];\nfor (let i = 0; i < 2; i++) for (const x of [1, 2]) log.push(i + ":" + x);\nlet n = 0;\ndo n++; while (n < 3);\nouter: while (true) { for (const k in { a: 1 }) { if (k) break outer; } }\nwhile (n-- > 0);\nreturn log.join() + "|" + n;';
  let rounds = 0;
  const wrapped = mod.exports.guardLoops(`export function f(){${code}}`).replace("export function f(){", "").slice(0, -1);
  assert.equal(new Function("__sinth_loop__", wrapped)(() => { rounds++; }), new Function(code)());
  assert.equal(rounds, 2 + 4 + 3 + 1 + 1 + 3);
});

test("the preview allows exactly the script it consists of", async () => {
  const { outputFiles } = await esbuild.build({ entryPoints: [path.join(__dirname, "..", "website", "lib", "preview.ts")], bundle: true, write: false, format: "cjs", platform: "node" });
  const mod = { exports: {} };
  new Function("module", "exports", outputFiles[0].text)(mod, mod.exports);
  const [, script] = /<script[^>]*>([\s\S]*?)<\/script>/.exec(mod.exports.previewDocument());
  const policy = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "website", "sinth.config.json"), "utf-8")).headers["/preview"]["Content-Security-Policy"];
  assert.ok(policy.includes(`script-src 'sha256-${require("node:crypto").createHash("sha256").update(script).digest("base64")}' `));
});
