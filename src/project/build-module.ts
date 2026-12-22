import { spawnSync } from "child_process";
import * as crypto from "crypto";
import * as fs from "fs";
import * as path from "path";
import { Loc, SinthError } from "../compiler/diagnostics";
import type { BuildModuleResult } from "./build-module-runner";
import { loadEnv } from "./env";

/**
 * Runs a JavaScript or TypeScript module while the site is built and returns its default export:
 * content for `import posts from "./posts.ts?build"` and files like `pages/feed.xml.ts`. It runs in
 * its own process, so it may be asynchronous, and nothing it does reaches the compiler.
 */

const RUNNER = path.join(__dirname, "build-module-runner.js");
const TIMEOUT = 120_000;
const MAX_OUTPUT = 16 * 1024 * 1024;

export const GENERATED_FILE = /^([^_.].*\.(?!(?:d|test|spec|server)\.)[a-z0-9]+)\.(?:js|mjs|ts)$/i;

export function runBuildModule(root: string, file: string, dev: boolean, loc?: Loc): BuildModuleResult {
  const dir = path.join(root, ".sinth", "build");
  fs.mkdirSync(dir, { recursive: true });
  const id = `${crypto.createHash("sha256").update(file).digest("hex").slice(0, 12)}-${process.pid}-${Date.now().toString(36)}`;
  const bundle = path.join(dir, id + ".mjs");
  const output = path.join(dir, id + ".json");
  const rel = path.relative(root, file).replace(/\\/g, "/");
  try {
    const run = spawnSync(process.execPath, ["--enable-source-maps", RUNNER, file, bundle, output], {
      cwd: root, encoding: "utf-8", timeout: TIMEOUT, maxBuffer: MAX_OUTPUT, stdio: ["ignore", "pipe", "pipe"], windowsHide: true,
      env: { ...loadEnv(root, dev ? "development" : "production"), ...process.env, NODE_ENV: dev ? "development" : "production" },
    });
    if (run.stdout || run.stderr) process.stderr.write(run.stdout + run.stderr);
    if ((run.error as NodeJS.ErrnoException | undefined)?.code === "ETIMEDOUT") {
      throw new SinthError("E0612", `${rel} did not finish within ${TIMEOUT / 1000} seconds`, loc, "Look for a request that never answers");
    }
    if (!fs.existsSync(output)) throw new SinthError("E0612", `${rel} ended without a result (exit code ${run.status ?? "none"})`, loc, "It must have a default export and must not call process.exit()");
    const result = JSON.parse(fs.readFileSync(output, "utf-8")) as BuildModuleResult;
    if (result.kind === "error") {
      throw new SinthError("E0612", `${rel} failed: ${result.message}`, result.file ? { file: result.file, line: result.line ?? 1, col: result.col ?? 1 } : loc, result.hint);
    }
    return result;
  } finally {
    fs.rmSync(bundle, { force: true });
    fs.rmSync(output, { force: true });
  }
}
