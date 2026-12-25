import { spawnSync } from "child_process";
import * as fs from "fs";
import * as path from "path";
import { SinthError } from "../compiler/diagnostics";
import { checkProject, findFetches } from "../project/build";
import { CURRENT_EDITION, loadConfig, realRoot, SinthConfig } from "../project/config";
import { PACKAGE_ROOT, Project } from "../project/project";
import { LOCK_FILE, LOCK_FOLDER, readLock } from "../project/remote";
import { isNewer } from "./versions";

export interface Finding {
  state: "ok" | "advice" | "problem";
  title: string;
  detail?: string;
}

interface Manifest {
  version?: string;
  engines?: { node?: string };
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
}

const PACKAGE = "@yannosay/sinth";
const HOSTS_WITH_ADDRESS = "sitemap.xml, canonical links and previews in chats need it";

function readManifest(file: string): Manifest | undefined {
  try {
    return JSON.parse(fs.readFileSync(file, "utf-8")) as Manifest;
  } catch {
    return undefined;
  }
}

function git(root: string, args: string[]): string | undefined {
  const result = spawnSync("git", args, { cwd: root, encoding: "utf-8", windowsHide: true });
  return result.status === 0 ? result.stdout : undefined;
}

function checkInstallation(root: string, running: string, latest: string | null): Finding[] {
  const found: Finding[] = [];
  const needed = readManifest(path.join(PACKAGE_ROOT, "package.json"))?.engines?.node ?? "";
  const minimum = needed.replace(/[^\d.]/g, "");
  found.push(minimum && isNewer(minimum, process.versions.node)
    ? { state: "problem", title: `Node.js ${process.versions.node} is too old`, detail: `Sinth needs ${needed}` }
    : { state: "ok", title: `Node.js ${process.versions.node}` });
  const manifest = readManifest(path.join(root, "package.json"));
  const wanted = manifest?.devDependencies?.[PACKAGE] ?? manifest?.dependencies?.[PACKAGE];
  const installed = readManifest(path.join(root, "node_modules", PACKAGE, "package.json"))?.version;
  if (wanted && !installed) found.push({ state: "problem", title: "Sinth is not installed in this project", detail: "Run: npm install" });
  else if (installed && installed !== running) found.push({ state: "advice", title: `The project uses Sinth ${installed}, but this command is ${running}`, detail: "Run it as: npx sinth doctor" });
  else found.push({ state: "ok", title: `Sinth ${running}` });
  if (!wanted && manifest) found.push({ state: "advice", title: "package.json does not list Sinth", detail: `Everyone gets the same version with: npm install -D ${PACKAGE}` });
  if (latest && isNewer(latest, installed ?? running)) found.push({ state: "advice", title: `Sinth ${latest} is available`, detail: "Run: sinth upgrade" });
  return found;
}

function isIgnoredByProject(root: string, target: string): boolean {
  const match = /^(.*?):\d+:(.*)\t/.exec(git(root, ["check-ignore", "-v", "--no-index", target]) ?? "");
  return !!match && path.basename(match[1]) === ".gitignore" && !path.isAbsolute(match[1]) && !match[2].startsWith("!");
}

function checkGit(root: string, config: SinthConfig): Finding[] {
  if (git(root, ["rev-parse", "--is-inside-work-tree"]) === undefined) return [];
  const secrets = (git(root, ["ls-files", "--", ".env", ".env.*", ".dev.vars"]) ?? "").split("\n").filter(f => f && !/\.(example|sample|template)$/.test(f));
  const found: Finding[] = [];
  if (secrets.length) found.push({ state: "problem", title: `${secrets.join(", ")} is in the git repository`, detail: "Everyone with access can read the secrets in it. Remove it with git rm --cached, add it to .gitignore and replace the secrets" });
  const out = path.relative(root, config.outDir).split(path.sep).join("/");
  const open = ["node_modules/", ".sinth/", ".env", `${out}/`].filter(p => !p.startsWith("..") && !isIgnoredByProject(root, p));
  found.push(open.length ? { state: "advice", title: `.gitignore does not cover ${open.join(", ")}` } : { state: "ok", title: ".gitignore covers build output and secrets" });
  return found;
}

function checkSite(root: string, config: SinthConfig, project: Project): Finding[] {
  const found: Finding[] = [];
  const { pages, errors, warnings } = checkProject(project);
  const real = warnings.filter(w => w.severity === "warning").length;
  if (errors.length) found.push({ state: "problem", title: `${errors.length === 1 ? "1 error" : `${errors.length} errors`} in the code`, detail: "Run: sinth check" });
  else if (real) found.push({ state: "advice", title: `${real === 1 ? "1 warning" : `${real} warnings`} in the code`, detail: "Run: sinth check" });
  else found.push({ state: "ok", title: `${pages.length === 1 ? "1 page" : `${pages.length} pages`} without problems` });
  if (config.edition < CURRENT_EDITION) found.push({ state: "advice", title: `The project uses the defaults of Sinth ${config.edition}`, detail: `sinth upgrade explains and applies those of Sinth ${CURRENT_EDITION}` });
  if (pages.length && !config.site) found.push({ state: "advice", title: "The config has no \"site\" address", detail: HOSTS_WITH_ADDRESS });
  const addresses = errors.length ? [] : [...findFetches(project).keys()];
  if (addresses.length) {
    const lock = readLock(root);
    const missing = addresses.filter(url => !lock.data[url]);
    found.push(missing.length
      ? { state: "advice", title: `${missing.length} of ${addresses.length} fetched sources are not saved`, detail: "Builds depend on those servers being reachable. Run: sinth fetch" }
      : { state: "ok", title: `Fetched data is saved in ${LOCK_FILE} and ${LOCK_FOLDER}/` });
  }
  return found;
}

export function diagnose(folder: string, running: string, latest: string | null): Finding[] {
  const root = realRoot(folder);
  const found = checkInstallation(root, running, latest);
  try {
    const { config, warnings, file } = loadConfig(root, "production");
    found.push(...warnings.map((title): Finding => ({ state: "problem", title })));
    if (file && !warnings.length) found.push({ state: "ok", title: "sinth.config.json is valid" });
    found.push(...checkSite(root, config, new Project(root, config, false)), ...checkGit(root, config));
  } catch (err) {
    if (!(err instanceof SinthError)) throw err;
    found.push({ state: "problem", title: err.message, detail: err.diagnostic.hint });
  }
  return found;
}
