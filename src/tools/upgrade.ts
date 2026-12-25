import * as fs from "fs";
import * as path from "path";
import { Lexer } from "../compiler/lexer";
import { CURRENT_EDITION, Edition, loadConfig } from "../project/config";
import { sinthFiles } from "./files";

export interface Change {
  file: string;
  text: string;
  why: string[];
}

export interface EditionNote {
  edition: Edition;
  changes: string;
  keep: string;
}

export const EDITION_NOTES: readonly EditionNote[] = [
  { edition: 6, changes: "Pages change with a short move, ease and blur when a visitor follows a link", keep: "\"pageTransition\": \"none\"" },
];

const PACKAGE = "@yannosay/sinth";
const TYPE_FOLLOWERS = new Set(["[", "?"]);

export function modernize(source: string): { text: string; why: string[] } {
  const why = new Set<string>();
  const edits: { start: number; end: number; text: string }[] = [];
  const tokens = new Lexer(source, "").tokenize();
  tokens.forEach((token, i) => {
    if (token.kind !== "ident") return;
    const next = tokens[i + 1];
    const before = i ? tokens[i - 1] : undefined;
    const member = before?.kind === "punct" && (before.value === "." || before.value === "?.");
    const typed = (next?.kind === "ident" && !next.newlineBefore) || (next?.kind === "punct" && TYPE_FOLLOWERS.has(next.value) && next.start === token.end);
    const returned = before?.kind === "punct" && before.value === "->";
    if (token.value === "int" && !member && (typed || returned)) {
      edits.push({ start: token.start, end: token.end, text: "num" });
      why.add("int is now num");
    }
    if (token.value === "page" && i === 0 && (next?.kind === "eof" || next?.newlineBefore)) {
      edits.push({ start: token.start, end: next.start, text: "" });
      why.add("the page keyword is gone");
    }
  });
  let text = source;
  for (const e of edits.reverse()) text = text.slice(0, e.start) + e.text + text.slice(e.end);
  return { text, why: [...why] };
}

function insertEdition(text: string): string {
  if (/"edition"\s*:/.test(text)) return text.replace(/("edition"\s*:\s*)\d+/, `$1${CURRENT_EDITION}`);
  const schema = /^(\s*\{\s*?\n?)([ \t]*)("\$schema"\s*:\s*"[^"]*"\s*,?[ \t]*\r?\n?)/.exec(text);
  if (schema) {
    const rest = text.slice(schema[0].length);
    const line = schema[3].replace(/,?\s*$/, "");
    const more = rest.trim() !== "}";
    return `${schema[1]}${schema[2]}${line},\n${schema[2]}"edition": ${CURRENT_EDITION}${more ? ",\n" : "\n"}${rest}`;
  }
  const open = text.indexOf("{");
  const more = text.slice(open + 1).trim() !== "}";
  return `${text.slice(0, open + 1)}\n  "edition": ${CURRENT_EDITION}${more ? "," : "\n"}${text.slice(open + 1)}`;
}

export function planUpgrade(root: string, version: string): { changes: Change[]; notes: EditionNote[] } {
  const changes: Change[] = [];
  const { config, file } = loadConfig(root, "production");
  const notes = EDITION_NOTES.filter(n => n.edition > config.edition);
  const manifest = path.join(root, "package.json");
  if (fs.existsSync(manifest)) {
    const text = fs.readFileSync(manifest, "utf-8");
    const next = text.replace(new RegExp(`("${PACKAGE}"\\s*:\\s*")([~^]?\\d[^"]*)(")`), (_all, a: string, range: string, z: string) => `${a}${/^[~^]/.exec(range)?.[0] ?? ""}${version}${z}`);
    if (next !== text) changes.push({ file: manifest, text: next, why: [`Sinth ${version}`] });
  }
  if (config.edition < CURRENT_EDITION) {
    const target = file ?? path.join(root, "sinth.config.json");
    const text = file ? insertEdition(fs.readFileSync(file, "utf-8")) : `{\n  "edition": ${CURRENT_EDITION}\n}\n`;
    changes.push({ file: target, text, why: [`the defaults of Sinth ${CURRENT_EDITION}`] });
  }
  for (const source of sinthFiles(root, config.outDir)) {
    const before = fs.readFileSync(source, "utf-8");
    let result: ReturnType<typeof modernize>;
    try {
      result = modernize(before);
    } catch {
      continue;
    }
    if (result.text !== before) changes.push({ file: source, ...result });
  }
  return { changes, notes };
}
