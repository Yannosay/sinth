"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const { project } = require("./helpers");
const { buildProject, checkProject } = require("../dist/project/build");

const BIN = path.join(__dirname, "..", "bin", "sinth.js");

function folder(files) {
  const { root } = project(files);
  return root;
}

function sinth(cwd, args, input) {
  const r = spawnSync(process.execPath, [BIN, ...args], { cwd, input, encoding: "utf-8", env: { ...process.env, NO_COLOR: "1" } });
  return { code: r.status, out: r.stdout, err: r.stderr };
}

test("a program runs with imports, types, arguments and top-level await", () => {
  const root = folder({
    "shapes.sinth": 'type Shape { str kind  num size }\nfunction area(Shape s) -> num { return s.size * s.size }\n',
    "main.sinth": `import { area, Shape } from "./shapes.sinth"
import { writeText, readText, writeJson, readJson, list, exists, remove, run } from "sinth:system"
var num total = 0
computed num double = total * 2
for n in [1, 2, 3] { total += n }
function add(num n) { total += n }
add(4)
print(total, double, args.join("+"))
const Shape s = { kind: "square", size: 3 }
print(area(s), await Promise.resolve("later"))
writeText("out/deep/a.txt", "text")
writeJson("out/b.json", { ok: true })
print(readText("out/deep/a.txt"), readJson("out/b.json").ok, list("out", true).join())
remove("out")
print(exists("out"), run("node", ["-p", "6 * 7"]).out.trim())
`,
  });
  const r = sinth(root, ["run", "main.sinth", "a", "--flag"]);
  assert.equal(r.err, "");
  assert.equal(r.out, "10 20 a+--flag\n9 later\ntext true b.json,deep/a.txt\nfalse 42\n");
  assert.equal(r.code, 0);
});

test("a failing program names the Sinth line and ends with its exit code", () => {
  const root = folder({ "a.sinth": 'const n = 1\n\nfunction fail() {\n  throw new Error("boom")\n}\nfail()\n', "b.sinth": 'import { exit } from "sinth:system"\nexit(7)\n' });
  const r = sinth(root, ["run", "a.sinth"]);
  assert.equal(r.code, 1);
  assert.match(r.err, /Error: boom/);
  assert.match(r.err, /a\.sinth:4/);
  assert.equal(sinth(root, ["run", "b.sinth"]).code, 7);
});

test("programs come from --eval and standard input, and markup is refused", () => {
  const root = folder({ "page.sinth": 'Paragraph { "x" }\n' });
  assert.equal(sinth(root, ["run", "--eval", "print(1 + 1)"]).out, "2\n");
  assert.equal(sinth(root, ["run", "-", "x"], "print(args)").out, "[ 'x' ]\n");
  const refused = sinth(root, ["run", "page.sinth"]);
  assert.equal(refused.code, 1);
  assert.match(refused.err, /E0100.*is markup/);
  assert.match(sinth(root, ["run", "missing.sinth"]).err, /E1210.*File not found/);
});

test("a compiled program runs with node alone", () => {
  const root = folder({ "tool.sinth": 'import { env } from "sinth:system"\nprint("hi", args, env("NOPE", "none"))\n' });
  assert.equal(sinth(root, ["compile", "tool.sinth", "--out", "bin/tool.mjs"]).code, 0);
  const r = spawnSync(process.execPath, [path.join(root, "bin/tool.mjs"), "z"], { encoding: "utf-8" });
  assert.equal(r.stdout, "hi [ 'z' ] none\n");
});

test("the prompt keeps variables, functions, types and imports between lines", () => {
  const root = folder({});
  const lines = [
    "type P { str name }", 'const P[] all = [{ name: "Ada" }]', "all.map(p => p.name)", "var num n = 1", "function inc() {", "  n += 1", "  return n", "}", "inc()", "n",
    "computed num twice = n * 2", "n = 10", "twice", 'import { exists } from "sinth:system"', 'exists("nothing")', 'var n = "again"', "n", "nope", "all[0].nam", "await Promise.resolve(3)", 'throw new Error("x")', "4",
  ];
  const r = sinth(root, ["repl"], lines.join("\n") + "\n");
  assert.equal(r.out, "[ 'Ada' ]\n2\n2\n10\n20\nfalse\n'again'\n3\n4\n");
  assert.match(r.err, /E0302.*'nope'/);
  assert.match(r.err, /E0405.*'nam'/);
  assert.match(r.err, /Error: x/);
});

