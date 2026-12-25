import * as crypto from "crypto";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { Diagnostic, SinthError } from "../compiler/diagnostics";
import { buildProgram, programProject, runProgram } from "../project/program";
import { Project, TEST_FILE } from "../project/project";
import type { TestResult } from "../project/suite-runner";
import { ParsedArgs } from "./args";
import { c, formatBytes, formatMs, log, printDiagnostic } from "./ui";

const SKIPPED_FOLDERS = new Set(["node_modules", "dist", "src-tauri"]);

export interface TestFileResult {
  file: string;
  tests: TestResult[];
  output: string;
  error?: Diagnostic;
}

function readProgram(file: string): string {
  if (!fs.existsSync(file)) throw new SinthError("E1210", `File not found: ${path.relative(process.cwd(), file)}`);
  if (fs.statSync(file).isDirectory()) throw new SinthError("E1210", `${path.relative(process.cwd(), file) || "."} is a folder, not a program`);
  if (!file.endsWith(".sinth")) throw new SinthError("E1210", `${path.basename(file)} is not a .sinth file`);
  return fs.readFileSync(file, "utf-8");
}

async function sourceOf(args: ParsedArgs): Promise<{ file: string; source: string; rest: string[] }> {
  if (typeof args.flags.eval === "string") return { file: path.resolve("eval.sinth"), source: args.flags.eval, rest: args.positionals };
  const [name, ...rest] = args.positionals;
  if (name === "-") {
    const parts: Buffer[] = [];
    for await (const part of process.stdin) parts.push(Buffer.from(part as Uint8Array));
    return { file: path.resolve("stdin.sinth"), source: Buffer.concat(parts).toString("utf-8"), rest };
  }
  if (!name) throw new SinthError("E1210", "Which program should run?", undefined, "Usage: sinth run hello.sinth");
  const file = path.resolve(name);
  return { file, source: readProgram(file), rest };
}

function watchFiles(files: () => string[], changed: () => void): void {
  const seen = new Map<string, number>();
  const stamp = (f: string): number => {
    try {
      return fs.statSync(f).mtimeMs;
    } catch {
      return 0;
    }
  };
  const look = (): boolean => {
    let different = false;
    for (const f of files()) {
      const now = stamp(f);
      if (seen.has(f) && seen.get(f) !== now) different = true;
      seen.set(f, now);
    }
    return different;
  };
  look();
  setInterval(() => {
    if (look()) changed();
  }, 250);
}

function showProblem(err: unknown): void {
  if (err instanceof SinthError) printDiagnostic(err.diagnostic);
  else log.error((err as Error).stack ?? String(err));
}

export async function runCommand(args: ParsedArgs): Promise<number> {
  const first = await sourceOf(args);
  const project = programProject(first.file);
  let files = [first.file];
  const start = async (source: string, signal?: AbortSignal): Promise<number> => {
    const program = await buildProgram(project, first.file, source);
    files = program.files;
    for (const w of program.warnings) printWarning(w);
    if (signal?.aborted) return 1;
    return (await runProgram(project, program, { args: first.rest, signal })).code;
  };
  if (!args.flags.watch) return start(first.source);
  if (args.flags.eval !== undefined || args.positionals[0] === "-") throw new SinthError("E1210", "--watch needs a file");
  let current: AbortController;
  let running = Promise.resolve();
  const again = (): void => {
    current?.abort();
    const mine = (current = new AbortController());
    running = running.then(async () => {
      if (mine.signal.aborted) return;
      project.invalidate();
      try {
        const code = await start(readProgram(first.file), mine.signal);
        if (!mine.signal.aborted) console.error(c.gray(`\n${code ? `Ended with code ${code}` : "Finished"}. Waiting for changes, Ctrl+C to stop`));
      } catch (err) {
        showProblem(err);
      }
    });
  };
  again();
  watchFiles(() => files, () => {
    console.error(c.gray("\nChanged, running again\n"));
    again();
  });
  return -1;
}

function printWarning(d: Diagnostic): void {
  if (d.severity === "warning") console.error(`${c.yellow(`warning[${d.code}]`)} ${d.message}${d.loc ? c.gray(` ${path.relative(process.cwd(), d.loc.file)}:${d.loc.line}`) : ""}`);
}

export async function compileCommand(args: ParsedArgs): Promise<number> {
  const [name] = args.positionals;
  if (!name) throw new SinthError("E1210", "Which program should be compiled?", undefined, "Usage: sinth compile tool.sinth --out tool.mjs");
  const file = path.resolve(name);
  const project = programProject(file);
  const program = await buildProgram(project, file, readProgram(file), false);
  for (const w of program.warnings) printWarning(w);
  const { code } = program;
  const out = path.resolve(String(args.flags.out ?? file.replace(/\.sinth$/, ".mjs")));
  if (out === file) throw new SinthError("E1210", "--out would replace the program itself");
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, `#!/usr/bin/env node\n${code}`, { mode: 0o755 });
  log.success(`Wrote ${c.cyan(path.relative(process.cwd(), out))} ${c.gray(`(${formatBytes(Buffer.byteLength(code))}, runs with node)`)}`);
  return 0;
}

