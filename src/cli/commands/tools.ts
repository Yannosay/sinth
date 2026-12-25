import * as fs from "fs";
import * as path from "path";
import { setDisplayRoot, SinthError } from "../../compiler/diagnostics";
import { loadConfig, realRoot } from "../../project/config";
import { sinthFiles } from "../../project/files";
import { Project } from "../../project/project";
import { CODES, explain, guideOf } from "../../tools/codes";
import { diagnose, Finding } from "../../tools/doctor";
import { format } from "../../tools/format";
import { serveLanguage } from "../../tools/lsp";
import { planUpgrade } from "../../tools/upgrade";
import { fetchLatest, isNewer } from "../../tools/versions";
import { ParsedArgs } from "../args";
import { Commands, projectRoot, ROOT_FLAG, VERSION } from "../command";
import { installSkill } from "../skill";
import { c, count, formatMs, header, log, printDiagnostic, table } from "../ui";

const DOCS = "https://sinth.yannosay.com/docs";

async function readInput(): Promise<string> {
  const parts: Buffer[] = [];
  for await (const part of process.stdin) parts.push(Buffer.from(part as Uint8Array));
  return Buffer.concat(parts).toString("utf-8");
}

function filesToFormat(args: ParsedArgs, cwd: string): string[] {
  const root = projectRoot(args);
  setDisplayRoot(cwd);
  if (!args.positionals.length) return sinthFiles(root, loadConfig(root, "development").config.outDir);
  return [...new Set(args.positionals.flatMap(name => {
    const full = path.resolve(cwd, name);
    if (!fs.existsSync(full)) throw new SinthError("E1210", `File not found: ${name}`);
    return fs.statSync(full).isDirectory() ? sinthFiles(realRoot(full)) : [full];
  }))];
}

async function formatCommand(args: ParsedArgs): Promise<number> {
  if (args.positionals[0] === "-") {
    process.stdout.write(format(await readInput(), "stdin.sinth"));
    return 0;
  }
  const started = Date.now();
  const cwd = realRoot(process.cwd());
  const files = filesToFormat(args, cwd);
  const changed: string[] = [];
  let failed = 0;
  for (const file of files) {
    const before = fs.readFileSync(file, "utf-8");
    try {
      const after = format(before, file);
      if (after === before) continue;
      changed.push(path.relative(cwd, file));
      if (!args.flags.check) fs.writeFileSync(file, after);
    } catch (err) {
      if (!(err instanceof SinthError)) throw err;
      failed++;
      printDiagnostic(err.diagnostic);
    }
  }
  for (const file of changed) console.log(`  ${args.flags.check ? c.yellow("needs formatting") : c.green("formatted")}  ${file}`);
  if (failed) log.error(`${count(failed, "file")} could not be read as Sinth and stayed as they were`);
  if (args.flags.check && changed.length) {
    log.error(`${count(changed.length, "file")} of ${files.length} not formatted. Run: sinth fmt`);
    return 1;
  }
  if (failed) return 1;
  log.success(`${changed.length ? `Formatted ${changed.length} of ${count(files.length, "file")}` : `${count(files.length, "file")}, all formatted already`} ${c.gray(`in ${formatMs(Date.now() - started)}`)}`);
  return 0;
}

function explainCommand(args: ParsedArgs): number {
  const code = args.positionals[0]?.toUpperCase().replace(/^\[|\]$/g, "");
  if (!code) {
    console.log("\n" + table(Object.entries(CODES).map(([name, info]) => ["  " + c.bold(name), c.gray(info.meaning)])) + "\n");
    return 0;
  }
  const info = explain(code);
  if (!info) throw new SinthError("E1220", `There is no code '${args.positionals[0]}'`, undefined, "Codes look like E0302. List them all with: sinth explain");
  const sample = (title: string, text: string): string => `\n  ${title}\n\n${text.split("\n").map(line => `      ${line}`).join("\n")}\n`;
  console.log(`\n  ${(code.startsWith("E") ? c.red : c.yellow)(c.bold(code))}  ${c.bold(info.meaning)}`);
  if (info.fix) console.log(`\n  ${info.fix}`);
  if (info.wrong) process.stdout.write(sample(c.red("Instead of"), info.wrong));
  if (info.right) process.stdout.write(sample(c.green("Write"), info.right));
  console.log(`\n  ${c.gray(`${DOCS}/${guideOf(code)}`)}\n`);
  return 0;
}

async function doctorCommand(args: ParsedArgs): Promise<number> {
  const latest = args.flags.offline || process.env.SINTH_NO_UPDATE_CHECK ? null : await fetchLatest(2500);
  const findings = diagnose(projectRoot(args), VERSION, latest);
  const problems = findings.filter(f => f.state === "problem").length;
  if (args.flags.json) {
    process.stdout.write(JSON.stringify({ version: 1, findings }) + "\n");
    return problems ? 1 : 0;
  }
  header("doctor", VERSION);
  const mark: Record<Finding["state"], string> = { ok: c.green("✓"), advice: c.yellow("!"), problem: c.red("✗") };
  for (const { state, title, detail } of findings) {
    console.log(`  ${mark[state]} ${title}`);
    if (detail) console.log(`    ${c.gray(detail)}`);
  }
  const advice = findings.filter(f => f.state === "advice").length;
  console.log();
  if (problems) log.error(`${count(problems, "problem")}${advice ? `, ${advice} to look at` : ""}`);
  else log.success(advice ? `No problems, ${advice} to look at` : "Everything is in order");
  return problems ? 1 : 0;
}

