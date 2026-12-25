"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { CODES, explain, guideOf } = require("../dist/tools/codes");
const { project } = require("./helpers");
const { checkProject } = require("../dist/project/build");

const SRC = path.join(__dirname, "../src");

function sources(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap(e => (e.isDirectory() ? sources(path.join(dir, e.name)) : e.name.endsWith(".ts") ? [path.join(dir, e.name)] : []));
}

test("every code of the compiler has an explanation, and every explanation a code", () => {
  const used = new Set();
  for (const file of sources(SRC)) {
    if (file.endsWith("codes.ts")) continue;
    for (const [, code] of fs.readFileSync(file, "utf8").matchAll(/["'`]([EW]\d{4})["'`]/g)) used.add(code);
  }
  assert.deepEqual([...used].filter(code => !explain(code)), [], "codes without an explanation");
  assert.deepEqual(Object.keys(CODES).filter(code => !used.has(code)), [], "explanations nobody uses");
  assert.equal(explain("W1501").meaning, explain("E1501").meaning);
  assert.equal(explain("E9999"), undefined);
  assert.equal(explain("toString"), undefined);
});

const CONTEXT = {
  E0302: { wrong: "Paragraph { total }" },
  E0313: { before: "function price(num amount, num tax = 0) -> num { return amount + tax }", around: code => `Paragraph { ${code} }` },
  E0317: { before: "component List(str[] items) { for item in items { $slot(item: item) } }\nconst str[] rows = [\"a\"]" },
  E0334: { before: "function save() { }" },
  E0340: { before: "var str name = \"\"" },
  E0351: { before: "function save() { }" },
  E0371: { before: "component Card(str title) { Div { title $slot } }" },
  E0372: { before: "function greeting() -> str { return \"Hi\" }" },
  E0103: { before: "var num count = 0", around: code => `Button(onClick: ${code}) { "a" }` },
  E0394: { before: "var str[] items = [\"a\"]" },
  E1501: { before: "" },
};

test("the examples of the explanations are right about right and wrong", () => {
  const codes = [...Object.keys(CODES), "W1501"].filter(code => explain(code).wrong);
  assert.ok(codes.length >= 15);
  const problems = [];
  for (const code of codes) {
    const { wrong, right } = explain(code);
    const context = CONTEXT[code] ?? {};
    const found = example => {
      const body = context.around ? context.around(example) : example;
      const imports = (body.match(/^import .*$/gm) ?? []).join("\n");
      const p = project({ "pages/index.sinth": `${imports}\ntitle = "x"\n${context.before ?? ""}\n${body.replace(/^import .*$/gm, "")}\n`, "public/team.jpg": "x" });
      const { errors, warnings } = checkProject(p);
      return [...errors.map(e => e.code), ...warnings.filter(w => w.severity === "warning").map(w => w.code)];
    };
    if (!code.startsWith("W15") && !found(wrong).includes(code)) problems.push(`${code} is not reported for: ${wrong} (got ${found(wrong).join(", ") || "nothing"})`);
    if (found(right).length) problems.push(`${code}, corrected, still reports ${found(right).join(", ")}: ${right}`);
  }
  assert.deepEqual(problems, []);
});

test("the error page of the docs lists the same codes, with links that exist", () => {
  const { page, PAGE } = require("../scripts/docs-codes");
  assert.equal(fs.readFileSync(PAGE, "utf-8").replace(/\r\n/g, "\n"), page(), "run: node scripts/docs-codes.js");
  for (const code of [...Object.keys(CODES), "W1503"]) assert.ok(fs.existsSync(path.join(__dirname, "../docs", `${guideOf(code)}.md`)), `${code}: ${guideOf(code)}`);
});
