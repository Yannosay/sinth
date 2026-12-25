---
title: The CLI
description: Every sinth command and option.
---

# The CLI

One command does everything. `sinth help` lists the commands, `sinth help build` explains one with examples, and a mistyped command or option gets a suggestion.

Every command accepts `--root <dir>` to work in another folder.

## Your project

| Command | |
|---|---|
| `sinth create [name \| .]` | Creates a project. `--template starter` has a layout, two pages, a 404 page, `sinth:ui` and a test, `minimal` one page, `blank` only the configuration. `create .` uses the current folder, which may already hold `.git/`, editor folders or a README: your README is kept, missing `.gitignore` lines are added, and it stops only if a project file would be overwritten (`--force` overwrites). `--yes` asks nothing. Also `sinth init` |
| `sinth new page <path>` | Creates a page, for example `sinth new page blog/first-post` |
| `sinth new component <Name>` | Creates a component |
| `sinth upgrade` | Shows what a newer Sinth would change in your code and what a new [edition](../reference/stability.md#editions) does. `--write` applies it |
| `sinth skill` | Installs the [Sinth skill](ai-agents.md) for your AI coding agent, from the installed package, so it always matches your version. `--claude` or `--agents` picks the target, `--global` installs it for all projects |
| `sinth lsp` | The [language server](editors.md#other-editors) for editors |
| `sinth info` | Prints versions and project settings, useful for bug reports |
| `sinth completion <shell>` | Completes commands with the Tab key in `bash`, `zsh`, `fish` or `powershell` |

## Build a site

| Command | |
|---|---|
| `sinth dev` | The [dev server](dev-server.md) with hot reload and an error overlay. `--port`, `--host [address]`, `--open`. `--strict-port` fails instead of using the next free port. Also `sinth start` |
| `sinth build` | The [production build](../production/build.md). `--out dist`, `--platform name`, `--report [file]` writes a [JSON report](../production/build.md#build-report), `--locked` fails when [fetched data](../full-stack/data-fetching.md#from-an-address) is not saved, `--verbose` lists every page, `--sourcemap`, `--no-minify` |
| `sinth preview` | Serves the build with clean URLs, `_headers` and `404.html`, like Cloudflare Pages. `--port 4000`, `--host [address]`, `--open` |

## Keep it healthy

| Command | |
|---|---|
| `sinth check` | Checks every page, module, program and test, including [accessibility](../production/accessibility.md), without writing files. `--max-warnings 0` also fails on warnings, `--json` is for tools |
| `sinth test [filter]` | Runs the [tests](../programs/testing.md). `--only text`, `--watch`, `--timeout ms`, `--json` |
| `sinth fmt [files]` | Formats the code. `--check` only lists files that would change and fails when there are any, `sinth fmt -` formats standard input. Also `sinth format` |
| `sinth explain [code]` | Tells what a code such as `E0302` means, with a wrong and a right example. Without a code, lists all |
| `sinth doctor` | Looks at the project as a whole: versions, secrets in git, errors, the site address, fetched data and configuration, each with what to do. `--offline`, `--json` |
| `sinth routes` | Lists every page, server route and redirect with the file it comes from. `--json` |
| `sinth fetch` | Saves the data of [`import fetch`](../full-stack/data-fetching.md#from-an-address), so every build uses the same. `--check` fails when a source has changed |

## Publish it

| Command | |
|---|---|
| `sinth deploy` | Builds and deploys to the configured [`platform`](../production/deploy.md): Cloudflare Pages or Workers (Wrangler), Vercel or Netlify (their CLIs, run with npx). On Cloudflare it also attaches the custom `domains` from the configuration. `--platform name`, `--preview`, `--branch name`, `--project name`, `--create`, `--skip-build` |
| `sinth serve` | The production server for [self-hosting](../production/self-hosting.md): serves the build and runs `functions/` with compression, caching, request logs, a health check and graceful shutdown. `--port 3000`, `--host 0.0.0.0`, `--trust-proxy`, `--log json` (or `text`, `off`) |
| `sinth openapi` | Describes your [API routes](../full-stack/api-routes.md#openapi) as OpenAPI 3.1. `--out openapi.json`, `--title name`, `--api-version 1.0.0` |
| `sinth desktop init` | Prepares a [desktop app](../full-stack/desktop.md), then `sinth desktop dev` opens it with hot reload and `sinth desktop build` makes installers |

## Run Sinth on its own

| Command | |
|---|---|
| `sinth run <file> [arguments]` | Runs a [program](../programs/running.md). `--watch` runs it again after each change, `--eval "print(1)"` runs a text, `-` reads standard input |
| `sinth repl` | A prompt for trying things out |
| `sinth compile <file>` | Writes a program as one JavaScript file for Node.js. `--out file.mjs` |

## For scripts and CI

- The exit code is 0 when all is well and 1 when something failed.
- `--json` output has a `version` and stays compatible within Sinth 6. The look of the other output may change.
- `NO_COLOR=1` turns colors off. This also happens when the output goes to a file.
- Sinth asks the npm registry for a newer version at most once a day and never in CI. `SINTH_NO_UPDATE_CHECK=1` turns it off.
