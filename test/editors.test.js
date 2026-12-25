"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { vscode, VSCODE } = require("../scripts/editors");
const { KEYWORDS, METADATA } = require("../dist/tools/words");
const { checkProject } = require("../dist/project/build");
const { project } = require("./helpers");

const extension = path.join(__dirname, "../vscode-sinth");
const read = file => fs.readFileSync(path.join(extension, file), "utf-8");

test("the VS Code extension knows the words, elements and components of this version", () => {
  assert.equal(fs.readFileSync(VSCODE, "utf-8").replace(/\r\n/g, "\n"), vscode(), "run: node scripts/editors.js");
});

test("the VS Code grammar has a rule for every keyword and metadata key", () => {
  const grammar = read("syntaxes/sinth.tmLanguage.json");
  for (const word of [...Object.keys(KEYWORDS), ...Object.keys(METADATA).filter(key => !/^(og|twitter)/.test(key))]) {
    assert.match(grammar, new RegExp(`(?:[|(]|\\\\b)${word}(?:[|)]|\\\\)`), word);
  }
});

test("the VS Code snippets for markup compile", () => {
  const snippets = JSON.parse(read("snippets/sinth.json"));
  const text = name => snippets[name].body.join("\n").replace(/\$\{\d+:((?:\\.|[^}\\])*)\}/g, "$1").replace(/\\([}$])/g, "$1").replace(/\$\{?\d\}?/g, "");
  const check = source => checkProject(project({ "pages/index.sinth": source })).errors.map(e => e.message);
  assert.deepEqual(check(`function load() -> any { return [] }\nMain {\n${text("Await")}\n}\n`), []);
  assert.deepEqual(check(`var str status = "open"\nMain {\n${text("Match").replace(/else => $/m, "else => \"Closed\"")}\n}\n`), []);
  assert.deepEqual(check(`${text("Type")}\nMain { "x" }\n`), []);
  assert.deepEqual(check(`var bool open = false\nMain {\n${text("If with transition").replace("{", "{ \"x\"")}\n}\n`), []);
});
