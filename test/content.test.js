"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const { build, project } = require("./helpers");
const { checkProject } = require("../dist/project/build");
const { GENERATED_FILE } = require("../dist/project/build-module");

const js = out => [...out.files].filter(([k]) => k.endsWith(".js")).map(([, f]) => Buffer.from(f.contents).toString()).join("\n");
const rejects = (files, code, message) => assert.rejects(build(files), err => (assert.equal(err.code, code, err.message), assert.match(err.message, message), true));

test("?build imports run at build time, asynchronously and with files, packages and variables", async () => {
  process.env.BUILD_TOKEN = "t0k3n";
  const { text, out } = await build({
    "content/a.md": "# Alpha", "content/b.md": "# Beta",
    "content/helper.ts": 'export const title = (s: string): string => s.replace("# ", "").trim();',
    "content/posts.ts": 'import { readdir, readFile } from "node:fs/promises"; import { title } from "./helper"; import pkg from "tiny";\nexport default async () => { const dir = new URL(".", import.meta.url); const names = (await readdir(dir)).filter(n => n.endsWith(".md")).sort(); return Promise.all(names.map(async n => ({ slug: n.slice(0, -3), title: title(await readFile(new URL(n, dir), "utf-8")) + pkg, ok: process.env.BUILD_TOKEN === "t0k3n" }))); };',
    "node_modules/tiny/package.json": '{ "name": "tiny", "version": "1.0.0", "type": "module", "main": "i.js" }', "node_modules/tiny/i.js": 'export default "!";',
    "pages/index.sinth": 'import posts from "../content/posts.ts?build"\nMain { Ul { for p in posts { Li { p.slug + ":" + p.title + ":" + p.ok } } } }',
  });
  assert.match(text("index.html"), /<li>a:Alpha!:true<\/li><li>b:Beta!:true<\/li>/);
  assert.doesNotMatch(js(out), /readdir|BUILD_TOKEN/);
});

test("?raw imports a file as text", async () => {
  const { text } = await build({ "notes/a.txt": "\uFEFFline <1>\nline 2", "pages/index.sinth": 'import note from "../notes/a.txt?raw"\nMain { Pre { note } }' });
  assert.match(text("index.html"), /<pre>line &lt;1&gt;\nline 2<\/pre>/);
});

test("?build modules can use @yannosay/sinth/server", async () => {
  const { text } = await build({
    "data.ts": 'import { HttpError } from "@yannosay/sinth/server";\nexport default new HttpError(404, "gone").status;',
    "pages/index.sinth": 'import code from "../data.ts?build"\nMain { code }',
  });
  assert.match(text("index.html"), /<main>404<\/main>/);
});

test("failures in build modules name the file and the reason", async () => {
  const page = { "pages/index.sinth": 'import d from "../d.ts?build"\nMain { d.x }' };
  await rejects({ ...page, "d.ts": "export const x = 1;" }, "E0612", /no default export/);
  await rejects({ ...page, "d.ts": 'export default () => { throw new Error("CMS is down"); };' }, "E0612", /d\.ts failed: CMS is down/);
  await rejects({ ...page, "d.ts": "export default { x: ( };" }, "E0612", /Unexpected/);
  await rejects({ ...page, "d.ts": "export default () => ({ a: [{ d: new Map() }] });" }, "E0612", /a\[0\]\.d is a Map/);
  await rejects({ ...page, "d.ts": "export default () => undefined;" }, "E0612", /returned nothing/);
  await rejects({ ...page, "d.ts": "process.exit(3);\nexport default 1;" }, "E0612", /without a result \(exit code 3\)/);
  await rejects({ ...page, "d.ts": "const a: any = {}; a.a = a; export default a;" }, "E0612", /refers to itself/);
  await rejects(page, "E0601", /Cannot find/);
  const checked = checkProject(project({ ...page, "d.ts": 'export default () => { throw new Error("x"); };' }));
  assert.equal(checked.errors[0].code, "E0612");
});

const POSTS = JSON.stringify([{ slug: "one", title: "First", body: "BODY-ONE" }, { slug: "two", title: "Second", body: "BODY-TWO", note: null }]);
const POST_PAGE = 'import posts from "../../posts.json"\npaths = posts.map((p) => p.slug)\nconst post = posts.find((p) => p.slug == slug)\ntitle = post.title\nvar num n = 0\nMain { P { post.body } Button(onClick: n += 1) { "Like " + n } }';

test("an interactive page carries only its own item, not the whole collection", async () => {
  const { text, out } = await build({ "posts.json": POSTS, "pages/blog/[slug].sinth": POST_PAGE });
  assert.doesNotMatch(js(out), /BODY-/);
  assert.match(text("blog/one.html"), /id="sinth-params">[^<]*BODY-ONE/);
  assert.doesNotMatch(text("blog/one.html"), /BODY-TWO/);
  const { JSDOM } = (() => { try { return require("jsdom"); } catch { return {}; } })();
  if (JSDOM) assert.ok(JSDOM);
});

