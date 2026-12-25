import * as fs from "fs";
import * as path from "path";
import * as readline from "readline";
import { Diagnostic, setDisplayRoot, SinthError, suggest } from "../compiler/diagnostics";
import { buildProject, checkProject, findFetches } from "../project/build";
import { loadConfig, Platform, PLATFORMS, realRoot } from "../project/config";
import { Project } from "../project/project";
import { LOCK_FILE, updateLock } from "../project/remote";
import { deploy } from "../deploy/cloudflare";
import { startDevServer } from "../server/dev";
import { startPreview, startServer } from "../server/preview";
import { FUNCTIONS_DIR, FunctionsHost, scanFunctions } from "../server/functions";
import { openApi } from "../server/openapi";
import type { LogFormat } from "../server/site";
import { FlagSpec, parseArgs, ParsedArgs } from "./args";
import { componentTemplate, pageTemplate, TemplateName, TEMPLATES, templateFiles } from "./templates";
import { brand, c, formatBytes, formatMs, log, printDiagnostic, table } from "./ui";
import { installSkill } from "./skill";
import { desktopInit, desktopRun } from "./desktop";
import { startUpdateCheck } from "./update-check";
import { compileCommand, runCommand, testCommand } from "./program";
import { replCommand } from "./repl";

const VERSION = (JSON.parse(fs.readFileSync(path.join(__dirname, "..", "..", "package.json"), "utf-8")) as { version: string }).version;

interface Command {
  summary: string;
  usage: string;
  flags: Record<string, FlagSpec>;
  passThrough?: boolean;
  run(args: ParsedArgs): Promise<number>;
}

const ROOT_FLAG: Record<string, FlagSpec> = {
  root: { type: "string", description: "Project root (default: current directory)" },
};

function countWarnings(list: Diagnostic[]): number {
  return list.filter(d => d.severity === "warning").length;
}

function projectRoot(args: ParsedArgs): string {
  return realRoot(String(args.flags.root ?? process.cwd()));
}

function portFlag(args: ParsedArgs, fallback: number, env?: string): number {
  const port = Number(args.flags.port ?? (env || fallback));
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new SinthError("E1202", `'${args.flags.port ?? env}' is not a port number (0-65535)`);
  return port;
}

function openProject(args: ParsedArgs, mode: "development" | "production"): Project {
  const root = projectRoot(args);
  setDisplayRoot(root);
  const { config, warnings } = loadConfig(root, mode);
  for (const w of warnings) log.warn(w);
  if (typeof args.flags.out === "string") config.outDir = path.resolve(root, args.flags.out);
  if (args.flags.minify !== undefined) config.minify = !!args.flags.minify;
  if (args.flags.sourcemap !== undefined) config.sourcemap = !!args.flags.sourcemap;
  if (typeof args.flags.platform === "string") {
    const platform = args.flags.platform as Platform;
    if (!PLATFORMS.includes(platform)) throw new SinthError("E0900", `Unknown platform '${args.flags.platform}'`, undefined, `Use one of: ${PLATFORMS.join(", ")}`);
    config.platform = platform;
  }
  return new Project(root, config, mode === "development");
}

