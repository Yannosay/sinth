import { SinthError, suggest } from "../compiler/diagnostics";
import { parseArgs } from "./args";
import { Command, Commands, GROUPS, VERSION } from "./command";
import { createCommands } from "./commands/create";
import { programCommands } from "./commands/programs";
import { publishCommands } from "./commands/publish";
import { siteCommands } from "./commands/site";
import { toolCommands } from "./commands/tools";
import { completionScript, SHELLS } from "./completion";
import { brand, c, log, printDiagnostic, table } from "./ui";

const DOCS = "https://sinth.yannosay.com/docs";

export const commands: Commands = {
  ...createCommands,
  ...siteCommands,
  ...toolCommands,
  ...publishCommands,
  ...programCommands,
  completion: {
    group: "Your project",
    summary: "Print the completion script for your shell",
    usage: `sinth completion ${SHELLS.join(" | ")}`,
    examples: [
      ["sinth completion bash >> ~/.bashrc", "Bash"],
      ["sinth completion powershell >> $PROFILE", "PowerShell"],
    ],
    flags: {},
    run: args => {
      process.stdout.write(completionScript(args.positionals[0], commands));
      return Promise.resolve(0);
    },
  },
};

const ALIASES: Record<string, string> = { init: "create", start: "dev", format: "fmt", "-v": "version", "--version": "version", "-h": "help", "--help": "help" };

function printCommandHelp(name: string, command: Command): void {
  console.log(`\n  ${brand(name, VERSION)}\n\n  ${command.summary}\n\n  ${c.gray("Usage")}  ${command.usage}\n`);
  const flags = Object.entries(command.flags).map(([flag, spec]) => [`    ${c.cyan(`--${spec.on ? "no-" : ""}${flag}`)}${spec.alias ? c.gray(`, -${spec.alias}`) : ""}`, spec.description]);
  if (flags.length) console.log(table(flags) + "\n");
  if (command.examples) console.log(`  ${c.gray("Examples")}\n\n${table(command.examples.map(([line, text]) => [`    ${line}`, c.gray(text)]))}\n`);
  if (command.docs) console.log(`  ${c.gray(`${DOCS}/${command.docs}`)}\n`);
}

function printHelp(): void {
  console.log(`\n  ${brand("", VERSION)}\n\n  ${c.gray("Usage")}  sinth <command> [options]\n`);
  const width = Math.max(...Object.keys(commands).map(name => name.length));
  for (const group of GROUPS) {
    const rows = Object.entries(commands).filter(([, command]) => command.group === group);
    console.log(`  ${c.bold(group)}\n${rows.map(([name, command]) => `    ${c.cyan(name.padEnd(width))}  ${command.summary}`).join("\n")}\n`);
  }
  console.log(`  ${c.gray("More about one of them:")} sinth help <command>\n  ${c.gray(DOCS)}\n`);
}

export async function main(argv: string[]): Promise<void> {
  const [first, ...rest] = argv;
  const name = ALIASES[first] ?? first;
  if (name === "version") {
    console.log(VERSION);
    return;
  }
  const wanted = name === "help" ? ALIASES[rest[0]] ?? rest[0] : name;
  if (!wanted) {
    printHelp();
    return;
  }
  const command = Object.hasOwn(commands, wanted) ? commands[wanted] : undefined;
  if (!command) {
    const near = suggest(wanted, [...Object.keys(commands), "help", "version"]);
    log.error(`Unknown command '${wanted}'${near ? `. Did you mean '${near}'?` : ""}`);
    console.error(`  ${c.gray("All commands:")} sinth help`);
    process.exitCode = 1;
    return;
  }
  if (name === "help" || (command.passThrough ? rest.slice(0, 1) : rest).some(a => a === "--help" || a === "-h")) {
    printCommandHelp(wanted, command);
    return;
  }
  try {
    const code = await command.run(parseArgs(rest, command.flags, command.passThrough));
    if (code >= 0) process.exitCode = code;
  } catch (err) {
    if (err instanceof SinthError) printDiagnostic(err.diagnostic);
    else log.error((err as Error).stack ?? String(err));
    process.exitCode = 1;
  }
}

if (require.main === module) {
  void main(process.argv.slice(2));
}
