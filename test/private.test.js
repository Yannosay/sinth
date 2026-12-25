"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const { project } = require("./helpers");
const { checkFile, checkProject } = require("../dist/project/build");

const LIB = `private var num secret = 1
private function hidden() -> num { return secret }
private async function later() { }
private type Shape { num a }
private const LIMIT = 3
private component Inner() { Small { "i" } }
function shown() -> num { return hidden() + LIMIT }
component Card() { Div { Inner() shown() } }
`;
const page = (imports, body) => project({ "lib/a.sinth": LIB, "pages/index.sinth": `${imports}\ntitle = "x"\nMain { ${body} }` });

test("private parts of a file work inside of it", () => {
  const { errors, warnings } = checkProject(page("import { Card, shown } from \"../lib/a.sinth\"", "Card() shown()"));
  assert.deepEqual([errors, warnings], [[], []]);
});

test("other files cannot use them", () => {
  for (const name of ["secret", "hidden", "later", "Shape", "LIMIT", "Inner"]) {
    const { errors } = checkProject(page(`import { ${name} } from "../lib/a.sinth"`, "\"a\""));
    assert.deepEqual(errors.map(e => [e.code, e.message]), [["E0602", `'${name}' is private to '../lib/a.sinth'`]], name);
  }
  const { errors } = checkProject(page("import * as A from \"../lib/a.sinth\"", "A.hidden()"));
  assert.equal(errors[0].code, "E0602");
});

test("private works in a program, and a mistake in a component file is reported where it is", () => {
  const check = (name, source) => {
    const p = project({ [name]: source });
    return checkFile(p, path.join(p.root, name)).map(d => [d.message, d.loc.line, d.loc.col]);
  };
  const helpers = "private function twice(num n) -> num { return n * 2 }\nprivate component Inner() { Small { \"i\" } }\n";
  assert.deepEqual(check("tool.sinth", `${helpers}private var num a = 1\na += twice(a)\nprint(a)\n`), []);
  assert.deepEqual(check("lib/card.sinth", `component Card(bool open = missing) { Div { "a" } }\n${helpers}`), [["Unknown name 'missing'", 1, 28]]);
});

test("private stays usable as a name where it was one", () => {
  const { errors } = checkProject(project({ "pages/index.sinth": "title = \"x\"\nvar obj a = { private: 1 }\nMain { a.private }" }));
  assert.deepEqual(errors, []);
});

test("the libraries only offer what is documented", () => {
  const { errors } = checkProject(project({ "pages/index.sinth": "import { uiId } from \"sinth:ui\"\ntitle = \"x\"\nMain { uiId(\"a\") }" }));
  assert.match(errors[0].diagnostic.hint, /internal part of the library/);
});
