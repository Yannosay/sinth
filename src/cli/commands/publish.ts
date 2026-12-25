import * as fs from "fs";
import * as path from "path";
import { setDisplayRoot, SinthError } from "../../compiler/diagnostics";
import { deploy } from "../../deploy/cloudflare";
import { buildProject } from "../../project/build";
import { loadConfig } from "../../project/config";
import { FunctionsHost } from "../../server/functions";
import { openApi } from "../../server/openapi";
import { startServer } from "../../server/preview";
import type { LogFormat } from "../../server/site";
import { Commands, openProject, portFlag, projectRoot, ROOT_FLAG, VERSION } from "../command";
import { desktopInit, desktopRun } from "../desktop";
import { c, count, formatMs, header, log, printDiagnostic } from "../ui";

export const publishCommands: Commands = {
  deploy: {
    group: "Publish it",
    docs: "production/deploy",
    examples: [
      ["sinth deploy --preview", "Publish to an address only you know"],
      ["sinth deploy --create", "The first time: also create the project"],
    ],
    summary: "Build and deploy (Cloudflare Pages or Workers, Vercel, Netlify)",
    usage: "sinth deploy [--platform name] [--preview] [--branch name] [--project name] [--create] [--skip-build]",
    flags: {
      ...ROOT_FLAG,
      preview: { type: "boolean", description: "Deploy to a preview URL instead of production" },
      branch: { type: "string", description: "Branch name for the deployment" },
      project: { type: "string", description: "Cloudflare Pages project or Worker name" },
      platform: { type: "string", description: "Override \"platform\" from sinth.config.json" },
      create: { type: "boolean", description: "Create the Pages project first" },
      "skip-build": { type: "boolean", description: "Deploy the existing build without rebuilding" },
    },
    async run(args) {
      header("deploy", VERSION);
      const project = openProject(args, "production");
      if (!args.flags["skip-build"]) {
        const out = await buildProject(project, { write: true });
        for (const w of out.warnings) printDiagnostic(w);
        log.success(`Built ${count(out.pages.length, "page")} in ${formatMs(out.durationMs)}`);
      }
      await deploy(project.root, project.config, {
        preview: !!args.flags.preview,
        branch: args.flags.branch as string | undefined,
        projectName: args.flags.project as string | undefined,
        create: !!args.flags.create,
      });
      return 0;
    },
  },
  serve: {
    group: "Publish it",
    docs: "production/self-hosting",
    examples: [
      ["sinth serve --port 8080 --trust-proxy", "Behind nginx, Caddy or a load balancer"],
    ],
    summary: "Run the production server (self-hosting)",
    usage: "sinth serve [--port 3000] [--host 0.0.0.0] [--trust-proxy] [--log json|text|off]",
    flags: {
      ...ROOT_FLAG,
      port: { type: "number", alias: "p", description: "Port to listen on (default: PORT, then server.port)" },
      host: { type: "string", description: "Address to listen on (default: HOST, then server.host)" },
      out: { type: "string", description: "Directory to serve (default: outDir)" },
      "trust-proxy": { type: "boolean", description: "Read the client address and scheme from X-Forwarded-* headers" },
      log: { type: "string", description: "Request log: json, text or off (default: text in a terminal, otherwise json)" },
    },
    async run(args) {
      const project = openProject(args, "production");
      const server = project.config.server;
      const format = String(args.flags.log ?? process.env.SINTH_LOG ?? (process.stdout.isTTY ? "text" : "json"));
      if (!["json", "text", "off"].includes(format)) throw new SinthError("E1202", `Option '--log' expects json, text or off, got '${format}'`);
      await startServer(project.root, project.config, {
        port: portFlag(args, server.port, process.env.PORT),
        host: String(args.flags.host ?? (process.env.HOST || server.host)),
        trustProxy: !!(args.flags["trust-proxy"] ?? server.trustProxy),
        log: format as LogFormat,
      });
      return -1;
    },
  },
  desktop: {
    group: "Publish it",
    summary: "Package the site as a native desktop app (Tauri)",
    usage: "sinth desktop init [--name \"My App\"] [--identifier com.acme.app] | sinth desktop dev | sinth desktop build [--debug]",
    flags: {
      ...ROOT_FLAG,
      name: { type: "string", description: "App name shown in the title bar and installers (init)" },
      identifier: { type: "string", description: "Reverse-DNS app id, like com.acme.orders (init)" },
      force: { type: "boolean", description: "Write src-tauri/ again (init)" },
      debug: { type: "boolean", description: "Build an unoptimized app with dev tools (build)" },
    },
    async run(args) {
      const sub = args.positionals[0];
      const root = projectRoot(args);
      header("desktop", VERSION);
      if (sub === "init") {
        await desktopInit(root, { name: args.flags.name as string | undefined, identifier: args.flags.identifier as string | undefined, force: !!args.flags.force }, VERSION);
      } else if (sub === "dev" || sub === "build") {
        await desktopRun(root, sub, sub === "build" && args.flags.debug ? ["--debug"] : []);
      } else {
        throw new SinthError("E1200", "Usage: sinth desktop init | dev | build", undefined, "Start with: sinth desktop init");
      }
      return 0;
    },
  },
  openapi: {
    group: "Publish it",
    examples: [
      ["sinth openapi --out openapi.json", "Write the description to a file"],
    ],
    summary: "Describe the API in functions/ as an OpenAPI document",
    usage: "sinth openapi [--out openapi.json] [--title name] [--api-version 1.0.0]",
    flags: {
      ...ROOT_FLAG,
      out: { type: "string", alias: "o", description: "File to write (default: print it)" },
      title: { type: "string", description: "Name of the API (default: the name in package.json)" },
      "api-version": { type: "string", description: "Version of the API (default: the version in package.json)" },
    },
    async run(args) {
      const root = projectRoot(args);
      setDisplayRoot(root);
      const { config } = loadConfig(root, "production");
      const file = path.join(root, "package.json");
      const pkg = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf-8")) as { name?: string; version?: string } : {};
      const routes = await new FunctionsHost(root, "production", config.server.external).load();
      const { document, undescribed } = openApi(routes, { title: String(args.flags.title ?? pkg.name ?? path.basename(root)), version: String(args.flags["api-version"] ?? pkg.version ?? "1.0.0"), url: config.site || undefined });
      const text = JSON.stringify(document, null, 2) + "\n";
      if (typeof args.flags.out === "string") {
        const out = path.resolve(args.flags.out);
        fs.mkdirSync(path.dirname(out), { recursive: true });
        fs.writeFileSync(out, text);
        log.success(`Wrote ${c.cyan(path.relative(process.cwd(), out))}`);
      } else process.stdout.write(text);
      for (const name of undescribed) console.error(`${c.yellow("!")} ${name} is not described. Wrap its handler in route(...)`);
      return 0;
    },
  },
};
