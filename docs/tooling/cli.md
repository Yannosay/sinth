---
title: The CLI
description: Every sinth command and option.
---

# The CLI

```
sinth create [name | .] [--template starter|minimal|blank] [--yes] [--force]
sinth dev     [--port 3000] [--strict-port] [--host [address]] [--open]
sinth build   [--out dist] [--platform name] [--report [file]] [--no-minify] [--sourcemap]
sinth preview [--port 4000] [--host [address]] [--open]
sinth serve   [--port 3000] [--host 0.0.0.0] [--trust-proxy] [--log json|text|off]
sinth deploy  [--platform name] [--preview] [--branch name] [--project name] [--create] [--skip-build]
sinth check   [--json] [--max-warnings n]
sinth routes  [--json]
sinth skill   [--claude | --agents] [--global]
sinth desktop init [--name "My App"] [--identifier com.acme.app] | dev | build [--debug]
sinth new page <path> | sinth new component <Name>
sinth info
sinth version
sinth help [command]
```

Every command accepts `--root <dir>` to run against another folder. Aliases: `init` = `create`, `start` = `dev`.

| Command | What it does |
|---|---|
| `create` | Scaffolds a project. Templates: `starter` (layout, two pages, 404, sinth:ui), `minimal` (one page, no sinth:ui), `blank` (config only). `create .` uses the current folder, which may already hold `.git/`, editor folders or a README: your README is kept, missing `.gitignore` lines are added, and it stops only if a project file would be overwritten (`--force` overwrites). |
| `dev` | Dev server with hot reload, state and scroll preservation and an error overlay. `--strict-port` fails instead of moving to the next free port. |
| `build` | Production build: prerendering, minification, code splitting, hashed assets, headers, redirects, sitemap and `llms.txt`, plus the files the `platform` needs. `--platform` overrides the config, `--report` writes a [JSON report](../production/build.md#build-report). |
| `preview` | Serves the build with clean URLs, `_headers` and `404.html`, like Cloudflare Pages. |
| `serve` | The production server for [self-hosting](../production/self-hosting.md): serves the build and runs `functions/` with compression, caching, request logs, a health check and graceful shutdown. |
| `deploy` | Builds and deploys to the configured `platform`: Cloudflare Pages or Workers (Wrangler), Vercel or Netlify (their CLIs, run with npx). On Cloudflare it also attaches the custom `domains` from the config. |
| `check` | Type-checks every page and module and looks for [accessibility problems](../production/accessibility.md), without writing files. `--json` prints machine-readable diagnostics. `--max-warnings 0` fails on any warning, for CI. |
| `routes` | Lists every page, server route and redirect with the file it comes from. |
| `skill` | Installs the [Sinth skill](./ai-agents.md) for your AI coding agent from the installed package, so it always matches your Sinth version. Claude Code when the project has `.claude/` or `CLAUDE.md`, otherwise `.agents/skills/sinth` plus a section in `AGENTS.md`. |
| `desktop` | Packages the project as a [desktop app](../full-stack/desktop.md): `init` writes `src-tauri/`, `dev` opens the app with hot reload, `build` makes installers. |
| `new` | Creates a page (`sinth new page blog/first-post`) or component (`sinth new component ProductCard`). |
| `info` | Prints versions and project settings, useful for bug reports. |

The CLI checks for updates at most once a day (never in CI). Disable with `SINTH_NO_UPDATE_CHECK=1`. Disable colors with `NO_COLOR=1`.
