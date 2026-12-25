"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const esbuild = require("esbuild");
const { build, compilePage, expectError, project } = require("./helpers");
const { run } = require("./dom");
const { removeUnusedUiCss } = require("../dist/project/unused-css");
const { checkProject } = require("../dist/project/build");
const { templateFiles } = require("../dist/cli/templates");

const UI = 'import * as UI from "sinth:ui"\n';
const UI_LIBRARY = path.join(__dirname, "..", "lib", "ui", "index.sinth");
const KIT = {
  "components/Kit.sinth": `const str label = "Kit"
const num MAX = 5
var num count = 1
computed num twice = count * 2
function add(num a, num b = 1) -> num { return a + b }
function up() { count += 1 }
component Tile(str? title) { P(class: "tile") { title ?? "tile" } }
`,
};
const KIT_IMPORT = 'import * as Kit from "../components/Kit.sinth"\n';

const read = (out, pattern) => [...out.files].filter(([k]) => pattern.test(k)).map(([, f]) => Buffer.from(f.contents).toString("utf-8")).join("\n");
const failure = (source, code, message, hint) => {
  try {
    compilePage(source, KIT);
  } catch (err) {
    assert.equal(err.code, code, err.message);
    assert.match(err.message, message);
    if (hint) assert.match(err.diagnostic?.hint ?? err.hint ?? "", hint);
    return;
  }
  assert.fail(`Expected ${code}`);
};

test("a namespace gives access to components, functions, constants and state", async () => {
  const page = `${KIT_IMPORT}Main {
  Button(id: "up", onClick: Kit.up) { "up" }
  Button(id: "set", onClick: Kit.count += 5) { "set" }
  P(id: "out") { Kit.label + " " + Kit.count + " " + Kit.twice + " " + Kit.add(1, 2) }
  Kit.Tile(title: "T")
  Kit.MAX
}`;
  const { text } = await build({ "pages/index.sinth": page, ...KIT });
  assert.match(text("index.html"), /<p id="out">Kit 1 2 3<\/p>/);
  assert.match(text("index.html"), />T<\/p>5<\/main>/);
  const app = await run(page, KIT);
  app.$("#up").click();
  await app.flush();
  assert.equal(app.text("#out"), "Kit 2 4 3");
  app.$("#set").click();
  await app.flush();
  assert.equal(app.text("#out"), "Kit 7 14 3");
});

test("a page that only reads constants of a namespace ships no reactive code", async () => {
  const { out } = await build({ "pages/index.sinth": `${KIT_IMPORT}Main { P { Kit.label } }`, "components/Kit.sinth": 'const str label = "Kit"' });
  assert.match(out.pages[0].html, />Kit<\/p>/);
  assert.equal(out.pages[0].interactive, compilePage('import { label } from "../components/Kit.sinth"\nMain { P { label } }', { "components/Kit.sinth": 'const str label = "Kit"' }).page.interactive);
});

test("members of a namespace are checked like named imports", () => {
  failure(`${UI}Main { UI.Buton { "a" } }`, "E0602", /no export named 'Buton'/, /UI\.Button/);
  failure(`${UI}Main { Button(onClick: UI.tost("a")) { "a" } }`, "E0602", /no export named 'tost'/, /UI\.toast/);
  failure(`${UI}Main { UI.Button(disabled: "yes") { "a" } }`, "E0403", /bool parameter 'disabled'/);
  failure(`${UI}Main { UI.Field(label: "a") }`, "E0360", /'value'/);
  failure(`${UI}Main { Button(onClick: UI.toast()) { "a" } }`, "E0315", /'message'/);
  failure(`${KIT_IMPORT}Main { P { Kit.add("a") } }`, "E0403", /argument 'a' of 'add'/);
  failure(`${KIT_IMPORT}Main { P { Kit.add } }`, "E0372", /'Kit\.add' is a function/, /Kit\.add\(a\)/);
  failure(`${KIT_IMPORT}Main { Button(onClick: Kit.label = "x") { "a" } }`, "E0391", /constant 'label'/);
  failure(`${KIT_IMPORT}Main { Button(onClick: Kit.count = "x") { "a" } }`, "E0403", /'count'/);
  failure(`${UI}Main { Button(onClick: UI.toast = 1) { "a" } }`, "E0393", /function 'toast'/);
  failure(`${UI}Main { Button(onClick: UI.Modal()) { "a" } }`, "E0371", /'Modal' is a component/);
});