const commands: Record<string, Command> = {
  dev: {
    summary: "Start the dev server with hot reload",
    usage: "sinth dev [--port 3000] [--strict-port] [--host [address]] [--open]",
    flags: {
      ...ROOT_FLAG,
      port: { type: "number", alias: "p", description: "Port to listen on" },
      host: { type: "string", description: "Expose on the network (default address 0.0.0.0)", optionalValue: "0.0.0.0" },
      open: { type: "boolean", alias: "o", description: "Open the browser" },
      "strict-port": { type: "boolean", description: "Fail if the port is taken instead of using the next free one" },
    },
    async run(args) {
      console.log(`\n  ${brand("dev", VERSION)}`);
      const project = openProject(args, "development");
      const update = startUpdateCheck(VERSION);
      await startDevServer(project, {
        port: portFlag(args, project.config.port),
        host: String(args.flags.host ?? project.config.host),
        open: !!args.flags.open,
        strictPort: !!args.flags["strict-port"],
      });
      setTimeout(() => {
        const msg = update();
        if (msg) console.log(`  ${msg}\n`);
      }, 1600).unref();
      return -1;
    },
  },
  build: {
    summary: "Build the site for production",
    usage: "sinth build [--out dist] [--platform name] [--report [file]] [--no-minify] [--sourcemap]",
    flags: {
      ...ROOT_FLAG,
      out: { type: "string", description: "Output directory" },
      minify: { type: "boolean", description: "Minify output (default: on)" },
      sourcemap: { type: "boolean", description: "Emit source maps" },
      locked: { type: "boolean", description: "Fail when 'import fetch' data is not saved in sinth.lock.json (for CI)" },
      verbose: { type: "boolean", description: "List every page, even on large sites" },
      platform: { type: "string", description: "Override \"platform\" from sinth.config.json" },
      report: { type: "string", description: "Write a JSON report of packages, licenses, hosts, sizes and checksums", optionalValue: ".sinth/report.json" },
    },
    async run(args) {
      console.log(`\n  ${brand("build", VERSION)}\n`);
      const update = startUpdateCheck(VERSION);
      const project = openProject(args, "production");
      project.remote.lockedOnly = !!args.flags.locked;
      const out = await buildProject(project, { write: true });
      for (const w of out.warnings) printDiagnostic(w);
      const rows: string[][] = [];
      const LIMIT = 40;
      const listed = args.flags.verbose || out.pages.length <= LIMIT ? out.pages : out.pages.slice(0, LIMIT - 10);
      for (const p of listed) {
        const size = out.transferSize(p);
        rows.push([
          c.cyan(p.page.route),
          c.gray(p.onRequest ? "on request" : p.page.outFile),
          "html " + formatBytes(size.html),
          !size.js ? c.green("no js") : p.interactive ? c.yellow("js " + formatBytes(size.js)) : c.green("router " + formatBytes(size.js)),
          size.css ? c.magenta("css " + formatBytes(size.css)) : "",
        ]);
      }
      console.log(table(rows.map(r => ["  " + r[0], ...r.slice(1)])));
      if (listed.length < out.pages.length) console.log(c.gray(`  ... and ${out.pages.length - listed.length} more (use --verbose to list all)`));
      console.log(c.gray("  Sizes are what a visitor downloads to open the page, gzipped"));
      const total = [...out.files.values()].reduce((n, f) => n + f.contents.byteLength, 0);
      console.log();
      log.success(`Built ${c.bold(String(out.pages.length))} page(s) into ${c.bold(path.relative(process.cwd(), project.config.outDir) || ".")} ${c.gray(`(${out.files.size} files, ${formatBytes(total)}) in ${formatMs(out.durationMs)}`)}`);
      if (args.flags.report) {
        const file = path.resolve(project.root, String(args.flags.report));
        fs.mkdirSync(path.dirname(file), { recursive: true });
        fs.writeFileSync(file, JSON.stringify(out.report(), null, 2) + "\n");
        log.info(`Report: ${path.relative(process.cwd(), file)}`);
      }
      const msg = update();
      if (msg) console.log(`\n  ${msg}`);
      return 0;
    },
  },
  preview: {
    summary: "Serve the production build locally",
    usage: "sinth preview [--port 4000] [--host [address]] [--open]",
    flags: {
      ...ROOT_FLAG,
      port: { type: "number", alias: "p", description: "Port to listen on" },
      host: { type: "string", description: "Expose on the network", optionalValue: "0.0.0.0" },
      open: { type: "boolean", alias: "o", description: "Open the browser" },
      out: { type: "string", description: "Directory to serve (default: outDir)" },
    },
    async run(args) {
      console.log(`\n  ${brand("preview", VERSION)}`);
      const project = openProject(args, "production");
      await startPreview(project.root, project.config, {
        port: portFlag(args, project.config.previewPort),
        host: String(args.flags.host ?? project.config.host),
        open: !!args.flags.open,
      });
      return -1;
    },
  },
  serve: {
    summary: "Run the production server (self-hosting)",
    usage: "sinth serve [--port 3000] [--host 0.0.0.0] [--trust-proxy] [--log json|text|off]",
    flags: {
      ...ROOT_FLAG,
      port: { type: "number", alias: "p", description: "Port to listen on (default: PORT, then server.port)" },
      host: { type: "string", description: "Address to listen on (default: HOST, then server.host)" },
      out: { type: "string", description: "Directory to serve (default: outDir)" },
      "trust-proxy": { type: "boolean", description: "Read the client address and scheme from X-Forwarded-* headers" },
      log: { type: "string", description: "Request log: json, text or off (default: text in a terminal, otherwise json)" },
    },
    async run(args) {
      const project = openProject(args, "production");
      const server = project.config.server;
      const format = String(args.flags.log ?? process.env.SINTH_LOG ?? (process.stdout.isTTY ? "text" : "json"));
      if (!["json", "text", "off"].includes(format)) throw new SinthError("E1202", `Option '--log' expects json, text or off, got '${format}'`);
      await startServer(project.root, project.config, {
        port: portFlag(args, server.port, process.env.PORT),
        host: String(args.flags.host ?? (process.env.HOST || server.host)),
        trustProxy: !!(args.flags["trust-proxy"] ?? server.trustProxy),
        log: format as LogFormat,
      });
      return -1;
    },
  },
  deploy: {
    summary: "Build and deploy (Cloudflare Pages or Workers, Vercel, Netlify)",
    usage: "sinth deploy [--platform name] [--preview] [--branch name] [--project name] [--create] [--skip-build]",
    flags: {
      ...ROOT_FLAG,
      preview: { type: "boolean", description: "Deploy to a preview URL instead of production" },
      branch: { type: "string", description: "Branch name for the deployment" },
      project: { type: "string", description: "Cloudflare Pages project or Worker name" },
      platform: { type: "string", description: "Override \"platform\" from sinth.config.json" },
      create: { type: "boolean", description: "Create the Pages project first" },
      "skip-build": { type: "boolean", description: "Deploy the existing build without rebuilding" },
    },
    async run(args) {
      console.log(`\n  ${brand("deploy", VERSION)}\n`);
      const project = openProject(args, "production");
      if (!args.flags["skip-build"]) {
        const out = await buildProject(project, { write: true });
        for (const w of out.warnings) printDiagnostic(w);
        log.success(`Built ${out.pages.length} page(s) in ${formatMs(out.durationMs)}`);
      }
      await deploy(project.root, project.config, {
        preview: !!args.flags.preview,
        branch: args.flags.branch as string | undefined,
        projectName: args.flags.project as string | undefined,
        create: !!args.flags.create,
      });
      return 0;
    },
  },
  check: {
    summary: "Type-check every page without writing output",
    usage: "sinth check [--json] [--max-warnings n]",
    flags: {
      ...ROOT_FLAG,
      json: { type: "boolean", description: "Print diagnostics as JSON (for editors and AI agents)" },
      "max-warnings": { type: "number", description: "Fail when there are more warnings than this (use 0 in CI)" },
    },
    async run(args) {
      const maxWarnings = args.flags["max-warnings"] === undefined ? Infinity : Number(args.flags["max-warnings"]);
      if (args.flags.json) {
        const root = projectRoot(args);
        let result: Pick<ReturnType<typeof checkProject>, "errors" | "warnings">;
        try {
          const { config } = loadConfig(root, "production");
          result = checkProject(new Project(root, config, false));
        } catch (err) {
          if (!(err instanceof SinthError)) throw err;
          result = { errors: [err], warnings: [] };
        }
        process.stdout.write(JSON.stringify({ version: 1, errors: result.errors.map(e => e.diagnostic), warnings: result.warnings }) + "\n");
        return result.errors.length || countWarnings(result.warnings) > maxWarnings ? 1 : 0;
      }
      console.log(`\n  ${brand("check", VERSION)}\n`);
      const project = openProject(args, "production");
      const started = Date.now();
      const result = checkProject(project);
      for (const w of result.warnings) printDiagnostic(w);
      for (const e of result.errors) printDiagnostic(e.diagnostic);
      if (result.errors.length) {
        log.error(`${result.errors.length} error(s) in ${result.pages.length} page(s)`);
        return 1;
      }
      const warnings = countWarnings(result.warnings);
      if (warnings > maxWarnings) {
        log.error(`${warnings} warning(s), more than the allowed ${maxWarnings}`);
        return 1;
      }
      log.success(`${result.pages.length} page(s) checked, no errors${warnings ? `, ${warnings} warning(s)` : ""} ${c.gray(formatMs(Date.now() - started))}`);
      return 0;
    },
  },
  routes: {
    summary: "List every page, server route and redirect",
    usage: "sinth routes [--json]",
    flags: { ...ROOT_FLAG, json: { type: "boolean", description: "Print the routes as JSON" } },
    async run(args) {
      const root = projectRoot(args);
      setDisplayRoot(root);
      const { config } = loadConfig(root, "production");
      const project = new Project(root, config, false);
      const rel = (file: string): string => path.relative(root, file).split(path.sep).join("/");
      const pages = project.findPages().map(p => ({ kind: project.serverFile(p.file) ? "page on request" : "page", route: p.route, file: rel(p.file) }));
      const functions = scanFunctions(path.join(root, FUNCTIONS_DIR)).map(r => ({
        kind: r.middleware ? "middleware" : "function",
        route: "/" + r.segments.map(s => (s.kind === "static" ? s.value : s.kind === "param" ? `:${s.name}` : `:${s.name}*`)).join("/") + (r.middleware && r.segments.length ? "/*" : r.middleware ? "*" : ""),
        file: `${FUNCTIONS_DIR}/${r.rel}`,
      }));
      const redirects = config.redirects.map(r => ({ kind: "redirect", route: r.from, file: `${r.status} ${r.to}` }));
      const all = [...pages, ...functions, ...redirects];
      if (args.flags.json) {
        process.stdout.write(JSON.stringify(all.map(({ kind, route, file }) => (kind === "redirect" ? { kind, route, target: file } : { kind, route, file }))) + "\n");
        return 0;
      }
      console.log(`\n  ${brand("routes", VERSION)}\n`);
      console.log(table(all.map(r => ["  " + c.cyan(r.route), r.kind, c.gray(r.file)])) + "\n");
      return 0;
    },
  },
  fetch: {
    summary: "Save the data of every 'import fetch' in the project",
    usage: "sinth fetch [--check]",
    flags: { ...ROOT_FLAG, check: { type: "boolean", description: "Change nothing, and fail when a source has different data now" } },
    async run(args) {
      console.log(`\n  ${brand("fetch", VERSION)}\n`);
      const project = openProject(args, "production");
      const addresses = findFetches(project);
      const changes = updateLock(project.root, addresses, !args.flags.check);
      if (!changes.length) {
        log.info("No 'import fetch' in this project");
        return 0;
      }
      const paint = { new: c.green, changed: c.yellow, same: c.gray, removed: c.red };
      console.log(table(changes.map(({ url, state }) => ["  " + paint[state](state), url])) + "\n");
      const different = changes.filter(x => x.state !== "same").length;
      if (args.flags.check) {
        if (different) log.error(`${different} of ${changes.length} differ from ${LOCK_FILE}. Run: sinth fetch`);
        else log.success(`${LOCK_FILE} is up to date`);
        return different ? 1 : 0;
      }
      log.success(different ? `Saved ${LOCK_FILE}. Commit it together with fetched/` : `${LOCK_FILE} was up to date`);
      return 0;
    },
  },
  openapi: {
    summary: "Describe the API in functions/ as an OpenAPI document",
    usage: "sinth openapi [--out openapi.json] [--title name] [--api-version 1.0.0]",
    flags: {
      ...ROOT_FLAG,
      out: { type: "string", alias: "o", description: "File to write (default: print it)" },
      title: { type: "string", description: "Name of the API (default: the name in package.json)" },
      "api-version": { type: "string", description: "Version of the API (default: the version in package.json)" },
    },
    async run(args) {
      const root = projectRoot(args);
      setDisplayRoot(root);
      const { config } = loadConfig(root, "production");
      const file = path.join(root, "package.json");
      const pkg = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf-8")) as { name?: string; version?: string } : {};
      const routes = await new FunctionsHost(root, "production", config.server.external).load();
      const { document, undescribed } = openApi(routes, { title: String(args.flags.title ?? pkg.name ?? path.basename(root)), version: String(args.flags["api-version"] ?? pkg.version ?? "1.0.0"), url: config.site || undefined });
      const text = JSON.stringify(document, null, 2) + "\n";
      if (typeof args.flags.out === "string") {
        const out = path.resolve(args.flags.out);
        fs.mkdirSync(path.dirname(out), { recursive: true });
        fs.writeFileSync(out, text);
        log.success(`Wrote ${c.cyan(path.relative(process.cwd(), out))}`);
      } else process.stdout.write(text);
      for (const name of undescribed) console.error(`${c.yellow("!")} ${name} is not described. Wrap its handler in route(...)`);
      return 0;
    },
  },
  run: {
    summary: "Run a Sinth program without a website",
    usage: "sinth run <file.sinth> [arguments] | sinth run --eval \"print(1 + 1)\" | sinth run -",
    flags: {
      watch: { type: "boolean", alias: "w", description: "Run again when the program or a file it imports changes" },
      eval: { type: "string", alias: "e", description: "Run this text instead of a file" },
    },
    passThrough: true,
    run: runCommand,
  },
  repl: {
    summary: "Try Sinth line by line",
    usage: "sinth repl",
    flags: {},
    run: replCommand,
  },
  test: {
    summary: "Run the tests in files ending in .test.sinth",
    usage: "sinth test [file or folder] [--only text] [--watch] [--json] [--timeout ms]",
    flags: {
      ...ROOT_FLAG,
      only: { type: "string", description: "Run only tests whose name contains this text" },
      watch: { type: "boolean", alias: "w", description: "Run again when a test or a file it imports changes" },
      json: { type: "boolean", description: "Print the results as JSON" },
      timeout: { type: "number", description: "Milliseconds a test may take (default: 5000)" },
    },
    async run(args) {
      if (!args.flags.json) console.log(`\n  ${brand("test", VERSION)}\n`);
      const project = openProject(args, "development");
      project.config.sourcemap = true;
      return testCommand(args, project);
    },
  },
  compile: {
    summary: "Turn a program into one JavaScript file for Node.js",
    usage: "sinth compile <file.sinth> [--out file.mjs]",
    flags: { out: { type: "string", alias: "o", description: "File to write (default: next to the program, ending in .mjs)" } },
    run: compileCommand,
  },
  desktop: {
    summary: "Package the site as a native desktop app (Tauri)",
    usage: "sinth desktop init [--name \"My App\"] [--identifier com.acme.app] | sinth desktop dev | sinth desktop build [--debug]",
    flags: {
      ...ROOT_FLAG,
      name: { type: "string", description: "App name shown in the title bar and installers (init)" },
      identifier: { type: "string", description: "Reverse-DNS app id, like com.acme.orders (init)" },
      force: { type: "boolean", description: "Write src-tauri/ again (init)" },
      debug: { type: "boolean", description: "Build an unoptimized app with dev tools (build)" },
    },
    async run(args) {
      const sub = args.positionals[0];
      const root = projectRoot(args);
      console.log(`\n  ${brand("desktop", VERSION)}\n`);
      if (sub === "init") {
        await desktopInit(root, { name: args.flags.name as string | undefined, identifier: args.flags.identifier as string | undefined, force: !!args.flags.force }, VERSION);
      } else if (sub === "dev" || sub === "build") {
        await desktopRun(root, sub, sub === "build" && args.flags.debug ? ["--debug"] : []);
      } else {
        throw new SinthError("E1200", "Usage: sinth desktop init | dev | build", undefined, "Start with: sinth desktop init");
      }
      return 0;
    },
  },
  skill: {
    summary: "Teach your AI coding agent Sinth (installs the Sinth skill)",
    usage: "sinth skill [--claude | --agents] [--global]",
    flags: {
      ...ROOT_FLAG,
      claude: { type: "boolean", description: "Install for Claude Code (.claude/skills/sinth)" },
      agents: { type: "boolean", description: "Install for other agents (.agents/skills/sinth and AGENTS.md)" },
      global: { type: "boolean", description: "Install for all projects (~/.claude/skills/sinth)" },
    },
    async run(args) {
      console.log(`\n  ${brand("skill", VERSION)}\n`);
      const result = installSkill(projectRoot(args), {
        claude: !!args.flags.claude, agents: !!args.flags.agents, global: !!args.flags.global,
      }, VERSION);
      for (const line of result) console.log(line);
      return 0;
    },
  },
  create: {
    summary: "Create a new Sinth project",
    usage: "sinth create [name | .] [--template starter|minimal|blank] [--yes] [--force]",
    flags: {
      template: { type: "string", alias: "t", description: "Template: starter, minimal or blank" },
      yes: { type: "boolean", alias: "y", description: "Accept defaults without prompting" },
      force: { type: "boolean", description: "Overwrite files the template would replace" },
    },
    async run(args) {
      return createProject(args);
    },
  },
  new: {
    summary: "Add a page or component",
    usage: "sinth new page <path> | sinth new component <Name>",
    flags: { ...ROOT_FLAG },
    async run(args) {
      const [kind, name] = args.positionals;
      const root = projectRoot(args);
      if (kind === "page" && name) {
        const rel = name.replace(/\\/g, "/").replace(/^\/+/, "").replace(/\.sinth$/, "");
        if (!/^[a-z0-9][a-z0-9/_-]*$/i.test(rel) || rel.split("/").includes("..")) throw new SinthError("E1300", `Invalid page path '${name}'`);
        const { config } = loadConfig(root, "development");
        const file = path.join(config.pagesDir, rel + ".sinth");
        writeNew(file, pageTemplate(titleCase(path.basename(rel))));
        return 0;
      }
      if (kind === "component" && name) {
        if (!/^[A-Z][A-Za-z0-9]*$/.test(name)) throw new SinthError("E1301", `Component names must be PascalCase, like 'ProductCard'`);
        const { config } = loadConfig(root, "development");
        writeNew(path.join(config.srcDir, "components", name + ".sinth"), componentTemplate(name));
        return 0;
      }
      throw new SinthError("E1302", "Usage: sinth new page <path> | sinth new component <Name>");
    },
  },
  info: {
    summary: "Print environment and project information",
    usage: "sinth info",
    flags: { ...ROOT_FLAG },
    async run(args) {
      const root = projectRoot(args);
      const { config, file } = loadConfig(root, "production");
      const project = new Project(root, config, false);
      let pages: number;
      try {
        pages = project.findPages().length;
      } catch {
        pages = 0;
      }
      console.log(table([
        ["Sinth", VERSION],
        ["Node.js", process.version],
        ["Platform", `${process.platform} ${process.arch}`],
        ["Project", root],
        ["Config", file ? path.relative(root, file) : c.gray("none (defaults)")],
        ["Source", path.relative(root, config.srcDir) || "."],
        ["Pages", `${pages} in ${path.relative(root, fs.existsSync(config.pagesDir) ? config.pagesDir : config.srcDir) || "."}`],
        ["Output", path.relative(root, config.outDir)],
      ].map(([k, v]) => [c.gray(k), v])));
      return 0;
    },
  },
};

