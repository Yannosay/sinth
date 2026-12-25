import * as childProcess from "node:child_process";
import * as fs from "node:fs";
import * as path from "node:path";
import * as readline from "node:readline/promises";

const withParent = file => {
  fs.mkdirSync(path.dirname(path.resolve(file)), { recursive: true });
  return file;
};

export const readText = file => fs.readFileSync(file, "utf-8").replace(/^\uFEFF/, "");
export const writeText = (file, text) => fs.writeFileSync(withParent(file), text);
export const appendText = (file, text) => fs.appendFileSync(withParent(file), text);
export const exists = file => fs.existsSync(file);
export const makeFolder = folder => { fs.mkdirSync(folder, { recursive: true }); };
export const remove = file => fs.rmSync(file, { recursive: true, force: true });
export const copy = (from, to) => fs.cpSync(from, withParent(to), { recursive: true });
export const env = name => process.env[name];
export const exit = code => process.exit(code);
export const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

export function readJson(file) {
  try {
    return JSON.parse(readText(file));
  } catch (err) {
    if (err instanceof SyntaxError) throw new Error(`${file} is not valid JSON: ${err.message}`);
    throw err;
  }
}

export function readLines(file) {
  const lines = readText(file).split(/\r?\n/);
  if (lines[lines.length - 1] === "") lines.pop();
  return lines;
}

export function list(folder, deep) {
  const out = [];
  const walk = (dir, prefix) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
      const name = prefix + entry.name;
      if (deep && entry.isDirectory()) walk(path.join(dir, entry.name), `${name}/`);
      else out.push(name);
    }
  };
  walk(folder, "");
  return out;
}

export function move(from, to) {
  try {
    fs.renameSync(from, withParent(to));
  } catch (err) {
    if (err.code !== "EXDEV") throw err;
    copy(from, to);
    remove(from);
  }
}

export function run(command, args, { cwd, env: extra, input, show = false } = {}) {
  const result = childProcess.spawnSync(command, args, {
    cwd, input, encoding: "utf-8", windowsHide: true, maxBuffer: 256 * 1024 * 1024, env: { ...process.env, ...extra },
    stdio: show ? [input === undefined ? "inherit" : "pipe", "inherit", "inherit"] : "pipe",
  });
  if (result.error) throw new Error(result.error.code === "ENOENT" ? `Command not found: ${command}` : `${command} failed: ${result.error.message}`);
  return { code: result.status ?? 1, out: result.stdout ?? "", err: result.stderr ?? "" };
}

export async function ask(question, fallback) {
  const prompt = readline.createInterface({ input: process.stdin, output: process.stdout });
  try {
    return (await prompt.question(`${question.trimEnd()} `)) || fallback;
  } finally {
    prompt.close();
  }
}

export async function readInput() {
  if (process.stdin.isTTY) return "";
  const parts = [];
  for await (const part of process.stdin) parts.push(part);
  return Buffer.concat(parts).toString("utf-8");
}
