import { SinthError } from "../compiler/diagnostics";
import { Lexer, Token } from "../compiler/lexer";
import { parseProgram, parseSinth } from "../compiler/parser";

interface Piece {
  text: string;
  token?: Token;
  lines: number;
  gap: string;
}

const SPACED = new Set(["=", "==", "!=", "<=", ">=", "&&", "||", "??", "+=", "-=", "*=", "/=", "%=", "**=", "??=", "&&=", "||=", "=>", "->", "**", "*", "/", "%", "<", ">", "|"]);
const CONTINUES = new Set([...SPACED, "+", "-", "?", ":", ".", "?.", "and", "or"]);
const NOT_A_VALUE = new Set(["return", "and", "or", "not", "in", "typeof", "await", "else", "throw", "case", "if", "elif", "while", "new"]);
const OPEN = new Set(["(", "[", "{"]);
const CLOSE = new Set([")", "]", "}"]);

function commentsOf(gap: string): { text: string; start: number; end: number }[] {
  const found: { text: string; start: number; end: number }[] = [];
  let i = 0;
  while (i < gap.length) {
    const start = i;
    if (gap.startsWith("--[", i)) {
      let depth = 1;
      i += 3;
      while (depth) {
        if (gap.startsWith("--[", i)) depth++;
        else if (gap.startsWith("]--", i)) depth--;
        else {
          i++;
          continue;
        }
        i += 3;
      }
    } else if (gap.startsWith("/*", i)) i = gap.indexOf("*/", i) + 2;
    else if (gap.startsWith("--", i) || gap.startsWith("//", i)) {
      const end = gap.indexOf("\n", i);
      i = end === -1 ? gap.length : end;
    } else {
      i++;
      continue;
    }
    found.push({ text: gap.slice(start, i).trimEnd(), start, end: i });
  }
  return found;
}

function textOf(token: Token, source: string): string {
  if (token.kind === "punct") return token.value;
  const text = source.slice(token.start, token.end);
  return token.kind === "string" && /^'[^"\\]*'$/.test(text) ? `"${text.slice(1, -1)}"` : text;
}

function piecesOf(source: string, tokens: Token[]): Piece[] {
  const pieces: Piece[] = [];
  let at = 0;
  const add = (text: string, gap: string, token?: Token): void => {
    pieces.push({ text, token, gap, lines: gap.split("\n").length - 1 });
  };
  for (const token of tokens) {
    const gap = source.slice(at, token.start);
    let from = 0;
    for (const comment of commentsOf(gap)) {
      add(comment.text, gap.slice(from, comment.start));
      from = comment.end;
    }
    if (token.kind === "eof") break;
    add(textOf(token, source), gap.slice(from), token);
    at = token.end;
  }
  return pieces;
}

function endsValue(piece: Piece | undefined): boolean {
  const token = piece?.token;
  if (!token || token.kind === "raw") return false;
  if (token.kind === "ident") return !NOT_A_VALUE.has(token.value);
  return token.kind !== "punct" || CLOSE.has(token.value);
}

function isWord(piece: Piece): boolean {
  return !!piece.token && piece.token.kind !== "punct";
}

function spaceBetween(before: Piece, unary: boolean, piece: Piece): string {
  const kept = piece.gap ? " " : "";
  if (!piece.token) return piece.text.startsWith("--[") || piece.text.startsWith("/*") ? kept || " " : piece.gap || " ";
  if (!before.token) return " ";
  const a = before.token.kind === "punct" ? before.token.value : "";
  const b = piece.token.kind === "punct" ? piece.token.value : "";
  if (a === "(" || a === "[" || b === ")" || b === "]" || b === "," || b === ";" || b === ":") return "";
  if (a === "{" || b === "}") return a === "{" && b === "}" ? "" : " ";
  if (a === "," || a === ";") return " ";
  if (unary) return a === b ? " " : "";
  if (a === "..." || a === "!") return "";
  if (a === "." || a === "?." || b === "." || b === "?.") return before.token.kind === "number" ? kept : "";
  if (SPACED.has(a) || SPACED.has(b)) return " ";
  if (a === "+" || a === "-") return " ";
  if (b === "+" || b === "-") return " ";
  if (b === "{" || a === ":") return " ";
  if (a === "?") return before.gap ? " " : kept;
  return isWord(piece) && (isWord(before) || a === "}" || a === ")") ? " " : kept;
}

