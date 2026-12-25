"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { spawn } = require("node:child_process");
const { pathToFileURL } = require("node:url");
const { makeProject } = require("./helpers");
const { LanguageServer } = require("../dist/tools/lsp");
const { openCall, wordAt } = require("../dist/tools/language");

const CARD = "component Card(str title, bool open = false) {\n  Div { title $slot }\n}\nprivate component Inner() { Small { \"i\" } }\nfunction price(num amount, num tax = 0.19) -> num { return amount * (1 + tax) }\n";
const PAGE = [
  "import { Card, price } from \"../components/Card.sinth\"",
  "import * as UI from \"sinth:ui\"",
  "title = \"Shop\"",
  "type Item { str name  num amount }",
  "var Item[] items = [{ name: \"Tea\", amount: 4 }]",
  "function add(str name) { items.push({ name: name, amount: 1 }) }",
  "Main {",
  "  for item in items { Card(title: item.name) { price(item.amount) } }",
  "  Button(onClick: add(\"Milk\")) { \"Add\" }",
  "}",
  "",
].join("\n");

function open(files, seenAs = root => fs.realpathSync.native(root)) {
  const root = makeProject(files);
  const shown = seenAs(root);
  const sent = [];
  let id = 0;
  const server = new LanguageServer(message => sent.push(message), "6.0.0", () => undefined);
  const uriOf = rel => pathToFileURL(path.join(shown, rel)).href;
  const ask = (method, params) => {
    server.receive({ id: ++id, method, params });
    const answer = sent.find(m => m.id === id);
    assert.equal(answer.error, undefined, JSON.stringify(answer.error));
    return answer.result;
  };
  const tell = (method, params) => server.receive({ method, params });
  ask("initialize", { workspaceFolders: [{ uri: pathToFileURL(shown).href, name: "p" }] });
  const texts = new Map();
  const show = (rel, text = files[rel]) => {
    texts.set(rel, text);
    tell("textDocument/didOpen", { textDocument: { uri: uriOf(rel), text } });
  };
  const at = (rel, needle, plus = 0) => {
    const before = texts.get(rel).slice(0, texts.get(rel).indexOf(needle) + plus).split("\n");
    return { textDocument: { uri: uriOf(rel) }, position: { line: before.length - 1, character: before[before.length - 1].length } };
  };
  const problems = async rel => {
    await new Promise(done => setTimeout(done, 320));
    return sent.filter(m => m.method === "textDocument/publishDiagnostics" && m.params.uri === uriOf(rel)).at(-1).params.diagnostics;
  };
  return { root, ask, tell, show, at, problems, uriOf, sent };
}

const FILES = { "pages/index.sinth": PAGE, "components/Card.sinth": CARD, "sinth.config.json": "{ \"edition\": 6 }" };

const link = root => {
  const shown = path.join(makeProject({}), "linked");
  fs.symlinkSync(fs.realpathSync.native(root), shown, "junction");
  return shown;
};

test("a project opened through a link works, and answers point into the link", async () => {
  const s = open(FILES, link);
  s.show("pages/index.sinth");
  assert.deepEqual(await s.problems("pages/index.sinth"), []);
  assert.equal(s.ask("textDocument/definition", s.at("pages/index.sinth", "Card(title", 1)).uri, s.uriOf("components/Card.sinth"));
  s.show("components/Card.sinth", CARD.replace("bool open = false", "bool open = missing"));
  assert.match((await s.problems("components/Card.sinth"))[0].message, /missing/);
});

test("definitions lead to the declaration, also in other files", () => {
  const s = open(FILES);
  s.show("pages/index.sinth");
  const go = (needle, plus = 0) => {
    const found = s.ask("textDocument/definition", s.at("pages/index.sinth", needle, plus));
    return found && [path.basename(found.uri), found.range.start.line + 1, found.range.start.character + 1];
  };
  assert.deepEqual(go("Card(title"), ["Card.sinth", 1, 11]);
  assert.deepEqual(go("price(item"), ["Card.sinth", 5, 10]);
  assert.deepEqual(go("items {"), ["index.sinth", 5, 12]);
  assert.deepEqual(go("item.amount"), ["index.sinth", 8, 7]);
  assert.deepEqual(go("name, amount"), ["index.sinth", 6, 18]);
  assert.deepEqual(go("add(\"Milk"), ["index.sinth", 6, 10]);
  assert.equal(go("Button(onClick"), null);
});

test("hover shows signatures and explains words", () => {
  const s = open(FILES);
  s.show("pages/index.sinth");
  const hover = (needle, plus = 0) => s.ask("textDocument/hover", s.at("pages/index.sinth", needle, plus))?.contents.value;
  assert.match(hover("price(item"), /function price\(num amount, num tax = 0\.19\) -> num/);
  assert.match(hover("Card(title"), /component Card\(str title, bool open = false\)/);
  assert.match(hover("items {"), /var Item\[\] items/);
  assert.match(hover("title ="), /Title of the page/);
  assert.match(hover("Main {"), /<main>/);
  assert.match(hover("for item"), /Repeats for every entry/);
});

test("completion knows parameters, exports and names in reach", () => {
  const s = open(FILES);
  const typed = PAGE.replace("  Button(onClick", "  Card(title: \"a\", \n  UI.\n  Button(onClick");
  s.show("pages/index.sinth");
  s.tell("textDocument/didChange", { textDocument: { uri: s.uriOf("pages/index.sinth") }, contentChanges: [{ text: typed }] });
  s.show("components/Card.sinth");
  const names = (line, character) => s.ask("textDocument/completion", { textDocument: { uri: s.uriOf("pages/index.sinth") }, position: { line, character } }).map(x => x.label);
  const inCard = names(8, 19);
  assert.equal(inCard[0], "open");
  assert.ok(!inCard.includes("title") || inCard.indexOf("title") > 0);
  assert.ok(names(9, 5).includes("DatePicker"));
  assert.ok(!names(9, 5).includes("CloseButton"), "internal components stay hidden");
  const body = names(6, 6);
  for (const name of ["items", "add", "Card", "UI", "Button", "for", "await"]) assert.ok(body.includes(name), name);
});

