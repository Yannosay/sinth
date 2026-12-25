import * as fs from "fs";
import * as path from "path";
import * as readline from "readline";
import { SinthError } from "../../compiler/diagnostics";
import { loadConfig } from "../../project/config";
import { ParsedArgs } from "../args";
import { Commands, projectRoot, ROOT_FLAG, VERSION } from "../command";
import { ask, choose } from "../prompt";
import { componentTemplate, pageTemplate, TemplateName, TEMPLATES, templateFiles } from "../templates";
import { c, header, log } from "../ui";

function titleCase(s: string): string {
  return s.replace(/[-_]+/g, " ").replace(/\b\w/g, m => m.toUpperCase());
}

function writeNew(file: string, contents: string): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  try {
    fs.writeFileSync(file, contents, { flag: "wx" });
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== "EEXIST") throw err;
    throw new SinthError("E1303", `${path.relative(process.cwd(), file)} already exists`);
  }
  log.success(`Created ${c.cyan(path.relative(process.cwd(), file))}`);
}

async function createProject(args: ParsedArgs): Promise<number> {
  header("create", VERSION);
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
  log.success(`Created ${c.bold(pkgName)} ${c.gray(`(${template})`)} in ${c.cyan(path.relative(process.cwd(), dir) || ".")}`);
  console.log(`\n  ${c.bold("Next steps")}\n`);
  if (path.relative(process.cwd(), dir)) console.log(`    cd ${path.relative(process.cwd(), dir)}`);
  console.log("    npm install");
  console.log(`    ${c.cyan("npm run dev")}\n`);
  console.log(`  ${c.gray("Building with an AI agent? Run")} npx sinth skill ${c.gray("to teach it Sinth.")}\n`);
  return 0;
}

export const createCommands: Commands = {
  create: {
    group: "Your project",
    docs: "getting-started/installation",
    examples: [
      ["sinth create shop", "Choose a template and create the folder shop/"],
      ["sinth create . --template minimal --yes", "Use the current folder, without questions"],
    ],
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
    group: "Your project",
    examples: [
      ["sinth new page blog/hello", "Creates pages/blog/hello.sinth"],
      ["sinth new component ProductCard", "Creates components/ProductCard.sinth"],
    ],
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
};