function isChoice(pieces: Piece[], i: number): boolean {
  const next = pieces[i + 1] as Piece | undefined;
  if (pieces[i].token?.kind !== "punct" || pieces[i].text !== "?" || !next?.token) return false;
  if (pieces[i].gap || pieces[i].lines) return true;
  return next.token.kind !== "ident" && (next.token.kind !== "punct" || ["(", "[", "-", "!"].includes(next.text));
}

function isHyphenKey(pieces: Piece[], i: number): boolean {
  const tight = (n: number): boolean => !!pieces[n]?.token && !pieces[n].gap;
  if (!tight(i)) return false;
  let first = i;
  while (first > 0 && tight(first) && (pieces[first].text === "-" || pieces[first - 1].text === "-")) first--;
  if (first === i || pieces[first].token?.kind !== "ident") return false;
  const before = pieces[first - 1] as Piece | undefined;
  let last = i;
  while (tight(last + 1) && (pieces[last + 1].text === "-" || pieces[last].text === "-")) last++;
  return pieces[last + 1]?.text === ":" || (!!before && ["(", ","].includes(before.text));
}

function startsNote(text: string, i: number): boolean {
  return (i === 0 || /\s/.test(text[i - 1])) && /^(?:\/\/|--(?:\s|$))/.test(text.slice(i, i + 3));
}

function tidyStyle(text: string): string {
  let out = "";
  let quote = "";
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quote) {
      if (c === "\\") out += text[i++];
      else if (c === quote) quote = "";
    } else if (text.startsWith("/*", i) || startsNote(text, i)) return out + text.slice(i);
    else if (c === "\"" || c === "'" || c === "`") {
      quote = c;
      if (out.endsWith(":")) out += " ";
    } else if (c === "{" && /[^\s#({]$/.test(out)) out += " ";
    out += text[i];
  }
  return out;
}

function indentStyle(raw: string, base: number, unit: string): string {
  const lines = raw.split("\n");
  let depth = 0;
  let quote = "";
  let comment = false;
  const out: string[] = [];
  lines.forEach((line, n) => {
    const text = line.trim();
    const inside = comment || quote;
    const closers = /^[})\]]*/.exec(text)?.[0].length ?? 0;
    if (inside) out.push(line.trimEnd());
    else if (!text) {
      if (out[out.length - 1] !== "" && !/[{([]$/.test(out[out.length - 1] ?? "")) out.push("");
    } else {
      if (closers && out[out.length - 1] === "") out.pop();
      out.push(n === 0 ? tidyStyle(text) : unit.repeat(Math.max(0, base + depth - closers)) + tidyStyle(text));
    }
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (comment) {
        if (text.startsWith("*/", i)) comment = false;
      } else if (quote) {
        if (c === "\\") i++;
        else if (c === quote) quote = "";
      } else if (text.startsWith("/*", i)) comment = true;
      else if (startsNote(text, i)) break;
      else if (c === "\"" || c === "'" || c === "`") quote = c;
      else if (OPEN.has(c)) depth++;
      else if (CLOSE.has(c)) depth--;
    }
    if (quote && quote !== "`") quote = "";
  });
  return out.join("\n");
}

