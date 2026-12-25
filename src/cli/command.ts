import * as fs from "fs";
import * as path from "path";
import { Diagnostic, setDisplayRoot, SinthError } from "../compiler/diagnostics";
import { loadConfig, Platform, PLATFORMS, realRoot } from "../project/config";
import { PACKAGE_ROOT, Project } from "../project/project";
import { FlagSpec, ParsedArgs } from "./args";
import { log } from "./ui";

export const VERSION = (JSON.parse(fs.readFileSync(path.join(PACKAGE_ROOT, "package.json"), "utf-8")) as { version: string }).version;

export const GROUPS = ["Your project", "Build a site", "Keep it healthy", "Publish it", "Run Sinth on its own"] as const;

export interface Command {
  group: typeof GROUPS[number];
  summary: string;
  usage: string;
  examples?: [string, string][];
  docs?: string;
  flags: Record<string, FlagSpec>;
  passThrough?: boolean;
  run(args: ParsedArgs): Promise<number>;
}

export type Commands = Record<string, Command>;

export const ROOT_FLAG: Record<string, FlagSpec> = {
  root: { type: "string", description: "Project root (default: current directory)" },
};

export function countWarnings(list: Diagnostic[]): number {
  return list.filter(d => d.severity === "warning").length;
}

export function projectRoot(args: ParsedArgs): string {
  return realRoot(String(args.flags.root ?? process.cwd()));
}

export function portFlag(args: ParsedArgs, fallback: number, env?: string): number {
  const port = Number(args.flags.port ?? (env || fallback));
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new SinthError("E1202", `'${args.flags.port ?? env}' is not a port number (0-65535)`);
  return port;
}

export function openProject(args: ParsedArgs, mode: "development" | "production"): Project {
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

