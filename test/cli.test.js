"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const { makeProject } = require("./helpers");
const { commands } = require("../dist/cli");
const { completionScript, SHELLS } = require("../dist/cli/completion");
const { GROUPS } = require("../dist/cli/command");
const { table, bar, width } = require("../dist/cli/ui");
const { planUpgrade, modernize } = require("../dist/tools/upgrade");
const { diagnose } = require("../dist/tools/doctor");
const { loadConfig, CURRENT_EDITION } = require("../dist/project/config");

const BIN = path.join(__dirname, "../bin/sinth.js");
const { version } = require("../package.json");

function sinth(cwd, args, options = {}) {
  const r = spawnSync(process.execPath, [BIN, ...args], { cwd, encoding: "utf-8", input: options.input, env: { ...process.env, NO_COLOR: "1", SINTH_NO_UPDATE_CHECK: "1", ...options.env } });
  return { code: r.status, out: r.stdout, err: r.stderr, text: r.stdout + r.stderr };
}

test("help lists every command in a group, and each command explains itself", () => {
  const root = makeProject({ "a.txt": "" });
  const help = sinth(root, []);
  assert.equal(help.code, 0);
  for (const [name, command] of Object.entries(commands)) {
    assert.ok(GROUPS.includes(command.group), `${name} has no group`);
    assert.match(help.out, new RegExp(`^ {4}${name} +\\S`, "m"));
    assert.ok(command.usage.startsWith(`sinth ${name}`), name);
    for (const [line] of command.examples ?? []) assert.ok(line.startsWith(`sinth ${name}`), line);
    if (command.docs) assert.ok(fs.existsSync(path.join(__dirname, "../docs", `${command.docs}.md`)), `${name}: docs/${command.docs}.md does not exist`);
  }
  const build = sinth(root, ["help", "build"]);
  assert.match(build.out, /--no-minify +Keep the output readable/);
  assert.match(build.out, /Examples/);
  assert.equal(sinth(root, ["build", "--help"]).out, build.out);
  assert.equal(sinth(root, ["--version"]).out.trim(), version);
  assert.equal(sinth(root, ["help", "format"]).out, sinth(root, ["help", "fmt"]).out);
  const typo = sinth(root, ["biuld"]);
  assert.equal(typo.code, 1);
  assert.match(typo.err, /Did you mean 'build'/);
  assert.equal(sinth(root, ["toString"]).code, 1);
  assert.match(sinth(root, ["build", "--mnify"]).text, /E1200.*--mnify[\s\S]*Did you mean '--minify'/);
});

test("check --json names files the way the folder was opened, and leaves projects inside of the project out", () => {
  const root = makeProject({
    "sinth.config.json": "{}", "pages/index.sinth": "Main { cuont }", "lib/a.sinth": "export var num a = 1\n",
    "samples/other/sinth.config.json": "{}", "samples/other/pages/index.sinth": "Main { alsoWrong }", "samples/other/lib/broken.sinth": "component {",
  });
  const link = `${root}-link`;
  fs.symlinkSync(root, link, "junction");
  try {
    const { errors } = JSON.parse(sinth(root, ["check", "--json", "--root", link]).out);
    assert.deepEqual(errors.map(e => e.loc.file), [path.join(link, "pages", "index.sinth")]);
  } finally {
    fs.unlinkSync(link);
  }
  assert.doesNotMatch(sinth(root, ["fmt", "--check"]).text, /other/);
});

test("the starter project passes its own checks and tests", () => {
  const root = makeProject({ "a.txt": "" });
  for (const template of ["starter", "minimal", "blank"]) {
    assert.equal(sinth(root, ["create", template, "--template", template, "--yes"]).code, 0);
    const dir = path.join(root, template);
    const { config, warnings } = loadConfig(dir, "production");
    assert.deepEqual([config.edition, config.pageTransition, warnings], [CURRENT_EDITION, "move", []]);
    assert.equal(sinth(dir, ["check", "--max-warnings", "0"]).code, 0, template);
    assert.equal(sinth(dir, ["fmt", "--check"]).code, 0, template);
    assert.equal(sinth(dir, ["test"]).code, 0, template);
    const { scripts } = JSON.parse(fs.readFileSync(path.join(dir, "package.json"), "utf-8"));
    for (const script of Object.values(scripts)) assert.ok(commands[script.replace(/^sinth /, "").split(" ")[0]], script);
  }
  assert.match(sinth(path.join(root, "starter"), ["test"]).out, /1 passed/);
});

test("check reports every broken file, not only the first", () => {
  const root = makeProject({ "pages/index.sinth": "title = \"a\"\nMain {", "pages/b.sinth": "title = \"b\"\nMain { Crad() }", "components/C.sinth": "component C() { Div { missing } }" });
  const r = sinth(root, ["check"]);
  assert.equal(r.code, 1);
  for (const code of ["E0100", "E0301", "E0302"]) assert.match(r.text, new RegExp(`error\\[${code}\\]`));
  assert.match(r.text, /3 errors · \d pages? checked/);
  assert.match(r.text, /sinth explain E\d{4}/);
});