function shiftScript(raw: string, base: number, unit: string): string {
  if (/[`]|\/\*/.test(raw)) return raw;
  const lines = raw.split("\n");
  const own = (line: string): number => /^\s*/.exec(line)?.[0].length ?? 0;
  const inner = lines.slice(1, -1).filter(line => line.trim());
  const least = Math.min(...inner.map(own));
  return lines.map((line, n) => {
    if (n === 0) return line.trimEnd();
    if (!line.trim()) return "";
    return n === lines.length - 1 && line.trim() === "}" ? unit.repeat(base) + "}" : unit.repeat(base + 1) + line.slice(least).trimEnd();
  }).join("\n");
}

function layout(source: string, tokens: Token[], unit: string): string {
  const pieces = piecesOf(source, tokens);
  const open: number[] = [];
  const brackets: string[] = [];
  let out = "";
  let level = 0;
  let closed: number | undefined;
  let unary = false;
  let tag = false;
  let choices: number[] = [];
  let rawKind = "";
  pieces.forEach((piece, i) => {
    const before = pieces[i - 1] as Piece | undefined;
    const value = piece.token?.kind === "punct" || piece.token?.kind === "ident" ? piece.token.value : "";
    if (!before || piece.lines) {
      const code = pieces.slice(0, i).reverse().find(p => p.token);
      const last = code?.token?.kind === "punct" || code?.token?.kind === "ident" ? code.token.value : "";
      const next = pieces.slice(i).find(p => p.token);
      const nextValue = next?.token?.kind === "punct" || next?.token?.kind === "ident" ? next.token.value : "";
      if (CLOSE.has(value)) {
        let at = open.length - 1;
        for (let j = i + 1; at > 0 && pieces[j]?.token && !pieces[j].lines && CLOSE.has(pieces[j].text); j++) at--;
        level = open[at] ?? 0;
      } else {
        const continued = CONTINUES.has(last) || (CONTINUES.has(nextValue) && !(nextValue === "-" && !piece.gap));
        level = (open.length ? open[open.length - 1] + 1 : 0) + (continued && (!open.length || brackets[brackets.length - 1] === "{") ? 1 : 0);
      }
      if (before) {
        const blank = piece.lines > 1 && !OPEN.has(before.text) && !CLOSE.has(value);
        out = out.trimEnd() + (blank ? "\n\n" : "\n");
      }
      out += unit.repeat(level);
    } else if (isChoice(pieces, i) || (value === ":" && choices.includes(open.length)) || (before.text === "?" && isChoice(pieces, i - 1))) out += " ";
    else if (!tag && !isHyphenKey(pieces, i)) out += spaceBetween(before, unary, piece);

    if (piece.token?.kind === "raw") out += rawKind === "style" ? indentStyle(piece.text, level, unit) : shiftScript(piece.text, level, unit);
    else out += piece.text;
    if (value === "style" || value === "script") rawKind = value;
    if (value === "<" && before?.token?.value === "as") tag = true;
    else if (value === ">") tag = false;
    if (!piece.token) return;
    if (isChoice(pieces, i)) choices.push(open.length);
    else if (value === ":" && choices.includes(open.length)) choices.splice(choices.lastIndexOf(open.length), 1);
    else if (value === "," || value === ";" || CLOSE.has(value)) choices = choices.filter(depth => depth < open.length);
    unary = (value === "-" || value === "+") && !endsValue(before?.token ? before : pieces.slice(0, i).reverse().find(p => p.token));
    if (OPEN.has(value)) {
      open.push(closed ?? level);
      brackets.push(value);
    } else if (CLOSE.has(value)) brackets.pop();
    closed = CLOSE.has(value) ? open.pop() : undefined;
  });
  return out.trimEnd() + "\n";
}

function meaning(source: string, file: string): string {
  let parsed: unknown;
  try {
    parsed = parseSinth(source, file);
  } catch (err) {
    try {
      parsed = parseProgram(source, file);
    } catch {
      throw err;
    }
  }
  const comments = piecesOf(source, new Lexer(source, file).tokenize()).filter(piece => !piece.token).map(piece => piece.text);
  const text = JSON.stringify(parsed, (key: string, value: unknown) => {
    if (key === "loc" || key === "end" || key === "source" && typeof value === "string" && value === source) return undefined;
    if (key === "raw" && typeof value === "string") return value.replace(/\s+/g, "");
    if (value instanceof Set || value instanceof Map) return [...value];
    return value;
  });
  return text + comments.join("\n");
}

export interface FormatOptions {
  indent?: string;
}

export function format(source: string, file = "input.sinth", options: FormatOptions = {}): string {
  const windows = source.includes("\r\n");
  const text = source.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  if (!text.trim()) return "";
  const before = meaning(text, file);
  const result = layout(text, new Lexer(text, file).tokenize(), options.indent ?? "  ");
  if (meaning(result, file) !== before) throw new SinthError("E1211", "This file cannot be formatted without changing its meaning, so it was left alone", { file, line: 1, col: 1 }, "Please report it with the file: https://github.com/Yannosay/sinth/issues");
  return windows ? result.replace(/\n/g, "\r\n") : result;
}
