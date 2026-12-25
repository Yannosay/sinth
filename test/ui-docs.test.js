"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { compileFiles } = require("../dist/index");

const read = file => fs.readFileSync(path.join(__dirname, "..", file), "utf-8").replace(/\r/g, "");
const LIBRARY = read("lib/ui/index.sinth");
const PAGES = ["docs/components/sinth-ui.md", "skills/sinth/references/ui.md"];
const INTERNAL = ["ToneIcon", "CloseButton", "FieldNote"];
const components = [...LIBRARY.matchAll(/^component (\w+)\(([^\n]*)\) \{/gm)].filter(m => !INTERNAL.includes(m[1]))
  .map(([, name, list]) => ({ name, params: [...list.matchAll(/(?:^|, )(?:bind |\w+(?:\[\])?\?? )(\w+)/g)].map(m => m[1]) }));

test("the documentation of sinth:ui names every component and parameter", () => {
  assert.ok(components.length > 25);
  for (const page of PAGES) {
    const rows = read(page).split("\n").filter(line => line.startsWith("|"));
    for (const { name, params } of components) {
      const row = rows.find(line => new RegExp(`^\\| \`${name}\``).test(line)) ?? rows.find(line => line.includes(`${name}(`));
      assert.ok(row, `${name} in ${page}`);
      for (const param of params) assert.match(row, new RegExp(`\\b${param}\\b`), `${param} of ${name} in ${page}`);
    }
  }
  assert.match(read(PAGES[0]), new RegExp(`${components.length} components and the functions`));
  assert.match(read(PAGES[0]), new RegExp(`all ${components.length} components`));
});

test("every example of the sinth:ui guide compiles", () => {
  const examples = [...read(PAGES[0]).matchAll(/```sinth[^\n]*\n([\s\S]*?)```/g)];
  assert.ok(examples.length >= 4);
  for (const [, source] of examples) assert.deepEqual(compileFiles({ "/pages/index.sinth": source }, { builtins: { "sinth:ui": LIBRARY } }).warnings, []);
});