test("sinth test reports passed, failed, skipped and broken files", () => {
  const root = folder({
    "Counter.sinth": "component Counter(num start = 0) {\n  var num n = start\n  Button(onClick: n += 1) { f\"Clicked {n}\" }\n}\n",
    "good.test.sinth": `import { test, group, expect, render, beforeEach, spy, skip } from "sinth:test"
import { Counter } from "./Counter.sinth"
var num setups = 0
beforeEach(() => { setups += 1 })
group("counter", () => {
  test("counts", async () => {
    const page = render(Counter, { start: 1 })
    await page.click("button")
    expect(page.text("button")).toBe("Clicked 2")
    expect(setups).toBe(1)
  })
})
test("matchers", async () => {
  const seen = spy()
  seen(1, 2)
  expect(seen.calls).toEqual([[1, 2]])
  expect("abc").not.toContain("z")
  expect(() => { throw new Error("bad thing") }).toThrow("bad")
  await expect(async () => { throw new Error("late") }).toThrow("late")
  expect(0.1 + 0.2).toBeCloseTo(0.3)
})
skip("later", () => {})
`,
    "sub/bad.test.sinth": 'import { test, expect } from "sinth:test"\ntest("wrong", () => {\n  expect(1 + 1).toBe(3)\n})\ntest("slow", async () => { await new Promise(done => {}) })\n',
    "broken.test.sinth": "print(nope)\n",
    "node_modules/x/skip.test.sinth": "print(nope)\n",
  });
  const r = sinth(root, ["test", "--json", "--timeout", "300"]);
  assert.equal(r.code, 1);
  const files = Object.fromEntries(JSON.parse(r.out).files.map(f => [f.file, f]));
  assert.deepEqual(Object.keys(files), ["broken.test.sinth", "good.test.sinth", "sub/bad.test.sinth"]);
  assert.equal(files["broken.test.sinth"].error.code, "E0302");
  assert.deepEqual(files["good.test.sinth"].tests.map(t => [t.name, t.status, t.message]), [["counter > counts", "passed", undefined], ["matchers", "passed", undefined], ["later", "skipped", undefined]]);
  const [wrong, slow] = files["sub/bad.test.sinth"].tests;
  assert.equal(wrong.message, "Expected 2 to be 3");
  assert.equal(wrong.at.line, 3);
  assert.match(slow.message, /within 300 ms/);
  const good = sinth(root, ["test", "good"]);
  assert.equal(good.code, 0);
  assert.match(good.out, /2 passed, 1 skipped/);
  assert.equal(sinth(root, ["test", "good", "--only", "nothing like it"]).code, 1);
});

test("pages refuse the libraries for programs", () => {
  const root = folder({ "pages/index.sinth": 'import { readText } from "sinth:system"\ntitle = "x"\nMain { "a" }\n' });
  assert.match(sinth(root, ["check"]).err, /E0615/);
});

test("source maps lead from the bundle to the Sinth line", () => {
  const { extractMap, mark } = require("../dist/compiler/source-map");
  const { js, map } = extractMap(`${mark({ file: "a", line: 3, col: 2 })}a();\nx${mark({ file: "a", line: 1, col: 1 })}b();`, "a.sinth", "src");
  assert.equal(js, "a();\nxb();");
  assert.equal(map.mappings, "AAEC;CAFD");
});

test("programs in a folder without pages are checked as programs and never built as pages", async () => {
  const root = project({
    "index.sinth": 'Main { for n in [1, 2] { n } }',
    "hello.sinth": 'const str name = args[0] ?? "world"\nprint("hi " + name)\n',
    "loop.sinth": "for i in [1, 2] { if i > 1 { print(i) } }\n",
    "sizes.sinth": 'import { list } from "sinth:system"\ntype File { str name }\nconst File[] files = list(".").map((name) => ({ name }))\nfor file in files { print(file.name) }\n',
    "own.sinth": 'function print(num n) { return n }\nMain { "x" }\nprint(1)\n',
  });
  const found = checkProject(root);
  assert.deepEqual(found.errors.map(e => e.message), []);
  assert.deepEqual(found.pages.map(p => p.route), ["/", "/own"]);
  const out = await buildProject(root, { write: false });
  assert.deepEqual([...out.files.keys()].filter(f => f.endsWith(".html")).sort(), ["index.html", "own.html"]);
});
