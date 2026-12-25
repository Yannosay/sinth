import { spawnSync } from "child_process";
import * as crypto from "crypto";
import * as fs from "fs";
import * as path from "path";
import { Loc, SinthError } from "../compiler/diagnostics";
import type { FetchedFile } from "./fetch-runner";

export const LOCK_FILE = "sinth.lock.json";
export const LOCK_FOLDER = "fetched";
const RUNNER = path.join(__dirname, "fetch-runner.js");

interface LockEntry {
  file: string;
  sha256: string;
}

interface Lock {
  version: 1;
  data: Record<string, LockEntry>;
}

interface Remote {
  text: string;
  json: boolean;
}

const sha256 = (text: string): string => crypto.createHash("sha256").update(text).digest("hex");
const cacheFile = (root: string, url: string): string => path.join(root, ".sinth", "fetch", `${sha256(url).slice(0, 24)}.json`);

export function checkAddress(address: string, loc?: Loc): void {
  let url: URL | undefined;
  try {
    url = new URL(address);
  } catch {
    url = undefined;
  }
  const local = url?.protocol === "http:" && /^(localhost|127\.0\.0\.1|\[::1\])$/.test(url.hostname);
  if (!url || (url.protocol !== "https:" && !local)) throw new SinthError("E0617", `'import fetch' needs an https address, got '${address}'`, loc, "Write the full address, like \"https://example.com/data.json\". Files of the project need no 'fetch'");
  if (url.username || url.password) throw new SinthError("E0617", "The address contains a password, which would be stored in the repository", loc, "Request it in a module that reads the password from the environment: import data from \"./data.ts?build\"");
}

export function download(root: string, url: string, loc?: Loc): Remote {
  const output = `${cacheFile(root, url)}.${process.pid}`;
  fs.mkdirSync(path.dirname(output), { recursive: true });
  const proxy = process.env.HTTPS_PROXY || process.env.https_proxy ? { NODE_USE_ENV_PROXY: "1" } : {};
  try {
    const run = spawnSync(process.execPath, [RUNNER, url, output], { stdio: ["ignore", "ignore", "pipe"], timeout: 120_000, windowsHide: true, encoding: "utf-8", env: { ...process.env, ...proxy } });
    if (!fs.existsSync(output)) throw new SinthError("E0617", `Cannot fetch ${url}: ${run.stderr.trim().split("\n").pop() || "the request did not finish"}`, loc);
    const result = JSON.parse(fs.readFileSync(output, "utf-8")) as FetchedFile;
    if (result.error) throw new SinthError("E0617", `Cannot fetch ${url}: ${result.error}`, loc, result.hint);
    const text = Buffer.from(result.body, "base64").toString("utf-8").replace(/^\uFEFF/, "");
    return { text, json: /[/+]json\b/i.test(result.type) || /\.json$/i.test(new URL(url).pathname) };
  } finally {
    fs.rmSync(output, { force: true });
  }
}

export function readLock(root: string): Lock {
  const file = path.join(root, LOCK_FILE);
  if (!fs.existsSync(file)) return { version: 1, data: {} };
  try {
    const lock = JSON.parse(fs.readFileSync(file, "utf-8")) as Lock;
    if (lock.version !== 1 || typeof lock.data !== "object") throw new Error("it was written by a newer version of Sinth");
    return lock;
  } catch (err) {
    throw new SinthError("E0618", `${LOCK_FILE} cannot be read: ${(err as Error).message}`, undefined, "Restore it from your repository, or delete it and run: sinth fetch");
  }
}

function parsed(remote: Remote, url: string, loc?: Loc): unknown {
  if (!remote.json) return remote.text;
  try {
    return JSON.parse(remote.text);
  } catch (err) {
    throw new SinthError("E0617", `${url} did not answer with valid JSON: ${(err as Error).message}`, loc);
  }
}

export class RemoteData {
  private readonly loaded = new Map<string, unknown>();
  private lock: Lock | undefined;
  lockedOnly = false;

  constructor(private readonly root: string, private readonly dev: boolean) {}

  forget(): void {
    this.loaded.clear();
    this.lock = undefined;
  }