async function upgradeCommand(args: ParsedArgs): Promise<number> {
  header("upgrade", VERSION);
  const root = projectRoot(args);
  const latest = await fetchLatest(5000);
  if (!latest) log.warn("The npm registry did not answer, so the installed version is used");
  const version = latest && isNewer(latest, VERSION) ? latest : VERSION;
  const { changes, notes } = planUpgrade(root, version);
  if (!changes.length) {
    log.success(`The project is up to date with Sinth ${version}`);
    return 0;
  }
  for (const change of changes) console.log(`  ${c.cyan(path.relative(root, change.file).split(path.sep).join("/"))}  ${c.gray(change.why.join(", "))}`);
  console.log();
  if (notes.length) {
    console.log(`  ${c.bold("What changes for visitors")}\n`);
    for (const note of notes) console.log(`  ${note.changes}\n  ${c.gray(`To keep it as it is: ${note.keep} in sinth.config.json`)}\n`);
  }
  if (!args.flags.write) {
    log.info(`Nothing was changed yet. Apply it with: ${c.cyan("sinth upgrade --write")}`);
    return 0;
  }
  for (const change of changes) fs.writeFileSync(change.file, change.text);
  log.success(`Changed ${count(changes.length, "file")}. Next: ${c.cyan("npm install")}, then ${c.cyan("npx sinth check")}`);
  return 0;
}

export const toolCommands: Commands = {
  fmt: {
    group: "Keep it healthy",
    summary: "Format .sinth files",
    usage: "sinth fmt [files or folders | -] [--check]",
    examples: [
      ["sinth fmt", "Format the whole project"],
      ["sinth fmt --check", "In CI: change nothing, and fail when a file is not formatted"],
    ],
    flags: { ...ROOT_FLAG, check: { type: "boolean", description: "Only list the files that would change" } },
    run: formatCommand,
  },
  explain: {
    group: "Keep it healthy",
    summary: "Explain an error or warning code",
    usage: "sinth explain [code]",
    docs: "reference/errors",
    examples: [["sinth explain E0302", "What the code means and how to correct it"]],
    flags: {},
    run: args => Promise.resolve(explainCommand(args)),
  },
  doctor: {
    group: "Keep it healthy",
    summary: "Look for problems in the setup of a project",
    usage: "sinth doctor [--offline] [--json]",
    flags: {
      ...ROOT_FLAG,
      offline: { type: "boolean", description: "Do not ask npm for a newer version" },
      json: { type: "boolean", description: "Print the findings as JSON" },
    },
    run: doctorCommand,
  },
  upgrade: {
    group: "Your project",
    summary: "Move a project to the newest Sinth",
    usage: "sinth upgrade [--write]",
    examples: [
      ["sinth upgrade", "Show what would change"],
      ["sinth upgrade --write", "Change it"],
    ],
    flags: { ...ROOT_FLAG, write: { type: "boolean", description: "Change the files" } },
    run: upgradeCommand,
  },
  lsp: {
    group: "Your project",
    summary: "Run the language server for an editor",
    usage: "sinth lsp",
    docs: "tooling/editors",
    flags: { stdio: { type: "boolean", description: "Talk over standard input and output (the only way, so optional)" } },
    run: () => serveLanguage(VERSION),
  },
  skill: {
    group: "Your project",
    summary: "Teach your AI coding agent Sinth (installs the Sinth skill)",
    usage: "sinth skill [--claude | --agents] [--global]",
    flags: {
      ...ROOT_FLAG,
      claude: { type: "boolean", description: "Install for Claude Code (.claude/skills/sinth)" },
      agents: { type: "boolean", description: "Install for other agents (.agents/skills/sinth and AGENTS.md)" },
      global: { type: "boolean", description: "Install for all projects (~/.claude/skills/sinth)" },
    },
    async run(args) {
      header("skill", VERSION);
      const result = installSkill(projectRoot(args), {
        claude: !!args.flags.claude, agents: !!args.flags.agents, global: !!args.flags.global,
      }, VERSION);
      for (const line of result) console.log(line);
      return 0;
    },
  },
  info: {
    group: "Your project",
    summary: "Print environment and project information",
    usage: "sinth info [--json]",
    flags: { ...ROOT_FLAG, json: { type: "boolean", description: "Print it as JSON" } },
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
      const folder = path.relative(root, fs.existsSync(config.pagesDir) ? config.pagesDir : config.srcDir) || ".";
      if (args.flags.json) {
        process.stdout.write(JSON.stringify({
          sinth: VERSION, node: process.versions.node, system: process.platform, arch: process.arch, root, config: file ?? null, edition: config.edition,
          platform: config.platform, srcDir: config.srcDir, pagesDir: config.pagesDir, outDir: config.outDir, pages,
        }) + "\n");
        return 0;
      }
      const rows: [string, string][] = [
        ["Sinth", VERSION],
        ["Node.js", process.versions.node],
        ["System", `${process.platform} ${process.arch}`],
        ["Project", root],
        ["Config", file ? path.relative(root, file) : "none, all defaults"],
        ["Edition", String(config.edition)],
        ["Platform", config.platform],
        ["Source", path.relative(root, config.srcDir) || "."],
        ["Pages", `${pages} in ${folder}`],
        ["Output", path.relative(root, config.outDir)],
      ];
      console.log("\n" + table(rows.map(([k, v]) => ["  " + c.gray(k), v])) + "\n");
      return 0;
    },
  },
};
