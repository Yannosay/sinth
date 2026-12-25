import * as fs from "fs";
import * as path from "path";
import { Diagnostic, SinthError, setDisplayRoot } from "../../compiler/diagnostics";
import { BuildOutput, buildProject, checkProject, findFetches } from "../../project/build";
import { loadConfig } from "../../project/config";
import { Project } from "../../project/project";
import { LOCK_FILE, updateLock } from "../../project/remote";
import { DevServer, startDevServer } from "../../server/dev";
import { FUNCTIONS_DIR, scanFunctions } from "../../server/functions";
import { startPreview } from "../../server/preview";
import { ParsedArgs } from "../args";
import { Commands, countWarnings, openProject, portFlag, projectRoot, ROOT_FLAG, VERSION } from "../command";
import { listenForKeys } from "../keys";
import { bar, c, count, formatBytes, formatMs, header, log, plural, printDiagnostic, table } from "../ui";
import { startUpdateCheck } from "../update-check";

const LISTED_PAGES = 40;

function printPages(out: BuildOutput, all: boolean): void {
  if (!out.pages.length) return;
  const listed = all || out.pages.length <= LISTED_PAGES ? out.pages : out.pages.slice(0, LISTED_PAGES - 10);
  const sizes = listed.map(p => out.transferSize(p));
  const totals = sizes.map(s => s.html + s.js + s.css);
  const largest = Math.max(...totals, 1);
  const cell = (bytes: number): string => (bytes ? formatBytes(bytes) : c.gray("–"));
  const rows = listed.map((p, i) => [
    "  " + c.cyan(p.page.route), cell(sizes[i].html), cell(sizes[i].js), cell(sizes[i].css), c.bold(formatBytes(totals[i])), c.violet(bar(totals[i] / largest)),
    c.gray(p.onRequest ? "on request" : p.interactive ? "" : sizes[i].js ? "links only" : "no JavaScript"),
  ]);
  const titles = ["  Page", "HTML", "JS", "CSS", "Total", "", ""].map(t => c.gray(t));
  console.log(table([titles, ...rows], { right: [1, 2, 3, 4] }));
  if (listed.length < out.pages.length) console.log(c.gray(`  and ${out.pages.length - listed.length} more, listed with --verbose`));
  console.log(c.gray("\n  Gzipped, as downloaded on a first visit\n"));
}

async function runDevServer(args: ParsedArgs): Promise<void> {
  let server: DevServer;
  let restarting = false;
  const start = async (first: boolean): Promise<void> => {
    const project = openProject(args, "development");
    server = await startDevServer(project, {
      port: first ? portFlag(args, project.config.port) : Number(new URL(server.url).port),
      host: String(args.flags.host ?? project.config.host),
      open: first && !!args.flags.open,
      strictPort: !!args.flags["strict-port"],
      onConfig: () => void restart("sinth.config.json changed"),
    });
  };
  const restart = async (reason: string): Promise<void> => {
    if (restarting) return;
    restarting = true;
    try {
      loadConfig(projectRoot(args), "development");
      log.info(`${reason}, starting again\n`);
      await server.stop();
      await start(false);
    } catch (err) {
      if (!(err instanceof SinthError)) throw err;
      printDiagnostic(err.diagnostic);
    } finally {
      restarting = false;
    }
  };
  await start(true);
  listenForKeys(() => server, () => restart("Restart"));
}

