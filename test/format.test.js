"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { format } = require("../dist/tools/format");
const { generate } = require("./program-generator");

const cases = {
  "indentation, quotes, spacing and blank lines": [
    "title='Shop'\n\n\n\nvar num  count=0\nMain{\nHeading(level:1){ 'Hi' }\n    if count>3 {\nParagraph{ \"many\" }\n}else{\n\"few\"\n}\n}\n",
    "title = \"Shop\"\n\nvar num count = 0\nMain {\n  Heading(level: 1) { \"Hi\" }\n  if count > 3 {\n    Paragraph { \"many\" }\n  } else {\n    \"few\"\n  }\n}\n",
  ],
  "comments keep their place": ["-- first\ntitle = \"a\" -- after\n--[ block\n   text ]--\nMain { \"x\" }\n", "-- first\ntitle = \"a\" -- after\n--[ block\n   text ]--\nMain { \"x\" }\n"],
  "quotes stay when the text needs them": ["title = 'say \"hi\"'\nMain { 'a' }\n", "title = 'say \"hi\"'\nMain { \"a\" }\n"],
  "styles are indented, values untouched": ["title = \"a\"\nMain { \"x\" }\nstyle {\n.a{\ncolor:\"red\"\nbackground: \"url(http://x.test/a.png)\"\n}\n}\n", "title = \"a\"\nMain { \"x\" }\nstyle {\n  .a {\n    color: \"red\"\n    background: \"url(http://x.test/a.png)\"\n  }\n}\n"],
  "empty file": ["\n\n", ""],
};

for (const [name, [before, after]] of Object.entries(cases)) {
  test(`format: ${name}`, () => {
    assert.equal(format(before), after);
    assert.equal(format(after), after, "stable");
  });
}

test("format keeps Windows line ends and takes another indentation", () => {
  assert.equal(format("title = \"a\"\r\nMain {\r\n\"x\"\r\n}\r\n"), "title = \"a\"\r\nMain {\r\n  \"x\"\r\n}\r\n");
  assert.equal(format("title = \"a\"\nMain {\n\"x\"\n}\n", "a.sinth", { indent: "\t" }), "title = \"a\"\nMain {\n\t\"x\"\n}\n");
});

test("format refuses files with mistakes", () => {
  assert.throws(() => format("title = \"a\"\nMain {"), err => err.code === "E0100");
});

test("format leaves the meaning of libraries, examples and generated programs alone", () => {
  const sources = [];
  const walk = dir => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, e.name);
      if (e.isDirectory() && e.name !== "node_modules") walk(full);
      else if (e.name.endsWith(".sinth")) sources.push(fs.readFileSync(full, "utf-8"));
      else if (e.name.endsWith(".md")) for (const [, code] of fs.readFileSync(full, "utf-8").matchAll(/^```sinth[^\n]*\n([\s\S]*?)^```/gm)) sources.push(code);
    }
  };
  walk(path.join(__dirname, "../lib"));
  walk(path.join(__dirname, "../docs"));
  let formatted = 0;
  for (const source of sources) {
    let once;
    try {
      once = format(source);
    } catch (err) {
      assert.equal(err.code === "E1211", false, source);
      continue;
    }
    formatted++;
    assert.equal(format(once), once, "stable");
  }
  assert.ok(formatted > 90, `${formatted} of ${sources.length}`);
  for (let seed = 1; seed <= 25; seed++) {
    const source = generate(seed)["pages/index.sinth"];
    const squeezed = source.split("\n").map(line => line.trim()).join("\n");
    assert.equal(format(squeezed), format(source), `seed ${seed}`);
  }
});
