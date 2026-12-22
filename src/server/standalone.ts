import type { AddressInfo } from "net";
import * as path from "path";
import type { Redirect } from "../deploy/redirects";
import { LoadedRoute } from "./functions-router";
import { closeOnSignals, createSiteServer, drainMs, LogFormat, logger } from "./site";

/** Entry of `platform: "node"` builds: configured by the build, overridable with environment variables. */
export interface StandaloneConfig {
  dir: string;
  base: string;
  redirects: Redirect[];
  port: number;
  host: string;
  trustProxy: boolean;
  maxBodyMb: number;
  drainSeconds: number;
  browserErrors?: boolean;
  routes: LoadedRoute[];
}

export function serveStandalone(config: StandaloneConfig): void {
  const env = process.env;
  const format = (["json", "text", "off"] as LogFormat[]).find(f => f === env.SINTH_LOG) ?? "json";
  const log = logger(format);
  const port = Number(env.PORT ?? config.port);
  const host = env.HOST || config.host;
  const site = createSiteServer({
    dir: path.resolve(config.dir), base: config.base, redirects: config.redirects, env: { ...env }, log,
    routes: async () => config.routes,
    trustProxy: env.SINTH_TRUST_PROXY ? /^(1|true)$/.test(env.SINTH_TRUST_PROXY) : config.trustProxy,
    maxBodyBytes: config.maxBodyMb * 1024 * 1024, metricsToken: env.SINTH_METRICS_TOKEN, browserErrors: config.browserErrors,
  });
  closeOnSignals(site, log, drainMs(env.SINTH_DRAIN_SECONDS, config.drainSeconds));
  site.server.on("error", err => {
    process.stderr.write(`Cannot listen on ${host}:${port}: ${err.message}\n`);
    process.exit(1);
  });
  site.server.listen(port, host, () => log?.({ time: new Date().toISOString(), level: "info", msg: "Listening", host, port: (site.server.address() as AddressInfo).port }));
}