test("a namespace cannot be used as a value, twice, or under a reserved or lowercase name", () => {
  failure(`${UI}const obj all = UI\nMain { "a" }`, "E0610", /'UI' is a namespace/);
  failure(`${UI}var str name = "Button"\nMain { P { UI[name] } }`, "E0610", /'UI' is a namespace/);
  failure(`${UI}import * as UI from "sinth:data"\nMain { "a" }`, "E0202", /'UI' is already declared/);
  failure('import * as Html from "sinth:ui"\nMain { "a" }', "E0611", /'Html' is reserved/);
  failure('import * as ui from "sinth:ui"\nMain { ui.Button { "a" } }', "E0100", /capital letter/, /import \* as UI/);
  failure('Main { UI.Button { "a" } }', "E0301", /Unknown component 'UI\.Button'/, /import \* as UI from "sinth:ui"/);
  expectError(() => compilePage(`${UI}Main { UI.Button.Icon { "a" } }`), "E0301");
});

test("a parameter or loop variable may shadow a namespace", async () => {
  const { text } = await build({ "pages/index.sinth": `${UI}component Name(obj UI) { P { UI.name } }\nMain { Name(UI: { name: "Ada" }) }` });
  assert.match(text("index.html"), />Ada<\/p>/);
});

test("import * as UI builds exactly what the named imports build", async () => {
  const body = ns => `var bool open = false\nMain { ${ns}Button(onClick: open = true) { "a" } ${ns}Modal(open: open, title: "t") { "b" } }`;
  const [star, named, all] = await Promise.all([
    build({ "pages/index.sinth": UI + body("UI.") }),
    build({ "pages/index.sinth": 'import { Button, Modal } from "sinth:ui"\n' + body("") }),
    build({ "pages/index.sinth": `${UI}Main { UI.Table(columns: [{ key: "a" }], rows: [{ a: 1 }]) }` }),
  ]);
  const size = b => read(b.out, /\.js$/).length;
  assert.equal(size(star), size(named));
  assert.equal(read(star.out, /lib-\w+\.css$/), read(named.out, /lib-\w+\.css$/));
  assert.doesNotMatch(read(star.out, /\.js$/), /ui-table|ui-tabs|ui-navbar/);
  assert.doesNotMatch(read(star.out, /lib-\w+\.css$/), /ui-table|ui-tabs|ui-navbar|ui-toast/);
  assert.match(read(star.out, /lib-\w+\.css$/), /\.ui-modal__dialog/);
  assert.doesNotMatch(read(all.out, /lib-\w+\.css$/), /ui-modal/);
});

test("CSS is kept for components used anywhere on the site and for ui- classes in own markup", async () => {
  const { out } = await build({
    "pages/index.sinth": `${UI}Main { UI.Kbd { "a" } Link(class: "ui-btn ui-btn--ghost", href: "/b") { "b" } }`,
    "pages/b.sinth": `${UI}Main { UI.Spinner() }`,
  });
  const css = read(out, /lib-\w+\.css$/);
  for (const used of [".ui-kbd", ".ui-btn--ghost", ".ui-spinner", "@keyframes ui-spin"]) assert.ok(css.includes(used), `missing ${used}`);
  assert.doesNotMatch(css, /ui-table|ui-pulse|ui-toast-in/);
});

