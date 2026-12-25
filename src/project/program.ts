import { spawn } from "child_process";
import * as crypto from "crypto";
import * as esbuild from "esbuild";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { compileProgram } from "../compiler/codegen";
import { Diagnostic, SinthError } from "../compiler/diagnostics";
import { parseProgram } from "../compiler/parser";
import { withMap } from "../compiler/source-map";
import { esbuildErrorToSinth, sinthPlugin } from "./build";
import { DEFAULT_CONFIG, loadConfig, realRoot } from "./config";
import { loadEnv } from "./env";
import { Project, PROGRAM_OPTIONS } from "./project";
import { serverModule } from "./server-module";

export interface Program {
  code: string;
  warnings: Diagnostic[];
  files: string[];
}

export function programProject(file: string): Project {
  for (let dir = path.dirname(path.resolve(file)); ; dir = path.dirname(dir)) {
    if (fs.existsSync(path.join(dir, "sinth.config.json"))) return new Project(dir, loadConfig(dir, "development").config, false);
    if (fs.existsSync(path.join(dir, "package.json")) || path.dirname(dir) === dir) break;
  }
  const root = realRoot(path.dirname(path.resolve(file)));
  const config = { ...DEFAULT_CONFIG, sourcemap: true, srcDir: root, outDir: path.join(root, "dist"), pagesDir: path.join(root, "pages"), publicDir: path.join(root, "public"), libraryPaths: [path.join(root, "libraries")] };
  return new Project(root, config, false);
}

export async function buildProgram(project: Project, file: string, source: string, sourcemap = true): Promise<Program> {
  const abs = path.resolve(file);
  const parsed = parseProgram(source, abs);
  const imports = project.resolveImports(parsed);
  const files = new Set([abs]);
  const warnings: Diagnostic[] = [];
  for (const imp of imports) {
    if (imp.kind !== "sinth") continue;
    project.compile(imp.specifier);
    for (const f of project.moduleGraph(imp.specifier)) {
      files.add(f);
      warnings.push(...project.compile(f).diagnostics.warnings);
    }
  }
  const { js, map, diagnostics } = compileProgram(parsed, imports, PROGRAM_OPTIONS);
  warnings.push(...diagnostics.warnings);
  const bundled = await bundleProgram(project, withMap(js, map), path.dirname(abs), sourcemap);
  for (const f of bundled.files) files.add(f);
  return { code: bundled.code, warnings, files: [...files] };
}

export async function bundleProgram(project: Project, source: string, dir: string, sourcemap = true): Promise<{ code: string; files: string[] }> {
  const entries = new Map([["program", source]]);
  let result: esbuild.BuildResult<{ write: false; metafile: true }>;
  try {
    result = await esbuild.build({
      entryPoints: { program: "sinth-entry:program" }, bundle: true, write: false, metafile: true, platform: "node", format: "esm", target: "node20", packages: "external", outdir: "out",
      sourcemap: sourcemap && "inline", logLevel: "silent", charset: "utf8", absWorkingDir: project.root, plugins: [...(sourcemap ? [serverModule] : []), sinthPlugin(project, entries, false, undefined, dir)],
      banner: { js: 'import { createRequire as $$createRequire } from "node:module";\nconst require = $$createRequire(import.meta.url);' },
      loader: { ".md": "text", ".txt": "text", ".svg": "text" }, define: { "process.env.NODE_ENV": '"development"' },
    });
  } catch (err) {
    throw esbuildErrorToSinth(err, project);
  }
  const files: string[] = [];
  for (const input of Object.keys(result.metafile.inputs)) {
    const at = path.resolve(project.root, input.replace(/^[a-z-]+:/, ""));
    if (!input.startsWith("sinth-") && fs.existsSync(at)) files.push(at);
  }
  const code = result.outputFiles.find(f => f.path.endsWith(".js"))?.text ?? "";
  return { code, files };
}

let privateDir: string | undefined;

function temporaryDir(): string {
  if (privateDir && fs.existsSync(privateDir)) return privateDir;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sinth-"));
  process.once("exit", () => fs.rmSync(dir, { recursive: true, force: true }));
  return (privateDir = dir);
}

export function writeScratch(root: string, code: string): string {
  const name = `${crypto.randomUUID()}.mjs`;
  for (let dir = root; ; dir = path.dirname(dir)) {
    const modules = path.join(dir, "node_modules");
    const outside = path.dirname(dir) === dir;
    if (!outside && !fs.existsSync(modules)) continue;
    const target = path.join(outside ? temporaryDir() : path.join(modules, ".sinth"), name);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, code, { flag: "wx", mode: 0o600 });
    return target;
  }
}

export interface RunOptions {
  args?: string[];
  runner?: string;
  capture?: boolean;
  signal?: AbortSignal;
}

export async function runProgram(project: Project, program: Program, options: RunOptions = {}): Promise<{ code: number; output: string }> {
  const file = writeScratch(project.root, program.code);
  try {
    return await new Promise((resolve, reject) => {
      const child = spawn(process.execPath, ["--enable-source-maps", ...(options.runner ? [options.runner] : []), file, ...(options.args ?? [])], {
        stdio: options.capture ? ["ignore", "pipe", "pipe"] : "inherit", windowsHide: true, env: { ...loadEnv(project.root, "development"), ...process.env },
      });
      const parts: Buffer[] = [];
      child.stdout?.on("data", (d: Buffer) => parts.push(d));
      child.stderr?.on("data", (d: Buffer) => parts.push(d));
      const stop = (): void => { child.kill(); };
      const ignore = (): void => undefined;
      options.signal?.addEventListener("abort", stop, { once: true });
      if (!options.capture) process.on("SIGINT", ignore);
      child.on("error", err => reject(new SinthError("E0616", `Could not start the program: ${err.message}`)));
      child.on("close", (code, signal) => {
        process.off("SIGINT", ignore);
        options.signal?.removeEventListener("abort", stop);
        resolve({ code: code ?? (signal === "SIGINT" ? 130 : 1), output: Buffer.concat(parts).toString("utf-8") });
      });
    });
  } finally {
    fs.rmSync(file, { force: true });
  }
}