export const siteCommands: Commands = {
  dev: {
    group: "Build a site",
    docs: "tooling/dev-server",
    examples: [
      ["sinth dev", "Start on port 3000, or the next free one"],
      ["sinth dev --host --port 8080", "Open it on your phone in the same network"],
    ],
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
      header("dev", VERSION);
      const update = startUpdateCheck(VERSION);
      await runDevServer(args);
      setTimeout(() => {
        const msg = update();
        if (msg) console.log(`  ${msg}\n`);
      }, 1600).unref();
      return -1;
    },
  },
  build: {
    group: "Build a site",
    docs: "production/deploy",
    examples: [
      ["sinth build", "Write the finished site to dist/"],
      ["sinth build --report", "Also list packages, licenses and sizes"],
      ["sinth build --locked", "In CI: fail when fetched data is not saved"],
    ],
    summary: "Build the site for production",
    usage: "sinth build [--out dist] [--platform name] [--report [file]] [--no-minify] [--sourcemap]",
    flags: {
      ...ROOT_FLAG,
      out: { type: "string", description: "Output directory" },
      minify: { type: "boolean", on: true, description: "Keep the output readable" },
      sourcemap: { type: "boolean", description: "Emit source maps" },
      locked: { type: "boolean", description: "Fail when 'import fetch' data is not saved in sinth.lock.json (for CI)" },
      verbose: { type: "boolean", description: "List every page, even on large sites" },
      platform: { type: "string", description: "Override \"platform\" from sinth.config.json" },
      report: { type: "string", description: "Write a JSON report of packages, licenses, hosts, sizes and checksums", optionalValue: ".sinth/report.json" },
    },
    async run(args) {
      header("build", VERSION);
      const update = startUpdateCheck(VERSION);
      const project = openProject(args, "production");
      project.remote.lockedOnly = !!args.flags.locked;
      const out = await buildProject(project, { write: true });
      for (const w of out.warnings) printDiagnostic(w);
      printPages(out, !!args.flags.verbose);
      const total = [...out.files.values()].reduce((n, f) => n + f.contents.byteLength, 0);
      log.success(`Built ${c.bold(count(out.pages.length, "page"))} into ${c.bold(path.relative(process.cwd(), project.config.outDir) || ".")} in ${formatMs(out.durationMs)} ${c.gray(`(${count(out.files.size, "file")}, ${formatBytes(total)}${out.warnings.length ? "" : ", no warnings"})`)}`);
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
    group: "Build a site",
    examples: [
      ["sinth preview --open", "Look at the finished build before you publish it"],
    ],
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
      header("preview", VERSION);
      const project = openProject(args, "production");
      await startPreview(project.root, project.config, {
        port: portFlag(args, project.config.previewPort),
        host: String(args.flags.host ?? project.config.host),
        open: !!args.flags.open,
      });
      return -1;
    },
  },
  check: {
    group: "Keep it healthy",
    examples: [
      ["sinth check --max-warnings 0", "In CI: also fail on warnings"],
      ["sinth check --json", "For editors and scripts"],
    ],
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
        const opened = path.resolve(String(args.flags.root ?? process.cwd()));
        const asOpened = (d: Diagnostic): Diagnostic => (d.loc?.file.startsWith(root + path.sep) ? { ...d, loc: { ...d.loc, file: path.join(opened, path.relative(root, d.loc.file)) } } : d);
        process.stdout.write(JSON.stringify({ version: 1, errors: result.errors.map(e => asOpened(e.diagnostic)), warnings: result.warnings.map(asOpened) }) + "\n");
        return result.errors.length || countWarnings(result.warnings) > maxWarnings ? 1 : 0;
      }
      header("check", VERSION);
      const project = openProject(args, "production");
      const started = Date.now();
      const result = checkProject(project);
      for (const w of result.warnings) printDiagnostic(w);
      for (const e of result.errors) printDiagnostic(e.diagnostic);
      const all = [...result.errors.map(e => e.diagnostic), ...result.warnings];
      const summary = `${count(result.pages.length, "page")} checked in ${formatMs(Date.now() - started)}`;
      const failed = result.errors.length > 0 || countWarnings(result.warnings) > maxWarnings;
      if (!all.length) log.success(`${summary}, no problems`);
      else {
        (failed ? log.error : log.success)(`${result.errors.length ? "" : "No errors, "}${plural(all)} ${c.gray(`· ${summary}`)}`);
        if (!result.errors.length && failed) log.step(`More warnings than the ${maxWarnings} that --max-warnings allows`);
        log.step(`${c.gray("What does it mean?")} sinth explain ${all[0].code}`);
      }
      return failed ? 1 : 0;
    },
  },
  fetch: {
    group: "Keep it healthy",
    examples: [
      ["sinth fetch", "Save the answers, so every build uses the same data"],
      ["sinth fetch --check", "In CI: fail when a source has changed"],
    ],
    summary: "Save the data of every 'import fetch' in the project",
    usage: "sinth fetch [--check]",
    flags: { ...ROOT_FLAG, check: { type: "boolean", description: "Change nothing, and fail when a source has different data now" } },
    async run(args) {
      header("fetch", VERSION);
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
  routes: {
    group: "Keep it healthy",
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
      header("routes", VERSION);
      console.log(table(all.map(r => ["  " + c.cyan(r.route), r.kind, c.gray(r.file)])));
      console.log(`\n  ${c.gray(count(all.length, "route"))}\n`);
      return 0;
    },
  },
};