export function findTestFiles(root: string, outDir: string, patterns: string[]): string[] {
  const found: string[] = [];
  const walk = (dir: string): void => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, e.name);
      if (e.isDirectory()) {
        if (!SKIPPED_FOLDERS.has(e.name) && !e.name.startsWith(".") && full !== outDir) walk(full);
      } else if (TEST_FILE.test(e.name)) found.push(full);
    }
  };
  walk(root);
  const wanted = patterns.map(p => p.replace(/\\/g, "/").replace(/^\.\//, ""));
  return found.sort().filter(f => !wanted.length || wanted.some(w => path.relative(root, f).split(path.sep).join("/").includes(w)));
}

async function runTestFile(project: Project, file: string, timeout: number, only: string): Promise<TestFileResult & { files: string[] }> {
  let files = [file];
  try {
    const program = await buildProgram(project, file, readProgram(file));
    files = program.files;
    const marker = `sinth-test-${crypto.randomUUID()}:`;
    const { output, code } = await runProgram(project, program, { runner: path.join(__dirname, "..", "project", "suite-runner.js"), args: [marker, String(timeout), only], capture: true });
    const at = output.lastIndexOf(marker);
    if (at < 0) return { file, files, tests: [{ name: "", status: "failed", ms: 0, message: `The program ended with code ${code} before its tests were done` }], output: output.trim() };
    const rest = output.slice(at + marker.length);
    const end = rest.indexOf("\n");
    return { file, files, tests: JSON.parse(rest.slice(0, end)) as TestResult[], output: (output.slice(0, at) + rest.slice(end + 1)).trim() };
  } catch (err) {
    if (!(err instanceof SinthError)) throw err;
    return { file, files, tests: [], output: "", error: err.diagnostic };
  }
}

export async function runTests(project: Project, files: string[], options: { timeout: number; only?: string }, done: (result: TestFileResult) => void = () => undefined): Promise<{ results: TestFileResult[]; files: string[] }> {
  const results: TestFileResult[] = new Array<TestFileResult>(files.length);
  const used = new Set<string>();
  let next = 0;
  const worker = async (): Promise<void> => {
    for (let i = next++; i < files.length; i = next++) {
      const { files: read, ...result } = await runTestFile(project, files[i], options.timeout, options.only ?? "");
      for (const f of read) used.add(f);
      results[i] = result;
      done(result);
    }
  };
  await Promise.all(Array.from({ length: Math.min(files.length, Math.max(1, Math.min(8, os.cpus().length - 1))) }, worker));
  return { results, files: [...used] };
}

function indent(text: string, by: string): string {
  return text.split("\n").map(l => by + l).join("\n");
}

function printTestFile(root: string, r: TestFileResult): void {
  const failed = r.error || r.tests.some(t => t.status === "failed");
  const name = path.relative(root, r.file).split(path.sep).join("/");
  const ms = r.tests.reduce((n, t) => n + t.ms, 0);
  console.log(`  ${failed ? c.red("✗") : r.tests.length ? c.green("✓") : c.yellow("–")} ${c.bold(name)} ${c.gray(r.tests.length ? `${r.tests.length} test${r.tests.length === 1 ? "" : "s"}, ${formatMs(ms)}` : r.error ? "" : "no tests")}`);
  if (r.error) printDiagnostic(r.error);
  for (const t of r.tests) {
    if (t.status !== "failed") continue;
    console.log(`\n    ${c.red("✗")} ${t.name || "The file could not run"}`);
    console.log(indent(t.message ?? "", "      "));
    if (t.at) console.log(c.gray(`      at ${path.relative(root, t.at.file).split(path.sep).join("/")}:${t.at.line}`));
    console.log();
  }
  if (failed && r.output) console.log(`${c.gray("    Output")}\n${indent(r.output, "      ")}\n`);
}

export async function testCommand(args: ParsedArgs, project: Project): Promise<number> {
  const timeout = Number(args.flags.timeout ?? 5000);
  if (!(timeout > 0)) throw new SinthError("E1202", "--timeout needs a number of milliseconds above 0");
  const options = { timeout, only: args.flags.only as string | undefined };
  const find = (): string[] => findTestFiles(project.root, project.config.outDir, args.positionals);
  const once = async (): Promise<{ code: number; files: string[] }> => {
    const files = find();
    if (args.flags.json) {
      const { results } = await runTests(project, files, options);
      process.stdout.write(JSON.stringify({ version: 1, files: results.map(r => ({ ...r, file: path.relative(project.root, r.file).split(path.sep).join("/") })) }) + "\n");
      return { code: results.some(r => r.error || r.tests.some(t => t.status === "failed")) ? 1 : 0, files };
    }
    if (!files.length) {
      log.warn(args.positionals.length ? `No test file matches ${args.positionals.join(", ")}` : "No tests yet. Put them into files ending in .test.sinth");
      return { code: args.positionals.length ? 1 : 0, files };
    }
    const started = Date.now();
    const { results, files: used } = await runTests(project, files, options, r => printTestFile(project.root, r));
    const count = (status: TestResult["status"]): number => results.reduce((n, r) => n + r.tests.filter(t => t.status === status).length, 0);
    const failed = count("failed") + results.filter(r => r.error).length;
    const parts = [failed && c.red(`${failed} failed`), c.green(`${count("passed")} passed`), count("skipped") && c.yellow(`${count("skipped")} skipped`)].filter(Boolean);
    console.log(`\n  ${parts.join(c.gray(", "))} ${c.gray(`in ${files.length} file${files.length === 1 ? "" : "s"}, ${formatMs(Date.now() - started)}`)}\n`);
    if (options.only && !count("passed") && !failed) {
      log.warn(`No test name contains "${options.only}"`);
      return { code: 1, files: used };
    }
    return { code: failed ? 1 : 0, files: used };
  };
  if (!args.flags.watch) return (await once()).code;
  let used = (await once()).files;
  let busy = Promise.resolve();
  console.log(c.gray("  Waiting for changes, Ctrl+C to stop"));
  watchFiles(() => [...new Set([...used, ...find()])], () => {
    busy = busy.then(async () => {
      project.invalidate();
      console.log();
      try {
        used = (await once()).files;
      } catch (err) {
        showProblem(err);
      }
    });
  });
  return -1;
}