const COMPONENTS = {
  Button: 'UI.Button(loading: true) { "a" } UI.Button(href: "/", variant: "ghost") { "a" }',
  Card: 'UI.Card(title: "t", subtitle: "s", interactive: true) {\n"a"\nslot(name: "footer") { "f" }\n}',
  Badge: 'UI.Badge(tone: "success") { "a" }',
  Alert: 'UI.Alert(tone: "danger", title: "t") { "a" }',
  Content: 'UI.Content(width: "sm") { "a" }',
  Columns: 'UI.Columns { P { "a" } }',
  Inline: 'UI.Inline { P { "a" } }',
  VStack: 'UI.VStack { P { "a" } }',
  Field: 'UI.Field(label: "l", value: text, hint: "h")\nUI.Field(label: "l", value: text, type: "textarea", error: "e")',
  Select: 'UI.Select(label: "l", value: text, options: ["a"], error: "e")',
  Checkbox: 'UI.Checkbox(label: "l", checked: on, hint: "h")',
  RadioGroup: 'UI.RadioGroup(label: "l", value: text, options: ["a", "b"])',
  Toggle: 'UI.Toggle(checked: on, label: "t")',
  Modal: 'UI.Modal(open: on, title: "t", placement: "end") {\n"a"\nslot(name: "footer") { "f" }\n}',
  Tabs: 'UI.Tabs(tabs: ["a", "b"]) { P { "1" } P { "2" } }',
  Accordion: 'UI.Accordion(title: "t", open: true) { "a" }',
  Tooltip: 'UI.Tooltip(text: "t") { Span { "a" } }',
  Table: 'UI.Table(columns: [{ key: "a", label: "A" }], rows: [{ a: 1 }], sortable: true, striped: true, caption: "c")',
  Pagination: 'UI.Pagination(page: number, total: 20)',
  Breadcrumbs: 'UI.Breadcrumbs(items: [{ label: "a", href: "/" }, { label: "b" }])',
  ProgressBar: "UI.ProgressBar()\nUI.ProgressBar(value: 3)",
  Skeleton: "UI.Skeleton()",
  EmptyState: 'UI.EmptyState(title: "t", description: "d") { "a" }',
  Dropdown: 'UI.Dropdown(label: "l") { Button { "a" } }',
  Toaster: 'Button(id: "go", onClick: UI.toast("x", "danger")) { "a" } UI.Toaster()',
  Kbd: 'UI.Kbd { "a" }',
  Avatar: 'UI.Avatar(name: "A B")',
  Spinner: "UI.Spinner()",
  Panel: 'UI.Panel(title: "p") { "a" }',
  Navbar: 'UI.Navbar(brand: "b") { NavLink(href: "/") { "a" } }',
  Divider: 'UI.Divider(label: "l")\nUI.Divider()',
  NumberField: 'UI.NumberField(label: "a", value: number, error: "e")',
  Slider: 'UI.Slider(label: "a", value: number)',
  Segmented: 'UI.Segmented(label: "a", value: text, options: ["a", "b"])',
  Combobox: 'UI.Combobox(label: "a", value: text, options: ["a", "b"], hint: "h") Html.Button(id: "go", onClick: document.querySelector("[role=combobox]").click()) { "x" }',
  TagInput: 'UI.TagInput(label: "a", value: text.split(""), disabled: true)',
  FileUpload: 'UI.FileUpload(label: "a", files: [{ name: "a", size: 1 }])',
  DatePicker: 'UI.DatePicker(label: "a", value: text) Html.Button(id: "go", onClick: document.querySelector(".ui-date__trigger").click()) { "x" }',
  Popover: 'UI.Popover(label: "a", title: "t") { "x" } Html.Button(id: "go", onClick: document.querySelector(".ui-popover__trigger").click()) { "x" }',
  CommandMenu: 'UI.CommandMenu(open: on, items: [{ label: "a", group: "g", hint: "h" }])',
  Dialogs: 'UI.Dialogs() Html.Button(id: "go", onClick: UI.ask("a", { tone: "danger" })) { "x" }',
  Steps: 'UI.Steps(steps: ["a", { title: "b", description: "d" }, "c"], current: 1)',
  Timeline: 'UI.Timeline(items: [{ title: "a", time: "t", text: "x", tone: "success" }])',
  Stat: 'UI.Stat(label: "a", value: 1, change: "2%", trend: "up", hint: "h")',
  VirtualList: 'UI.VirtualList(items: range(0, 100))',
};
test("no component of sinth:ui causes accessibility warnings", () => {
  for (const [name, use] of Object.entries(COMPONENTS)) {
    const page = `${UI}var str text = "a"\nvar bool on = true\nvar num number = 1\nMain {\n${use}\n}`;
    const { warnings, errors } = checkProject(project({ "pages/index.sinth": page }));
    assert.deepEqual([...errors, ...warnings].map(w => `${w.code} ${w.message}`), [], name);
  }
});