  read(url: string, loc?: Loc): unknown {
    if (this.loaded.has(url)) return this.loaded.get(url);
    const value = this.fromLock(url, loc) ?? this.live(url, loc);
    this.loaded.set(url, value.value);
    return value.value;
  }

  private fromLock(url: string, loc?: Loc): { value: unknown } | undefined {
    this.lock ??= readLock(this.root);
    const entry = Object.hasOwn(this.lock.data, url) ? this.lock.data[url] : undefined;
    if (!entry) {
      if (this.lockedOnly) throw new SinthError("E0618", `${url} is not in ${LOCK_FILE}`, loc, "Run 'sinth fetch' and commit the result");
      return undefined;
    }
    const file = path.join(this.root, LOCK_FOLDER, path.basename(entry.file));
    if (!fs.existsSync(file)) throw new SinthError("E0618", `${LOCK_FOLDER}/${entry.file} is missing`, loc, "Run 'sinth fetch' and commit the result");
    const text = fs.readFileSync(file, "utf-8").replace(/\r\n/g, "\n");
    if (sha256(text) !== entry.sha256) throw new SinthError("E0618", `${LOCK_FOLDER}/${entry.file} is not the file 'sinth fetch' saved`, loc, "Run 'sinth fetch' again, or restore the file from your repository");
    return { value: parsed({ text, json: file.endsWith(".json") }, url, loc) };
  }

  private live(url: string, loc?: Loc): { value: unknown } {
    const cache = cacheFile(this.root, url);
    try {
      const remote = download(this.root, url, loc);
      const value = parsed(remote, url, loc);
      if (this.dev) fs.writeFileSync(cache, JSON.stringify(remote));
      return { value };
    } catch (err) {
      if (!this.dev || !fs.existsSync(cache)) throw err;
      process.stderr.write(`${(err as Error).message}. Using the answer from ${fs.statSync(cache).mtime.toLocaleString()}\n`);
      return { value: parsed(JSON.parse(fs.readFileSync(cache, "utf-8")) as Remote, url, loc) };
    }
  }
}

export interface FetchChange {
  url: string;
  state: "new" | "changed" | "same" | "removed";
}

export function updateLock(root: string, addresses: Map<string, Loc>, write: boolean): FetchChange[] {
  const old = readLock(root);
  const changes: FetchChange[] = [];
  const next: Lock = { version: 1, data: {} };
  const texts = new Map<string, string>();
  for (const [url, loc] of [...addresses].sort(([a], [b]) => (a < b ? -1 : 1))) {
    const remote = download(root, url, loc);
    parsed(remote, url, loc);
    const text = remote.text.replace(/\r\n/g, "\n");
    const { hostname, pathname } = new URL(url);
    const stem = `${hostname}${pathname}`.replace(/\.(json|txt|csv|md)$/i, "").replace(/[^a-z0-9]+/gi, "-").replace(/^-+|-+$/g, "").slice(0, 60);
    const file = `${stem}-${sha256(url).slice(0, 8)}${remote.json ? ".json" : ".txt"}`;
    const before = Object.hasOwn(old.data, url) ? old.data[url] : undefined;
    next.data[url] = { file, sha256: sha256(text) };
    texts.set(file, text);
    changes.push({ url, state: !before ? "new" : before.sha256 === next.data[url].sha256 ? "same" : "changed" });
  }
  for (const url of Object.keys(old.data)) if (!next.data[url]) changes.push({ url, state: "removed" });
  if (!write) return changes;
  const folder = path.join(root, LOCK_FOLDER);
  const kept = new Set(texts.keys());
  for (const { file } of Object.values(old.data)) if (!kept.has(file)) fs.rmSync(path.join(folder, path.basename(file)), { force: true });
  if (texts.size) fs.mkdirSync(folder, { recursive: true });
  for (const [file, text] of texts) fs.writeFileSync(path.join(folder, file), text);
  if (texts.size) fs.writeFileSync(path.join(root, LOCK_FILE), JSON.stringify(next, null, 2) + "\n");
  else fs.rmSync(path.join(root, LOCK_FILE), { force: true });
  return changes;
}