test("fmt formats projects, folders, files and standard input", () => {
  const messy = "title='a'\nMain{\nParagraph{\"x\"}\n}\n";
  const neat = "title = \"a\"\nMain {\n  Paragraph { \"x\" }\n}\n";
  const root = makeProject({ "pages/index.sinth": messy, "lib/a.sinth": neat, "node_modules/x/b.sinth": messy, "dist/c.sinth": messy, ".hidden/d.sinth": messy, "broken/e.sinth": "component {" });
  assert.equal(sinth(root, ["fmt", "-"], { input: messy }).out, neat);
  const check = sinth(root, ["fmt", "--check", "pages", "lib"]);
  assert.equal(check.code, 1);
  assert.match(check.out, /needs formatting {2}pages.index\.sinth/);
  assert.equal(fs.readFileSync(path.join(root, "pages/index.sinth"), "utf-8"), messy);
  const all = sinth(root, ["fmt"]);
  assert.equal(all.code, 1);
  assert.match(all.text, /broken.e\.sinth:1/);
  assert.equal(fs.readFileSync(path.join(root, "pages/index.sinth"), "utf-8"), neat);
  for (const kept of ["node_modules/x/b.sinth", "dist/c.sinth", ".hidden/d.sinth"]) assert.equal(fs.readFileSync(path.join(root, kept), "utf-8"), messy, kept);
  assert.equal(sinth(root, ["fmt", "--check", "pages", "lib"]).code, 0);
  assert.match(sinth(root, ["fmt", "nope.sinth"]).text, /E1210/);
});

test("explain shows one code or all of them", () => {
  const root = makeProject({ "a.txt": "" });
  assert.match(sinth(root, ["explain", "e0302"]).out, /E0302 {2}A name that was never declared/);
  assert.match(sinth(root, ["explain", "[W1503]"]).out, /form field without a label/i);
  assert.ok(sinth(root, ["explain"]).out.split("\n").length > 130);
  const unknown = sinth(root, ["explain", "E4711"]);
  assert.equal(unknown.code, 1);
  assert.match(unknown.err, /E1220/);
});

test("info answers in JSON for scripts", () => {
  const root = makeProject({ "pages/index.sinth": "title = \"a\"\nMain { \"x\" }", "sinth.config.json": "{ \"edition\": 6 }" });
  const info = JSON.parse(sinth(root, ["info", "--json"]).out);
  assert.equal(info.sinth, version);
  assert.deepEqual([info.edition, info.pages, info.platform], [6, 1, "cloudflare"]);
});

test("an edition decides about defaults, and everything set in the config wins", () => {
  const transition = config => loadConfig(makeProject({ "sinth.config.json": JSON.stringify(config) }), "production").config.pageTransition;
  assert.equal(loadConfig(makeProject({ "a.txt": "" }), "production").config.pageTransition, "none");
  assert.equal(transition({}), "none");
  assert.equal(transition({ edition: 5 }), "none");
  assert.equal(transition({ edition: 6 }), "move");
  assert.equal(transition({ edition: 6, pageTransition: "fade" }), "fade");
  assert.equal(transition({ edition: 6, production: { pageTransition: "none" } }), "none");
  assert.throws(() => transition({ edition: 7 }), /'edition' in sinth.config.json must be a Sinth version with its own defaults: 5 or 6/);
  try {
    transition({ platform: "cloudflare", edition: "6" });
    assert.fail();
  } catch (err) {
    assert.deepEqual([err.code, err.loc.line, err.loc.col], ["E0900", 1, 26]);
  }
  const { warnings } = loadConfig(makeProject({ "sinth.config.json": "{ \"platfrom\": \"netlify\" }" }), "production");
  assert.deepEqual(warnings, ["Unknown option 'platfrom' in sinth.config.json is ignored. Did you mean 'platform'?"]);
});