const ALIASES: Record<string, string> = { init: "create", start: "dev", "-v": "version", "--version": "version", "-h": "help", "--help": "help" };

function titleCase(s: string): string {
  return s.replace(/[-_]+/g, " ").replace(/\b\w/g, m => m.toUpperCase());
}

function writeNew(file: string, contents: string): void {
  if (fs.existsSync(file)) throw new SinthError("E1303", `${path.relative(process.cwd(), file)} already exists`);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, contents);
  log.success(`Created ${c.cyan(path.relative(process.cwd(), file))}`);
}

function ask(rl: readline.Interface, question: string, fallback: string): Promise<string> {
  return new Promise(resolve => rl.question(question, answer => resolve(answer.trim() || fallback)));
}

function choose(options: { label: string; description: string }[], initial = 0): Promise<number> {
  return new Promise(resolve => {
    let selected = initial;
    const stdin = process.stdin;
    const render = (first: boolean): void => {
      if (!first) process.stdout.write(`\u001b[${options.length}A`);
      options.forEach((o, i) => {
        const active = i === selected;
        process.stdout.write(`\u001b[2K  ${active ? c.violet("›") : " "} ${active ? c.bold(o.label) : o.label} ${c.gray(o.description)}\n`);
      });
    };
    readline.emitKeypressEvents(stdin);
    if (stdin.isTTY) stdin.setRawMode(true);
    stdin.resume();
    const onKey = (_s: string, key: { name?: string; ctrl?: boolean }): void => {
      if (key.ctrl && key.name === "c") {
        if (stdin.isTTY) stdin.setRawMode(false);
        process.stdout.write("\n");
        process.exit(130);
      }
      if (key.name === "up" || key.name === "k") selected = (selected - 1 + options.length) % options.length;
      else if (key.name === "down" || key.name === "j") selected = (selected + 1) % options.length;
      else if (key.name === "return") {
        stdin.off("keypress", onKey);
        if (stdin.isTTY) stdin.setRawMode(false);
        stdin.pause();
        resolve(selected);
        return;
      } else return;
      render(false);
    };
    stdin.on("keypress", onKey);
    render(true);
  });
}

