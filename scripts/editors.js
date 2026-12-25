"use strict";
const fs = require("fs");
const path = require("path");
const words = require("../dist/tools/words");
const { ELEMENTS } = require("../dist/compiler/elements");
const { parseSinth } = require("../dist/compiler/parser");

const LIBRARY = path.join(__dirname, "../lib/ui/index.sinth");
const DOCS = path.join(__dirname, "../docs/components/sinth-ui.md");
const VSCODE = path.join(__dirname, "../vscode-sinth/src/data.ts");
const EVENTS = [
  "onClick", "onDoubleClick", "onInput", "onChange", "onSubmit", "onKeyDown", "onKeyUp", "onFocus", "onBlur", "onMouseEnter", "onMouseLeave", "onMouseMove",
  "onPointerDown", "onPointerUp", "onScroll", "onWheel", "onLoad", "onError",
];
const FUNCTIONS = ["toast", "ask"];
const PLACES = { Toaster: "Where the notifications of `toast()` appear. Once per page. `position`: `bottom-end` `bottom-start` `top-end` `top-start`", Dialogs: "Where the questions of `ask()` appear. Once per page" };

const elements = Object.entries(ELEMENTS).map(([name, info]) => {
  const attrs = Object.entries(info.attrs ?? {}).map(([k, v]) => `${k}="${v}"`);
  const note = words.ELEMENT_NOTES[name] ?? [info.className && `class "${info.className}"`, ...attrs].filter(Boolean).join(", ");
  return { name, tag: info.tag, ...(note ? { note } : {}) };
});
elements.push(...["Fragment", "RawHTML", "Portal"].filter(name => !ELEMENTS[name]).map(name => ({ name, tag: "", note: words.ELEMENT_NOTES[name] })));

function library() {
  const source = fs.readFileSync(LIBRARY, "utf-8");
  const file = parseSinth(source, LIBRARY, "ui");
  const rows = new Map([...fs.readFileSync(DOCS, "utf-8").matchAll(/^\| `(\w+)(?:\([^`]*\))?`[^|]* \| (.*) \|\r?$/gm)].map(m => [m[1], m[2].replace(/\\\|/g, "|")]));
  const doc = name => {
    if (PLACES[name]) return PLACES[name];
    if (!rows.has(name)) throw new Error(`docs/components/sinth-ui.md has no row for ${name}`);
    return rows.get(name);
  };
  const components = file.components.filter(c => c.exported !== false).map(c => ({ name: c.name, params: c.params.map(p => p.name), doc: doc(c.name) }));
  const functions = FUNCTIONS.map(name => ({ name, signature: new RegExp(`^(?:async )?function ${name}\\(.*\\)`, "m").exec(source)[0], doc: doc(name) }));
  return { components, functions };
}

const list = items => items.map(item => `  ${item},\n`).join("");
const texts = record => `{\n${list(Object.entries(record).map(([key, text]) => `${JSON.stringify(key)}: ${JSON.stringify(text)}`))}}`;
const names = items => `[${items.map(name => JSON.stringify(name)).join(", ")}]`;

function vscode() {
  const ui = library();
  return `export interface ElementDoc {
  name: string;
  tag: string;
  note?: string;
}

export interface UiComponent {
  params: string[];
  doc: string;
}

export const ELEMENTS: readonly ElementDoc[] = [
${list(elements.map(e => JSON.stringify(e)))}];

export const SINTH_UI: Readonly<Record<string, UiComponent>> = {
${list(ui.components.map(c => `${c.name}: { params: ${names(c.params)}, doc: ${JSON.stringify(c.doc)} }`))}};

export const SINTH_UI_FUNCTIONS: Readonly<Record<string, { signature: string; doc: string }>> = {
${list(ui.functions.map(f => `${f.name}: { signature: ${JSON.stringify(f.signature)}, doc: ${JSON.stringify(f.doc)} }`))}};

export const TYPES: readonly string[] = ${names(Object.keys(words.TYPES))};

export const KEYWORD_DOCS: Readonly<Record<string, string>> = ${texts(words.KEYWORDS)};

export const META_KEYS: Readonly<Record<string, string>> = ${texts(words.METADATA)};

export const DIRECTIVES: Readonly<Record<string, string>> = ${texts(words.ATTRIBUTES)};

export const EVENTS: readonly string[] = ${names(EVENTS)};

export const EVENT_MODIFIERS: Readonly<Record<string, string>> = ${texts(words.MODIFIERS)};
`;
}

function ide() {
  const ui = library();
  return `export const SINTH_LANGUAGE_ID = 'sinth'

export interface ElementDoc {
  name: string
  tag: string
  note?: string
}

export const SINTH_ELEMENTS: readonly ElementDoc[] = [
${list(elements.map(e => JSON.stringify(e)))}]

export const SINTH_UI_COMPONENTS: Readonly<Record<string, string>> = {
${list(ui.components.map(c => `${c.name}: ${JSON.stringify(`${c.name}(${c.params.join(", ")})\n\n${c.doc}`)}`))}}

export const SINTH_UI_FUNCTIONS: Readonly<Record<string, string>> = {
${list(ui.functions.map(f => `${f.name}: ${JSON.stringify(`${f.signature.replace(/^(async )?function /, "")}\n\n${f.doc}`)}`))}}

export const SINTH_TYPES: readonly string[] = ${names([...Object.keys(words.TYPES), "int"])}

export const SINTH_KEYWORDS: readonly string[] = ${names([...Object.keys(words.KEYWORDS), "as", "private", "global", "lang", "new", "typeof", "custom-element"])}

export const SINTH_KEYWORD_DOCS: Readonly<Record<string, string>> = ${texts(words.KEYWORDS)}

export const SINTH_CONSTANTS: readonly string[] = ["true", "false", "null", "undefined"]

export const SINTH_META_KEYS: Readonly<Record<string, string>> = ${texts(words.METADATA)}

export const SINTH_DIRECTIVES: Readonly<Record<string, string>> = ${texts(words.ATTRIBUTES)}

export const SINTH_EVENTS: readonly string[] = ${names(EVENTS)}

export const SINTH_EVENT_MODIFIERS: readonly string[] = ${names(Object.keys(words.MODIFIERS))}
`;
}

if (require.main === module) {
  const at = process.argv.indexOf("--ide");
  if (at === -1) fs.writeFileSync(VSCODE, vscode());
  else fs.writeFileSync(path.join(process.argv[at + 1], "src/sinth/constants.ts"), ide());
}

module.exports = { vscode, VSCODE };