const STATES = /::[\w-]+|:(?:hover|focus-visible|focus-within|focus|active|disabled|enabled|checked|indeterminate|autofill)(?![\w-])/g;

function rules(css) {
  const flat = esbuild.transformSync(css, { loader: "css" }).code.replace(/@keyframes[^{]+\{(?:[^{}]|\{[^{}]*\})*\}/g, "");
  return [...flat.matchAll(/([^{}]+)\{([^{}]*)\}/g)].flatMap(([, selectors, body]) =>
    selectors.split(/,(?![^(]*\))/).map(s => ({ selector: s.trim(), key: `${s.trim()} {${body.replace(/\s+/g, " ")}}` })));
}

test("every component keeps all of its styles when it is the only one used", async () => {
  const exported = [...fs.readFileSync(UI_LIBRARY, "utf-8").matchAll(/^component (\w+)/gm)].map(m => m[1]).filter(n => !["ToneIcon", "CloseButton", "FieldNote"].includes(n));
  assert.deepEqual(exported.filter(n => !COMPONENTS[n]), []);
  const full = project({ "pages/index.sinth": 'Main { "a" }' }).compile(UI_LIBRARY).css;
  const allClasses = [...new Set(full.match(/ui-[a-z0-9]+(?:-[a-z0-9]+)*/g))].join(" ");
  const minified = css => esbuild.transformSync(css, { loader: "css", minify: true }).code;
  assert.equal(minified(removeUnusedUiCss(full, [allClasses])), minified(full));

  const expected = rules(full);
  await Promise.all(Object.entries(COMPONENTS).map(async ([name, markup]) => {
    const page = `${UI}var str text = ""\nvar bool on = true\nvar num number = 5\nMain { ${markup} }`;
    const [{ out }, app] = await Promise.all([build({ "pages/index.sinth": page }), run(page)]);
    app.$("#go")?.click();
    await app.flush();
    await app.flush();
    assert.ok(app.$('[class*="ui-"]'), `${name} rendered nothing`);
    const kept = new Set(rules(read(out, /lib-\w+\.css$/)).map(r => r.key));
    for (const { selector, key } of expected) {
      if (kept.has(key)) continue;
      const plain = selector.replace(/:not\([^()]*:[^()]*\)/g, "").replace(STATES, "") || "*";
      assert.equal(app.$(plain), null, `${name} lost: ${key}`);
    }
  }));
});

test("the starter template builds, passes its checks and uses the namespace import", async () => {
  const files = templateFiles("starter", "demo", "0.0.0");
  assert.match(files["pages/index.sinth"], /import \* as UI from "sinth:ui"/);
  delete files["package.json"];
  const { out, text } = await build(files);
  assert.equal(out.warnings.length, 0);
  assert.match(text("index.html"), /ui-card/);
  assert.match(text("about.html") ?? "", /ui-navbar/);
});