test("completion works in a file that was already broken when it was opened", () => {
  const s = open(FILES);
  s.show("pages/index.sinth", PAGE.replace("  Button(onClick", "  Card(\n  Button(onClick"));
  const names = s.ask("textDocument/completion", { textDocument: { uri: s.uriOf("pages/index.sinth") }, position: { line: 8, character: 7 } }).map(x => x.label);
  assert.deepEqual(names.slice(0, 2), ["title", "open"]);
});

test("problems follow unsaved text, in the file itself and in the files that use it", async () => {
  const s = open(FILES);
  s.show("pages/index.sinth");
  s.show("components/Card.sinth");
  assert.deepEqual(await s.problems("pages/index.sinth"), []);
  const uri = s.uriOf("components/Card.sinth");
  s.tell("textDocument/didChange", { textDocument: { uri, version: 2 }, contentChanges: [{ range: { start: { line: 4, character: 9 }, end: { line: 4, character: 14 } }, text: "cost" }] });
  const [problem] = await s.problems("pages/index.sinth");
  assert.equal(problem.code, "E0602");
  assert.deepEqual(problem.range, { start: { line: 0, character: 15 }, end: { line: 0, character: 20 } });
  s.tell("textDocument/didClose", { textDocument: { uri } });
  s.tell("textDocument/didSave", { textDocument: { uri: s.uriOf("pages/index.sinth") } });
  assert.deepEqual(await s.problems("pages/index.sinth"), [], "closing without saving goes back to the file");
});

test("broken text is reported and does not stop the server", async () => {
  const s = open(FILES);
  s.show("pages/index.sinth", PAGE.replace("Main {", "Main {{"));
  assert.equal((await s.problems("pages/index.sinth"))[0].code, "E0100");
  const uri = s.uriOf("pages/index.sinth");
  assert.deepEqual(s.ask("textDocument/formatting", { textDocument: { uri }, options: { tabSize: 2, insertSpaces: true } }), []);
  s.tell("textDocument/didChange", { textDocument: { uri }, contentChanges: [{ text: "title='a'\nMain{\n\"x\"\n}\n" }] });
  const [edit] = s.ask("textDocument/formatting", { textDocument: { uri }, options: { tabSize: 4, insertSpaces: true } });
  assert.equal(edit.newText, "title = \"a\"\nMain {\n    \"x\"\n}\n");
  assert.deepEqual(edit.range, { start: { line: 0, character: 0 }, end: { line: 4, character: 0 } });
  fs.writeFileSync(path.join(s.root, "sinth.config.json"), "{");
  s.tell("workspace/didChangeWatchedFiles", { changes: [{ uri: s.uriOf("sinth.config.json") }] });
  assert.equal((await s.problems("pages/index.sinth"))[0].code, "E0901");
});

test("symbols list the declarations of a file", () => {
  const s = open(FILES);
  s.show("components/Card.sinth");
  assert.deepEqual(s.ask("textDocument/documentSymbol", { textDocument: { uri: s.uriOf("components/Card.sinth") } }).map(x => x.name), ["Card", "Inner", "price"]);
});

test("sinth lsp speaks the protocol over standard input and output", async () => {
  const root = makeProject(FILES);
  const child = spawn(process.execPath, [path.join(__dirname, "../bin/sinth.js"), "lsp", "--stdio"], { cwd: root });
  const chunks = [];
  child.stdout.on("data", d => chunks.push(d));
  const frame = message => {
    const body = Buffer.from(JSON.stringify({ jsonrpc: "2.0", ...message }));
    return Buffer.concat([Buffer.from(`Content-Length: ${body.length}\r\n\r\n`), body]);
  };
  const all = Buffer.concat([frame({ id: 1, method: "initialize", params: { rootUri: null } }), frame({ id: 2, method: "nope/ü" }), frame({ id: 3, method: "shutdown" }), frame({ method: "exit" })]);
  child.stdin.write(all.subarray(0, 25));
  await new Promise(done => setTimeout(done, 30));
  child.stdin.write(all.subarray(25));
  const code = await new Promise(done => child.on("close", done));
  assert.equal(code, 0);
  const answers = Buffer.concat(chunks).toString("utf-8").split(/Content-Length: \d+\r\n\r\n/).filter(Boolean).map(t => JSON.parse(t));
  assert.equal(answers[0].result.capabilities.documentFormattingProvider, true);
  assert.equal(answers[1].error.code, -32601);
  assert.equal(answers[2].result, null);
});

test("finding the word and the open call at a place", () => {
  assert.equal(wordAt("a hello-world b", { line: 1, col: 5 }).word, "hello-world");
  assert.equal(wordAt("a  b", { line: 1, col: 3 }), undefined);
  assert.deepEqual(openCall("Card(title: \"a (\", "), { name: "Card", inside: "title: \"a (\", " });
  assert.deepEqual(openCall("Div { UI.Button(size: f(1), "), { name: "UI.Button", inside: "size: f(1), " });
  assert.equal(openCall("Card(title: \"a"), undefined, "inside a text");
  assert.equal(openCall("Card(a: 1) { "), undefined);
  assert.equal(openCall("Card(items: [1, "), undefined);
});
