"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { compileStyle } = require("../dist/compiler/style");
const { build } = require("./helpers");
const { run } = require("./dom");

const loc = { file: "t.sinth", line: 1, col: 1 };
const css = (raw, scope, lang = "sinth") => compileStyle(raw, lang, { scope, varPrefix: "--v-", loc, sinthSyntax: true }).css;

test("camelCase properties and quoted values", () => {
  assert.equal(css('p { fontSize: "2rem"\n  WebkitUserSelect: "none" }'), "p {\n  font-size: 2rem;\n  -webkit-user-select: none;\n}");
});

test("element names, pseudo shorthands and nesting", () => {
  const out = css('Paragraph {\n  color: "red"\n  onHover { color: "blue" }\n  before { content: "\'→\'" }\n  & + & { marginTop: 0 }\n}');
  assert.match(out, /^p \{\n  color: red;/);
  assert.match(out, /p:hover \{\n  color: blue;/);
  assert.match(out, /p::before \{\n  content: '→';/);
  assert.match(out, /p \+ p \{/);
});

test("media() and shorthand media blocks", () => {
  const out = css('main {\n  padding: "2rem"\n  media(maxWidth: "600px") { padding: "1rem" }\n  dark { color: "white" }\n}');
  assert.match(out, /@media \(max-width: 600px\) \{\n  main \{\n    padding: 1rem;/);
  assert.match(out, /@media \(prefers-color-scheme: dark\)/);
});

test("comments are stripped but custom properties survive", () => {
  const out = css(':root {\n  -- a comment\n  --brand: "#7c3aed"\n  --[ block ]--\n}');
  assert.equal(out, ":root {\n  --brand: #7c3aed;\n}");
});

test("scoping appends the scope class before pseudo-elements", () => {
  const out = css(".card .title::after, a:hover, html, body > main, :global(.x) { color: red }", "s-1");
  assert.match(out, /\.card \.title\.s-1::after/);
  assert.match(out, /a:hover\.s-1/);
  assert.match(out, /^html,|,\nhtml,/m);
  assert.match(out, /body > main\.s-1/);
  assert.match(out, /^\.x \{|\n\.x \{|, \.x|\.x$/m);
});

test("keyframes are not scoped", () => {
  const out = css("@keyframes spin { from { transform: \"rotate(0)\" } to { transform: \"rotate(360deg)\" } }", "s-1");
  assert.doesNotMatch(out, /s-1/);
  assert.match(out, /@keyframes spin/);
});

test("plain CSS passes through unchanged in css mode", () => {
  const out = css(".a{color:red;background:url(http://x/y.png)}", undefined, "css");
  assert.equal(out, ".a {\n  color: red;\n  background: url(http://x/y.png);\n}");
});

test("reactive values are extracted", () => {
  const res = compileStyle(".a { width: (size * 2) + \"px\"; color: tone }", "sinth", { reactiveNames: new Set(["size", "tone"]), varPrefix: "--v-", loc, sinthSyntax: true });
  assert.equal(res.expressions.length, 2);
  assert.ok(res.css.includes(`width: var(${res.expressions[0].cssVar})`));
});

test("escaped quotes inside a quoted value are unescaped, CSS escapes are kept", () => {
  assert.match(css(`.a { backgroundImage: "url(\\"/x.png\\")" }`), /background-image: url\("\/x.png"\)/);
  assert.match(css(".a { content: \"'\\e900'\" }"), /content: '\\e900'/);
});

const vars = (doc, node = doc.documentElement) => Object.fromEntries(Array.from({ length: node.style.length }, (_, i) => node.style[i]).map(name => [name, node.style.getPropertyValue(name)]));

test("each style value belongs to its own block, in pages and components, scoped and global", async () => {
  const { doc, flush } = await run(`
component Box(num wide) {
  var num high = 7
  Section { Button(onClick: high += 1) { "b" } }
  style { section { width: wide + "px"; min-width: wide + "px" } }
  style global { body { height: high + "px" } }
}
var num gap = 3
var num pad = 5
Main { Box(wide: 2) }
style { main { gap: gap + "px" } }
style global { main { padding: pad + "px" } }`);
  assert.deepEqual(Object.values(vars(doc)).sort(), ["3px", "5px", "7px"]);
  assert.deepEqual(Object.values(vars(doc, doc.querySelector("section"))), ["2px"]);
  doc.querySelector("button").click();
  await flush();
  assert.deepEqual(Object.values(vars(doc)).sort(), ["3px", "5px", "8px"]);
});

test("values in the styles of a module are in the HTML and follow its state", async () => {
  const files = {
    "pages/index.sinth": 'import { wider } from "../lib/theme.sinth"\nMain { Button(onClick: wider()) { "b" } }',
    "lib/theme.sinth": 'var num wide = 3\nconst accent = "gold"\nfunction wider() { wide += 1 }\nstyle global { main { width: wide + "px"; color: accent } }',
  };
  const { text } = await build(files);
  assert.match(text("index.html"), /<style>:root\{--sv-\w+-\w+: 3px; --sv-\w+-\w+: gold\}<\/style>/);
  const { doc, flush } = await run(files["pages/index.sinth"], files);
  assert.deepEqual(Object.values(vars(doc)), ["3px", "gold"]);
  doc.querySelector("button").click();
  await flush();
  assert.deepEqual(Object.values(vars(doc)), ["4px", "gold"]);
});

test("constants and stores in styles need no script, values of the browser do", async () => {
  const scripts = async files => (await build({ "sinth.config.json": '{ "router": false }', ...files })).text("index.html");
  const still = await scripts({ "pages/index.sinth": 'import { accent } from "../lib/theme.sinth"\nconst wide = 4\ncomponent A() { P { "x" } style { p { color: accent } } }\nMain { A }\nstyle { main { width: wide * 2 + "px" } }', "lib/theme.sinth": 'const accent = "gold"' });
  assert.doesNotMatch(still, /<script/);
  assert.match(still, /: 8px\}<\/style><main><p class="[^"]+" style="--sv-\w+-\w+: gold"/);
  assert.match(await scripts({ "pages/index.sinth": 'extern innerWidth\nconst half = innerWidth / 2\nMain { "x" }\nstyle { main { width: half + "px" } }' }), /<script type="module"/);
});
