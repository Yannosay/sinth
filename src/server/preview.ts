import * as fs from "fs";
import * as path from "path";
import { SinthError } from "../compiler/diagnostics";
import { c, log } from "../cli/ui";
import type { SinthConfig } from "../project/config";
import { openBrowser } from "./dev";
import { FunctionsHost } from "./functions";
import { closeOnSignals, createSiteServer, drainMs, HEALTH_PATH, LogEntry, LogFormat, logger, SiteServer } from "./site";
import { displayHost, listen } from "./static";

function requireBuild(outDir: string): void {
  if (!fs.existsSync(outDir)) throw new SinthError("E1000", `No build found at ${outDir}`, undefined, "Run 'sinth build' first");
}

/** Compiles functions/ before the server starts, so a broken route stops the start instead of the first request. */
async function functionsFor(root: string, external: string[]): Promise<FunctionsHost> {
  const functions = new FunctionsHost(root, "production", external);
  await functions.load();
  return functions;
}

export interface PreviewOptions {
  port: number;
  host: string;
  open: boolean;
}

/** Serves the build on this computer, for checking it before a deploy. */
export async function startPreview(root: string, config: SinthConfig, opts: PreviewOptions): Promise<SiteServer> {
  requireBuild(config.outDir);
  const functions = await functionsFor(root, config.server.external);
  const site = createSiteServer({
    dir: config.outDir, base: config.base, redirects: config.redirects, env: functions.env(), routes: () => functions.load(),
    allowedHosts: config.allowedHosts === true || [...config.allowedHosts, opts.host],
    log: (entry: LogEntry) => {
      if (entry.level === "error") log.error(`${entry.method ?? ""} ${entry.path ?? ""}\n${entry.error}`);
    },
  });
  const port = await listen(site.server, opts.port, opts.host);
  closeOnSignals(site);
  const url = `http://${displayHost(opts.host)}:${port}${config.base}`;
  log.blank();
  console.log(`  ${c.green("➜")}  ${c.bold("Preview:")} ${c.cyan(url)}`);
  console.log(`  ${c.gray("Serving " + (path.relative(process.cwd(), config.outDir) || ".") + " with production headers" + (functions.enabled ? " and server routes" : ""))}`);
  log.blank();
  if (port !== opts.port) log.warn(`Port ${opts.port} is in use, using ${port} instead`);
  if (opts.open) openBrowser(url);
  return site;
}

export interface ServeOptions {
  port: number;
  host: string;
  trustProxy: boolean;
  log: LogFormat;
}

/** The production server for self-hosting. Fails instead of moving to another port when the port is taken. */
export async function startServer(root: string, config: SinthConfig, opts: ServeOptions): Promise<SiteServer> {
  requireBuild(config.outDir);
  const functions = await functionsFor(root, config.server.external);
  const write = logger(opts.log);
  const site = createSiteServer({
    dir: config.outDir, base: config.base, redirects: config.redirects, env: { ...functions.env(), ...process.env }, routes: () => functions.load(),
    trustProxy: opts.trustProxy, maxBodyBytes: config.server.maxBodyMb * 1024 * 1024, metricsToken: process.env.SINTH_METRICS_TOKEN, browserErrors: config.errorReporting === true, log: write,
  });
  await listen(site.server, opts.port, opts.host, 0).catch((err: NodeJS.ErrnoException) => {
    if (err.code === "EADDRINUSE") throw new SinthError("E0805", `Port ${opts.port} is already in use`, undefined, "Stop the other server on that port, or set another one with --port or PORT");
    throw err;
  });
  closeOnSignals(site, write, drainMs(process.env.SINTH_DRAIN_SECONDS, config.server.drainSeconds));
  write?.({ time: new Date().toISOString(), level: "info", msg: "Listening", host: opts.host, port: opts.port, health: HEALTH_PATH });
  return site;
}