async function createProject(args: ParsedArgs): Promise<number> {
  console.log(`\n  ${brand("create", VERSION)}\n`);
  const interactive = process.stdin.isTTY && !args.flags.yes;
  let name = args.positionals[0];
  if (!name && interactive) {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    name = await ask(rl, `  ${c.bold("Project name")} ${c.gray("(my-site)")} `, "my-site");
    rl.close();
  }
  name = name ?? "my-site";
  const dir = path.resolve(process.cwd(), name);
  const pkgName = path.basename(dir).toLowerCase().replace(/[^a-z0-9-_.]+/g, "-").replace(/^[-_.]+|[-_.]+$/g, "") || "sinth-site";
  let template = args.flags.template as TemplateName | undefined;
  if (template && !TEMPLATES.some(t => t.name === template)) {
    throw new SinthError("E1304", `Unknown template '${template}'`, undefined, `Choose one of: ${TEMPLATES.map(t => t.name).join(", ")}`);
  }
  if (!template) {
    if (interactive) {
      console.log(`\n  ${c.bold("Template")} ${c.gray("(use arrow keys)")}`);
      template = TEMPLATES[await choose(TEMPLATES.map(t => ({ label: t.label.padEnd(8), description: t.description })))].name;
    } else template = "starter";
  }
  const files = templateFiles(template, pkgName, VERSION);
  // An existing folder is fine (a git checkout, .claude/, notes): a README there is kept, missing
  // .gitignore lines are appended, and only project files the template would replace stop it.
  const kept: string[] = [];
  const conflicts = Object.keys(files).filter(rel => rel !== "README.md" && rel !== ".gitignore" && fs.existsSync(path.join(dir, rel)));
  if (conflicts.length && !args.flags.force) {
    throw new SinthError("E1305", `${conflicts.length === 1 ? "A file" : `${conflicts.length} files`} in '${name}' would be overwritten: ${conflicts.slice(0, 5).join(", ")}${conflicts.length > 5 ? ", ..." : ""}`, undefined,
      "Move them, choose another folder, or pass --force to overwrite them");
  }
  for (const [rel, contents] of Object.entries(files)) {
    const full = path.join(dir, rel);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    if (fs.existsSync(full) && !args.flags.force && rel === "README.md") {
      kept.push(rel);
      continue;
    }
    if (fs.existsSync(full) && !args.flags.force && rel === ".gitignore") {
      const current = fs.readFileSync(full, "utf-8");
      const have = new Set(current.split(/\r?\n/).map(l => l.trim()));
      const missing = contents.split("\n").filter(l => l.trim() && !have.has(l.trim()));
      if (missing.length) fs.appendFileSync(full, (current.endsWith("\n") || !current ? "" : "\n") + missing.join("\n") + "\n");
      continue;
    }
    fs.writeFileSync(full, contents);
  }
  if (kept.length) log.step(c.gray(`Kept your ${kept.join(", ")}`));
  console.log();
  log.success(`Created ${c.bold(pkgName)} ${c.gray(`(${template})`)} in ${c.cyan(path.relative(process.cwd(), dir) || ".")}`);
  console.log(`\n  ${c.bold("Next steps")}\n`);
  if (path.relative(process.cwd(), dir)) console.log(`    cd ${path.relative(process.cwd(), dir)}`);
  console.log("    npm install");
  console.log(`    ${c.cyan("npm run dev")}\n`);
  console.log(`  ${c.gray("Building with an AI agent? Run")} npx sinth skill ${c.gray("to teach it Sinth.")}\n`);
  return 0;
}

