"use strict";
// Regressions from an AI agent's field report: things `sinth check` passed that then broke in the
// browser, and setup steps that needed workarounds.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawnSync } = require("child_process");
const { run } = require("./dom");
const { build } = require("./helpers");

const CLI = path.join(__dirname, "..", "bin", "sinth.js");

test("undefined compiles to undefined, not null, in the browser and in prerendered HTML", async () => {
  const src = `const str year = new Date(0).toLocaleDateString(undefined, { year: "numeric", timeZone: "UTC" })
var any missing = undefined
Main {
  Paragraph(id: "y") { year }
  Paragraph(id: "m") { missing == undefined ? "undefined" : "other" }
  Input(id: "i", placeholder: undefined)
}`;
  const app = await run(src);
  assert.equal(app.text("#y"), "1970");
  assert.equal(app.text("#m"), "undefined");
  assert.equal(app.$("#i").hasAttribute("placeholder"), false);
  const { text } = await build({ "pages/index.sinth": src });
  assert.match(text("index.html"), /<p id="y">1970<\/p>/);
  assert.match(text("index.html"), /<p id="m">undefined<\/p>/);
});

test("autofocus works on fields that appear inside if", async () => {
  const app = await run(`var bool editing = false
var str title = "Groceries"
Main {
  if editing {
    Input(id: "edit", model: title, autofocus: true, onFocus: e.target.select())
  } else {
    Heading(id: "h", level: 2, onClick: editing = true) { title }
  }
}`);
  app.$("#h").click();
  await new Promise(r => setTimeout(r, 30));
  assert.equal(app.doc.activeElement?.id, "edit");
});

test("sinth create . scaffolds into an existing folder without touching what is there", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sinth-create-"));
  fs.mkdirSync(path.join(dir, ".claude"));
  fs.writeFileSync(path.join(dir, "README.md"), "# mine\n");
  fs.writeFileSync(path.join(dir, ".gitignore"), "node_modules/\n");
  const ok = spawnSync(process.execPath, [CLI, "create", ".", "--template", "minimal", "--yes"], { cwd: dir, encoding: "utf-8", env: { ...process.env, SINTH_NO_UPDATE_CHECK: "1", NO_COLOR: "1" } });
  assert.equal(ok.status, 0, ok.stdout + ok.stderr);
  assert.equal(fs.readFileSync(path.join(dir, "README.md"), "utf-8"), "# mine\n");
  const ignore = fs.readFileSync(path.join(dir, ".gitignore"), "utf-8");
  assert.match(ignore, /^node_modules\/\n/);
  assert.match(ignore, /^dist\/$/m);
  assert.equal(ignore.match(/node_modules/g).length, 1);
  assert.ok(fs.existsSync(path.join(dir, "pages", "index.sinth")));

  const again = spawnSync(process.execPath, [CLI, "create", ".", "--yes"], { cwd: dir, encoding: "utf-8", env: { ...process.env, SINTH_NO_UPDATE_CHECK: "1", NO_COLOR: "1" } });
  assert.notEqual(again.status, 0);
  assert.match(again.stdout + again.stderr, /E1305/);
});
