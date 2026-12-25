# ![Sinth](/.github/assets/repo_cover.png)

[![npm version](https://img.shields.io/npm/v/@yannosay/sinth?color=a855f7&label=npm&style=for-the-badge)](https://www.npmjs.com/package/@yannosay/sinth) [![downloads](https://img.shields.io/npm/dt/@yannosay/sinth?color=c084fc&label=downloads&style=for-the-badge)](https://www.npmjs.com/package/@yannosay/sinth) [![CI](https://img.shields.io/github/actions/workflow/status/Yannosay/sinth/ci.yml?branch=main&label=CI&style=for-the-badge)](https://github.com/Yannosay/sinth/actions) [![license](https://img.shields.io/npm/l/@yannosay/sinth?color=a78bfa&style=for-the-badge)](./LICENSE)

Sinth is a compiled, type-checked language for websites, web apps and the programs around them. A `.sinth` file holds a page's markup, state, functions and styles. The compiler checks the whole project, renders every page to HTML and bundles the interactive parts into plain JavaScript. Router, component library, server, tests, formatter and deployment are part of it.

```sinth
title = "Counter"

var num count = 0

Main {
  Heading(level: 1) { "Count: " + count }
  Button(onClick: count += 1) { "Increment" }
}
```

A visitor downloads 0.3 kB of HTML and 2.3 kB of JavaScript for this page (gzipped, runtime included).

[Playground](https://sinth.yannosay.com/playground) · [Documentation](https://sinth.yannosay.com/docs) · [Tutorial](https://sinth.yannosay.com/docs/getting-started/tutorial)

## Get started

```bash
npx @yannosay/sinth create my-site
cd my-site
npm install
npm run dev
```

Requires Node.js 20.19 or newer. Coming from Sinth 5? See [From Sinth 5 to 6](https://sinth.yannosay.com/docs/reference/migration).

## Features

- **Reactive state.** Assigning to a `var`, or changing an array or object in place, updates the page. The compiler knows which part of the page uses which variable, so an update touches only those parts, however large the page is.
- **Compile-time checks.** Unknown names, wrong arguments, misspelled fields, missing cases and type mismatches are errors with a code frame and a suggestion. Your own types (`type Status = "open" | "paid"`) are checked in functions, components, loops and imported data.
- **Prerendered pages.** Every page is finished HTML. Pages without interactivity load no framework code, and interactive ones only the parts of the runtime they use.
- **Loading, errors and motion in markup.** `await loadOrders() { "Loading" } then orders { ... } catch err, retry { ... }`, `try { ... } catch`, and `transition` for content, lists and page changes.
- **Routing.** Files in `pages/` are routes, `pages/blog/[slug].sinth` generates one page per item, and links between pages load without a full reload, with a short move, ease and blur.
- **API routes.** Files in `functions/` handle requests with the standard Fetch API. `route()` checks and converts the input, answers with clear errors and describes the API as OpenAPI. They run on your own server or in a container, and on Cloudflare, Vercel and Netlify.
- **Data.** `import fetch rates from "https://..."` loads data while building and can keep it in your repository, so every build is the same.
- **Live data.** On a self-hosted server, a route publishes to a `channel()` and every open page updates through `live()`. With several instances or on Cloudflare, `live()` reads from your database or a broker. `query()` from `sinth:data` handles loading states, retries, timeouts and stale answers.
- **Self-hosting.** `"platform": "node"` builds one server file without dependencies and a Dockerfile, with compression, caching, JSON request logs, health checks and graceful shutdown. `sinth serve` runs the same server from the project.
- **Components.** Parameters, two-way bindings, slots and scoped styles, plus `sinth:ui`, a built-in library of 45 accessible components (forms, date and file fields, dialogs, tables, menus, a command palette, long lists) in four looks. Components can be exported as web components for use on other sites.
- **Desktop apps.** `sinth desktop` packages the same project as a native app for Windows, macOS and Linux (Tauri 2, installers of a few MB), and `sinth:desktop` adds file dialogs, notifications and window control that fall back to web APIs in a browser.
- **Checks for teams.** `sinth check` and `sinth build` report missing labels, alternative texts and other accessibility problems with file and line. A `policy` limits the licenses and hosts a site may use, `budgets` limit page sizes, and `sinth build --report` writes the evidence as JSON.
- **Production config.** Environment variables through `sinth:env` (only `PUBLIC_` names reach the browser), and redirects and headers written once for every host.
- **Programs and tests.** `sinth run report.sinth` runs a file on its own, with files, input and other programs through `sinth:system`. `sinth test` runs tests of functions and components.
- **Stable.** What a project can use is recorded and tested before every release, and new defaults arrive as editions that you switch on. See [Stability](https://sinth.yannosay.com/docs/reference/stability).
- **Tooling.** A formatter, a language server for every editor, a project check-up, error explanations and automatic upgrades. Hot reload that keeps state, npm packages, TypeScript and SCSS imports, security headers and a Content Security Policy without inline scripts, and builds for your own server or container, Cloudflare, Vercel, Netlify, GitHub Pages and any static host. Sources can live in the project root or in an `app/` folder.

## A component

```sinth
-- components/TodoList.sinth
import { Button, Checkbox, Field } from "sinth:ui"

component TodoList(str title = "Todos") {
  persist var obj[] todos = []
  var str draft = ""
  computed num left = todos.filter((t) => not t.done).length

  function add() {
    if draft.trim() == "" return
    todos.push({ text: draft.trim(), done: false })
    draft = ""
  }

  Section {
    Heading(level: 2) { title + " (" + left + " left)" }
    Form(onSubmit.prevent: add()) {
      Field(label: "New todo", value: draft)
      Button(type: "submit") { "Add" }
    }
    Ul {
      for todo in todos {
        Li(class: { done: todo.done }) {
          Checkbox(label: todo.text, checked: todo.done)
        }
      } else {
        Li { "Nothing to do." }
      }
    }
  }

  style {
    .done { textDecoration: "line-through"; opacity: 0.6 }
  }
}
```

## Commands

| Command | |
|---|---|
| `sinth create [name]` | Scaffold a project |
| `sinth dev` | Dev server with hot reload |
| `sinth build` | Production build in `dist/` |
| `sinth preview` | Serve the build and `functions/` locally |
| `sinth deploy` | Deploy to Cloudflare, Vercel or Netlify (your own server: see [Self-hosting](https://sinth.yannosay.com/docs/production/self-hosting)) |
| `sinth check` | Check the project without building (`--json` for tools) |
| `sinth test`, `sinth fmt` | Run tests, format the code |
| `sinth doctor`, `sinth explain`, `sinth upgrade` | Look over the project, explain an error, move to a newer Sinth |
| `sinth run`, `sinth repl` | Run a program, try things out |
| `sinth new page/component` | Add files |
| `sinth skill` | Teach your AI coding agent Sinth |

`sinth help` lists all of them. See [The CLI](https://sinth.yannosay.com/docs/tooling/cli).

## Editors

- VS Code: download `sinth-vscode-*.vsix` from the [latest release](https://github.com/Yannosay/sinth/releases/latest) and run **Extensions: Install from VSIX**.
- Neovim, Helix, Zed, Sublime Text and others: the language server `sinth lsp`. See [Editor support](https://sinth.yannosay.com/docs/tooling/editors).
- [Sinth IDE](https://sinth.yannosay.com/download): a desktop editor made for Sinth (Windows, macOS, Linux).

## AI agents

In a Sinth project, run `npx sinth skill` to install the Sinth skill for Claude Code, Codex, Cursor, Copilot and other coding agents. Or paste this into your agent:

```text
Install the Sinth skill: fetch https://sinth.yannosay.com/agents.md and follow its instructions exactly.
```

The skill is also in this package under [`skills/sinth/`](./skills/sinth). See [AI agents](https://sinth.yannosay.com/docs/tooling/ai-agents).

## Links

Documentation source: [docs/](./docs) · [Changelog](./CHANGELOG.md) · [Issues](https://github.com/Yannosay/sinth/issues) · [Security](./SECURITY.md) · [Contributing](./CONTRIBUTING.md)

## License

Sinth is licensed under the [AGPL-3.0](./LICENSE) with a [runtime exception](./RUNTIME-EXCEPTION.md): the sites you build with it, including the Sinth runtime code they contain, are yours to license however you like. The AGPL applies to Sinth itself.