test("upgrade changes the version, the edition and old spellings, and nothing else", () => {
  const config = "{\n  \"$schema\": \"./x.json\",\n  \"platform\": \"netlify\"\n}\n";
  const root = makeProject({
    "package.json": "{\n  \"devDependencies\": {\n    \"@yannosay/sinth\": \"^5.3.0\",\n    \"left\": \"^1.0.0\"\n  }\n}\n",
    "sinth.config.json": config,
    "pages/index.sinth": "page\ntitle = \"a\"\nvar int count = 0\nMain { \"int page\" + count }\nstyle {\n  .int { color: \"red\" }\n}\n",
    "pages/same.sinth": "title = \"b\"\nMain { \"x\" }\n",
  });
  const { changes, notes } = planUpgrade(root, "6.1.0");
  assert.deepEqual(changes.map(c => path.basename(c.file)), ["package.json", "sinth.config.json", "index.sinth"]);
  assert.match(changes[0].text, /"@yannosay\/sinth": "\^6\.1\.0",\n {4}"left": "\^1\.0\.0"/);
  assert.equal(changes[1].text, "{\n  \"$schema\": \"./x.json\",\n  \"edition\": 6,\n  \"platform\": \"netlify\"\n}\n");
  assert.equal(changes[2].text, "title = \"a\"\nvar num count = 0\nMain { \"int page\" + count }\nstyle {\n  .int { color: \"red\" }\n}\n");
  assert.equal(notes.length, 1);
  for (const change of changes) fs.writeFileSync(change.file, change.text);
  assert.deepEqual(planUpgrade(root, "6.1.0"), { changes: [], notes: [] });
  assert.equal(sinth(root, ["check"]).code, 0);
  for (const [before, after] of [["{}", { edition: 6 }], ["{ \"port\": 4 }", { edition: 6, port: 4 }], ["{ \"$schema\": \"a\" }", { $schema: "a", edition: 6 }], ["{\"edition\":5,\"port\":4}", { edition: 6, port: 4 }], ["{\n  \"$schema\": \"a\",\n  \"port\": 4\n}", { $schema: "a", edition: 6, port: 4 }]]) {
    const dir = makeProject({ "sinth.config.json": before });
    assert.deepEqual(JSON.parse(planUpgrade(dir, "6.0.0").changes[0].text), after, before);
  }
  const inline = planUpgrade(makeProject({ "sinth.config.json": "{ \"platform\": \"node\" }\n" }), "6.0.0").changes[0].text;
  assert.equal(inline, "{ \"edition\": 6, \"platform\": \"node\" }\n");
  assert.deepEqual(JSON.parse(planUpgrade(makeProject({ "a.txt": "" }), "6.0.0").changes[0].text), { edition: 6 });
});

test("modernize only touches the old type, never a name, member or text", () => {
  const same = ["var num a = data.int", "const obj a = { int: 1 }", "-- int count", "var str a = \"int b\""];
  for (const source of same) assert.equal(modernize(source).text, source);
  assert.equal(modernize("function f(int a, int[] b, int? c) -> int { return a }").text, "function f(num a, num[] b, num? c) -> num { return a }");
});

test("doctor finds what is wrong with a project", () => {
  const root = makeProject({ "package.json": "{ \"devDependencies\": { \"@yannosay/sinth\": \"^6.0.0\" } }", "pages/index.sinth": "title = \"a\"\nMain { missing }", ".env": "SECRET=1", ".gitignore": "node_modules/\n.sinth/\n" });
  spawnSync("git", ["init", "-q"], { cwd: root });
  spawnSync("git", ["add", ".env", "pages"], { cwd: root });
  fs.writeFileSync(path.join(root, ".git/info/exclude"), "dist/\n");
  const titles = diagnose(root, version, "99.0.0").filter(f => f.state !== "ok").map(f => f.title);
  assert.deepEqual(titles, [
    "Sinth is not installed in this project", "Sinth 99.0.0 is available", "1 error in the code", "The project uses the defaults of Sinth 5",
    "The config has no \"site\" address", ".env is in the git repository", ".gitignore does not cover .env, dist/",
  ]);
  const shown = path.join(makeProject({}), "linked");
  fs.symlinkSync(fs.realpathSync.native(root), shown, "junction");
  assert.deepEqual(diagnose(shown, version, "99.0.0").filter(f => f.state !== "ok").map(f => f.title), titles);
  const r = sinth(root, ["doctor", "--json"]);
  assert.equal(r.code, 1);
  assert.equal(JSON.parse(r.out).findings.filter(f => f.state === "problem").length, 3);
  const broken = makeProject({ "sinth.config.json": "{ \"port\": 1, }" });
  assert.ok(diagnose(broken, version, null).some(f => f.state === "problem" && /Invalid JSON/.test(f.title)));
});

test("completion scripts know every command and are valid", () => {
  for (const shell of SHELLS) {
    const script = completionScript(shell, commands);
    for (const name of Object.keys(commands)) assert.ok(script.includes(name), `${shell}: ${name}`);
    assert.ok(script.includes("no-minify"), shell);
  }
  const bash = spawnSync("bash", ["-n"], { input: completionScript("bash", commands), encoding: "utf-8" });
  if (!bash.error) assert.equal(bash.status, 0, bash.stderr);
  assert.throws(() => completionScript("tcsh", commands), /Unknown shell/);
});

test("tables align numbers to the right and ignore colors", () => {
  assert.equal(table([["a", "10"], ["bbb", "5"]], { right: [1] }), "a    10\nbbb   5");
  assert.equal(width("\u001b[31mred\u001b[39m"), 3);
  assert.deepEqual([bar(0), bar(1, 4), bar(0.5, 4), bar(2, 2)], ["", "████", "██", "██"]);
});
