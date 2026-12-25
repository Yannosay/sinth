import { execFile } from "node:child_process";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const run = promisify(execFile);
const cli = fileURLToPath(new URL("../../dist/cli/index.js", import.meta.url));
const ESCAPES = /\u001b\[[\d;]*m/g;

/** Runs the real `sinth` in a sample project and gives its output, without the heading and the measured times. */
export async function sinth(project: URL, ...args: string[]): Promise<string> {
  const { stdout } = await run(process.execPath, [cli, ...args], { cwd: fileURLToPath(project), env: { ...process.env, NO_COLOR: "1", FORCE_COLOR: "0" } });
  const lines = stdout.replace(ESCAPES, "").replace(/, \d+(\.\d+)?m?s$/gm, "").split(/\r?\n/);
  return lines.filter(line => !line.includes("◆")).map(line => line.replace(/^ {2}/, "")).join("\n").trim();
}
