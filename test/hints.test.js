"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const { makeProject } = require("./helpers");
const { loadConfig } = require("../dist/project/config");
const { Project } = require("../dist/project/project");
const { checkProject } = require("../dist/project/build");
const { compileFiles } = require("../dist/index");
const { templateFiles } = require("../dist/cli/templates");

const CLI = path.join(__dirname, "../dist/cli/index.js");
const PAGE = body => `title = "x"\n${body}`;

function check(files) {
  const root = makeProject(files);
  const { errors, warnings } = checkProject(new Project(root, loadConfig(root, "production").config, false));
  assert.deepEqual(errors, []);
  return warnings.filter(w => w.code === "W0311").map(w => `${path.basename(w.loc.file)}:${w.loc.line} ${w.message.split(" ")[0]}`);
}
const page = body => check({ "pages/index.sinth": PAGE(body) });

test("a plain element is pointed out when the file imports other sinth:ui components", () => {
  const card = 'import { Card } from "sinth:ui"\n';
  assert.deepEqual(page(card + 'Main { Card { Button(onClick: { }) { "a" } } }'), ["index.sinth:3 Button"]);
  assert.deepEqual(page(card + 'Main { Card { "a" } Div {\nButton { "a" } } }'), ["index.sinth:4 Button"], "static markup");
  assert.deepEqual(page(card + 'var bool on = true\nMain { Card { "a" }\nif on { Kbd { "a" } }\nButton { "a" }\nButton { "b" } }'), ["index.sinth:5 Kbd", "index.sinth:6 Button"], "each element once");
  assert.deepEqual(check({ "pages/index.sinth": PAGE('import { Row } from "../components/Row.sinth"\nMain { Row() }'), "components/Row.sinth": card + 'component Row() { Card { "a" } Button { "b" } }' }), ["Row.sinth:2 Button"], "components");
});

test("a plain element is left alone when it is clearly meant", () => {
  assert.deepEqual(page('Main { Button { "a" } }'), []);
  assert.deepEqual(page('import { Card } from "sinth:ui"\nMain { Card { Html.Button { "a" } } }'), []);
  assert.deepEqual(page('import { Card, Button } from "sinth:ui"\nMain { Card { Button { "a" } } }'), []);
  assert.deepEqual(page('import { Card, Button as Action } from "sinth:ui"\nMain { Card { Button { "a" } Action { "b" } } }'), []);
  assert.deepEqual(page('import * as UI from "sinth:ui"\nMain { UI.Card { Button { "a" } } }'), []);
  assert.deepEqual(page('import * as UI from "sinth:ui"\nimport { Card } from "sinth:ui"\nMain { Card { Button { "a" } UI.Kbd { "b" } } }'), []);
  assert.deepEqual(page('import { toast } from "sinth:ui"\nMain { Button(onClick: toast("a")) { "a" } }'), []);
  assert.deepEqual(page('import { Card } from "sinth:ui"\ncomponent Button() { Html.Button { $slot } }\nMain { Card { Button { "a" } } }'), []);
  assert.deepEqual(page('import { Card } from "sinth:ui"\n-- sinth-ignore W0311: the browser default is wanted\nMain { Card { Button { "a" } } }'), []);
  assert.deepEqual(check(templateFiles("starter", "a", "1.0.0")), []);
});

test("hints are shown but never fail sinth check", () => {
  const root = makeProject({ "pages/index.sinth": PAGE('import { Card } from "sinth:ui"\nMain { Card { Button { "a" } } }') });
  const run = (...args) => spawnSync(process.execPath, [CLI, "check", "--root", root, "--max-warnings", "0", ...args], { encoding: "utf8" });
  const text = run();
  assert.equal(text.status, 0, text.stdout + text.stderr);
  assert.match(text.stdout, /hint\[W0311\]: Button is the plain HTML element here/);
  assert.match(text.stdout, /✓ No errors, 1 hint · 1 page checked/);
  const json = run("--json");
  assert.equal(json.status, 0);
  assert.equal(JSON.parse(json.stdout).warnings[0].severity, "hint");
});

test("the browser compiler gives the same hint", () => {
  const library = require("node:fs").readFileSync(path.join(__dirname, "../lib/ui/index.sinth"), "utf8");
  const { warnings } = compileFiles({ "/pages/index.sinth": PAGE('import { Card } from "sinth:ui"\nMain { Card { Button { "a" } } }') }, { builtins: { "sinth:ui": library } });
  assert.deepEqual(warnings.map(w => w.code), ["W0311"]);
});
