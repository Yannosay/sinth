import * as crypto from "crypto";
import * as fs from "fs";
import * as path from "path";
import * as readline from "readline";
import { pathToFileURL } from "url";
import { inspect } from "util";
import { TypeDecl } from "../compiler/ast";
import { compileProgram, Known } from "../compiler/codegen";
import { SinthError } from "../compiler/diagnostics";
import { JS_GLOBALS } from "../compiler/globals";
import { parseProgram } from "../compiler/parser";
import { nativeImport } from "../project/native-import";
import { bundleProgram, programProject, scratchDir } from "../project/program";
import { Project, PROGRAM_OPTIONS } from "../project/project";
import { c, printDiagnostic } from "./ui";

type Values = Record<string, unknown>;
type Runner = (known: Values, runtime: unknown) => Promise<unknown>;

const AsyncFunction = (async () => undefined).constructor as new (...args: string[]) => Runner;
const WORDS = ["var", "const", "computed", "function", "async function", "if", "elif", "else", "for", "while", "match", "try", "catch", "return", "import", "type", "print", "true", "false", "null", "and", "or", "not"];

export function unfinished(source: string, err: unknown): boolean {
  if (!(err instanceof SinthError) || !err.diagnostic.loc) return false;
  const { line, col } = err.diagnostic.loc;
  const lines = source.split("\n");
  const at = lines.slice(0, line - 1).reduce((n, l) => n + l.length + 1, 0) + col - 1;
  return at >= source.trimEnd().length;
}

export class Session {
  private known: Known = new Map();
  private types: TypeDecl[] = [];
  private readonly values: Values = {};
  private runtime: unknown;

  constructor(private readonly project: Project, private readonly file: string) {}

  names(): string[] {
    return [...this.known.keys()];
  }

  private async module(source: string): Promise<Record<string, unknown>> {
    const { code } = await bundleProgram(this.project, source, path.dirname(this.file), false);
    const dir = scratchDir(this.project.root);
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, `${crypto.randomUUID()}.mjs`);
    fs.writeFileSync(file, code);
    try {
      return await nativeImport(pathToFileURL(file).href);
    } finally {
      fs.rmSync(file, { force: true });
    }
  }

  async run(source: string): Promise<unknown> {
    const parsed = parseProgram(source, this.file);
    const declared = new Set(parsed.types.map(t => t.name));
    const types = [...this.types.filter(t => !declared.has(t.name)), ...parsed.types];
    parsed.types = types;
    this.project.invalidate();
    const imports = this.project.resolveImports(parsed);
    for (const imp of imports) if (imp.kind === "sinth") this.project.compile(imp.specifier);
    const known: Known = new Map(this.known);
    const { js, imports: importSource } = compileProgram(parsed, imports, PROGRAM_OPTIONS, known);
    this.runtime ??= (await this.module('export * as runtime from "sinth-runtime";')).runtime;
    const kept = importSource ? (await this.module(importSource)).$$kept as object : {};
    const names = [...Object.keys(kept), ...parsed.functions.map(f => f.name), ...(parsed.program ?? []).flatMap(s => (s.k === "var" ? [s.decl.name] : []))];
    for (const name of names) delete this.values[name];
    Object.defineProperties(this.values, Object.fromEntries(Object.entries(Object.getOwnPropertyDescriptors(kept)).map(([k, d]) => [k, { ...d, configurable: true }])));
    const value = await new AsyncFunction("$$known", "$$", js)(this.values, this.runtime);
    this.known = known;
    this.types = types;
    return value;
  }
}

const HELP = `
  Type a statement or an expression. Variables, functions, types and imports stay until you leave.
  A line that is not finished yet continues on the next one.

  .clear   forget everything
  .exit    leave (or Ctrl+D)
`;

export async function replCommand(): Promise<number> {
  const file = path.resolve("repl.sinth");
  const project = programProject(file);
  let session = new Session(project, file);
  const terminal = !!process.stdin.isTTY && !!process.stdout.isTTY;
  const colors = terminal && !process.env.NO_COLOR;
  const complete = (line: string): [string[], string] => {
    const word = /[A-Za-z_$][\w$]*$/.exec(line)?.[0] ?? "";
    if (!word || line.slice(0, -word.length).endsWith(".")) return [[], word];
    return [[...new Set([...session.names(), ...WORDS, ...JS_GLOBALS])].filter(n => n.startsWith(word)).sort(), word];
  };
  const input = readline.createInterface({ input: process.stdin, output: terminal ? process.stdout : undefined, terminal, completer: complete, historySize: 500, removeHistoryDuplicates: true });
  let pending = "";
  const ask = (): void => {
    if (!terminal) return;
    input.setPrompt(pending ? c.gray("    … ") : c.violet("sinth ") + c.gray("› "));
    input.prompt();
  };
  input.on("SIGINT", () => {
    if (!pending && !input.line) {
      input.close();
      return;
    }
    pending = "";
    process.stdout.write("\n");
    input.write(null, { ctrl: true, name: "e" });
    input.write(null, { ctrl: true, name: "u" });
    ask();
  });
  ask();
  for await (const line of input) {
    const command = pending ? "" : line.trim();
    if (command === ".exit") break;
    if (command === ".help") console.log(HELP);
    else if (command === ".clear") session = new Session(project, file);
    else if (/^\.[a-z]+$/.test(command)) console.log(c.gray(`Unknown command ${command}. Type .help`));
    else if (pending || command) {
      const source = pending + line + "\n";
      pending = "";
      try {
        const value = await session.run(source);
        if (value !== undefined) console.log(inspect(value, { colors, depth: 5 }));
      } catch (err) {
        if (line.trim() && unfinished(source, err)) pending = source;
        else if (err instanceof SinthError) printDiagnostic(err.diagnostic);
        else console.error(c.red(err instanceof Error ? `${err.name}: ${err.message}` : `Threw ${inspect(err)}`));
      }
    }
    ask();
  }
  input.close();
  if (pending) {
    try {
      parseProgram(pending, file);
    } catch (err) {
      if (err instanceof SinthError) printDiagnostic(err.diagnostic);
    }
    return 1;
  }
  return 0;
}