function printHelp(command?: string): void {
  if (command && commands[command]) {
    const cmd = commands[command];
    console.log(`\n  ${c.bold(cmd.summary)}\n\n  ${c.gray("Usage:")} ${cmd.usage}\n`);
    const rows = Object.entries(cmd.flags).map(([n, f]) => [`    --${n}${f.alias ? `, -${f.alias}` : ""}`, c.gray(f.description)]);
    if (rows.length) console.log(table(rows) + "\n");
    return;
  }
  console.log(`\n  ${brand("", VERSION)}\n\n  ${c.gray("Usage:")} sinth <command> [options]\n`);
  console.log(table(Object.entries(commands).map(([n, cmd]) => [`    ${c.cyan(n)}`, cmd.summary])));
  console.log(`\n  ${c.gray("Run")} sinth help <command> ${c.gray("for details. Docs:")} ${c.underline("https://sinth.yannosay.com")}\n`);
}

export async function main(argv: string[]): Promise<void> {
  const [first, ...rest] = argv;
  const name = ALIASES[first] ?? first;
  if (!name || name === "help") {
    printHelp(rest[0]);
    return;
  }
  if (name === "version") {
    console.log(VERSION);
    return;
  }
  const cmd = commands[name];
  if (!cmd) {
    const near = suggest(name, [...Object.keys(commands), "help", "version"]);
    log.error(`Unknown command '${name}'${near ? `. Did you mean '${near}'?` : ""}`);
    printHelp();
    process.exitCode = 1;
    return;
  }
  try {
    if ((cmd.passThrough ? rest.slice(0, 1) : rest).some(a => a === "--help" || a === "-h")) {
      printHelp(name);
      return;
    }
    const code = await cmd.run(parseArgs(rest, cmd.flags, cmd.passThrough));
    if (code >= 0) process.exitCode = code;
  } catch (err) {
    if (err instanceof SinthError) {
      printDiagnostic(err.diagnostic);
      process.exitCode = 1;
      return;
    }
    log.error((err as Error).stack ?? String(err));
    process.exitCode = 1;
  }
}

if (require.main === module) {
  void main(process.argv.slice(2));
}