test("data stays in the script when the page still needs all of it", async () => {
  const uses = {
    markup: POST_PAGE + '\nFooter { posts.length }',
    handler: POST_PAGE + "\nfunction next() { console.log(posts[n]) }",
    state: POST_PAGE + "\nvar str other = posts[0].body",
  };
  for (const [name, page] of Object.entries(uses)) {
    const { out } = await build({ "posts.json": POSTS, "pages/blog/[slug].sinth": page });
    assert.match(js(out), /BODY-TWO/, name);
  }
  const { out } = await build({ "posts.json": POSTS, "pages/index.sinth": 'import posts from "../posts.json"\nconst first = posts[0]\nvar num n = 0\nMain { first.body Button(onClick: n += 1) { n } }' });
  assert.match(js(out), /BODY-ONE/);
  assert.doesNotMatch(js(out), /BODY-TWO/);
});

test("modules in pages/ create files", async () => {
  const { text, out } = await build({
    "pages/index.sinth": 'Main { "x" }',
    "pages/feed.xml.ts": "export default async () => '<rss/>';",
    "pages/api/data.json.js": "export default { a: 1 };",
    "pages/dot.gif.js": "export default new Uint8Array([71, 73, 70]);",
    "pages/_draft.txt.js": 'export default "no";',
  });
  assert.equal(text("feed.xml"), "<rss/>");
  assert.deepEqual(JSON.parse(text("api/data.json")), { a: 1 });
  assert.equal(text("dot.gif"), "GIF");
  assert.ok(![...out.files.keys()].some(k => k.includes("draft")));
  for (const no of ["util.ts", "a.d.ts", "a.test.ts", "b.spec.js", ".eslintrc.js", "page.sinth"]) assert.equal(GENERATED_FILE.exec(no), null, no);
});

test("workers are bundled with their imports and types", async () => {
  const { text, out } = await build({
    "lib/math.ts": "export const twice = (n: number): number => n * 2;",
    "lib/sum.worker.ts": 'import { twice } from "./math"; self.onmessage = (e: MessageEvent<number>) => self.postMessage(twice(e.data));',
    "lib/start.ts": 'export const start = (): Worker => new Worker(new URL("./sum.worker.ts", import.meta.url), { type: "module" });',
    "pages/index.sinth": 'import { start } from "../lib/start.ts"\nMain { Button(onClick: start()) { "x" } }',
    "sinth.config.json": '{ "base": "/docs/" }',
  });
  const name = [...out.files.keys()].find(k => k.startsWith("_sinth/workers/"));
  assert.match(name, /^_sinth\/workers\/sum-worker-[0-9A-F]{8}\.js$/);
  assert.match(text(name), /twice/);
  assert.ok(js(out).includes(`"/docs/${name}"`));
  await rejects({ "lib/s.ts": 'export const s = () => new Worker(new URL("./no.ts", import.meta.url));', "pages/index.sinth": 'import { s } from "../lib/s.ts"\nMain { Button(onClick: s()) { "x" } }' }, "E0800", /Cannot find the worker/);
});

test("imported arrays fit array parameters, and text fits text", async () => {
  const card = "component L(obj[] items) { Ul { for i in items { Li { i.a } } } }\n";
  const { text } = await build({ "d.json": '[{ "a": 1 }]', "t.txt": "hi", "e.json": "[]", "pages/index.sinth": 'import d from "../d.json"\nimport e from "../e.json"\nimport t from "../t.txt?raw"\n' + card + "var str greeting = t\nvar obj all = d\nMain { L(items: d) L(items: e) P { greeting } P { all.length } }" });
  assert.match(text("index.html"), /<li[^>]*>1<\/li>/);
  await rejects({ "d.json": '{ "a": 1 }', "pages/index.sinth": 'import d from "../d.json"\n' + card + "Main { L(items: d) }" }, "E0403", /obj to obj\[\]/);
});

test("a warning can be accepted in the source, but only with a reason", async () => {
  const page = comment => ({ "pages/index.sinth": `var str x = "<b>x</b>"\nMain {\n  ${comment}\n  Div(html: x)\n}` });
  const codes = async files => (await build(files)).out.warnings.map(w => w.code);
  assert.deepEqual(await codes(page("")), ["W0301"]);
  assert.deepEqual(await codes(page("// sinth-ignore W0301: our own Markdown")), []);
  assert.deepEqual(await codes(page("-- sinth-ignore W0101, W0301: our own Markdown")), []);
  assert.deepEqual(await codes(page("// sinth-ignore W0301")), ["W0301"]);
  assert.deepEqual(await codes(page("// sinth-ignore W0101: other")), ["W0301"]);
  assert.deepEqual(checkProject(project(page("// sinth-ignore W0301: our own Markdown"))).warnings, []);
});

test("entries that are compared with each other keep their identity", async () => {
  const page = 'import posts from "../../posts.json"\npaths = posts.map((p) => p.slug)\nconst post = posts.find((p) => p.slug == slug)\nconst others = posts.filter((p) => p != post)\nconst list = posts.slice(0, 2)\nvar num n = 0\nMain { Ul { for p in list { Li { p.title + (p == post ? " (this)" : "") } } } others.length Button(onClick: n += 1) { n } }';
  const { text, out } = await build({ "posts.json": POSTS, "pages/blog/[slug].sinth": page });
  assert.match(text("blog/one.html"), /First \(this\)/);
  assert.match(js(out), /BODY-TWO/);
});
