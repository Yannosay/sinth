---
title: Introduction
description: What Sinth is, what it is good at and how it works.
---

# Introduction

Sinth is a compiled, type-checked language for websites, web apps and the programs around them. Markup, state, logic and styles share one readable syntax. The compiler checks the whole project and turns it into plain HTML, CSS and JavaScript that any host can serve.

```sinth live
var num count = 0
computed str label = count == 1 ? "time" : "times"

Main {
  Heading(level: 1) { "Hello, Sinth" }
  Button(onClick: count += 1) { "Clicked " + count + " " + label }
}

style {
  main { fontFamily: "system-ui, sans-serif"; padding: "2rem" }
  button { font: "inherit"; padding: "0.5rem 1rem" }
}
```

## What you get

- **One file per page or component.** Markup, state, functions and scoped styles live together, without boilerplate, hooks or a virtual DOM.
- **Precise updates.** Assigning to a `var` updates the page. The compiler works out which parts of the page use which variables, so a change touches those parts and nothing else.
- **Mistakes found early.** Unknown names, wrong types, missing parameters, misspelled fields and unhandled cases are errors with the line, the reason and a suggestion, before anything reaches a browser.
- **Pages that are there at once.** Every page is finished HTML. Pages without interactivity load no framework code at all, and a page with a counter loads 2.4 kB.
- **Smooth navigation.** Links open without a full reload, with a short move, ease and blur between pages, while every page stays a real HTML file.
- **45 accessible components.** [`sinth:ui`](../components/sinth-ui.md) covers forms, dialogs, tables, menus, date and file fields, command palettes and long lists, in four looks and your own brand color.
- **A server when you need one.** [Typed API routes](../full-stack/api-routes.md), [pages rendered on request](../full-stack/pages-on-request.md), encrypted sessions, live data, metrics and health checks run on your own server, in a container, on Cloudflare, Vercel or Netlify.
- **A language of its own.** The same syntax runs [command-line programs](../programs/running.md) and [tests](../programs/testing.md), without a website around them.
- **Tools included.** Formatter, language server, project check-up, error explanations and upgrades are [commands of the same tool](../tooling/cli.md).
- **The web platform.** npm packages, TypeScript files, CSS and SCSS, JSON, Google Fonts and standard web components work as they are.

## How it works

1. `sinth dev` compiles your project in memory and serves it with hot reload that keeps your state.
2. `sinth build` checks every `.sinth` file, renders each page to HTML and bundles the interactive parts.
3. The output in `dist/` is static files plus optional `functions/`. Deploy it with `sinth deploy`, or copy `dist/` to any static host. `functions/` need a host that runs them: [your own server](../production/self-hosting.md), Cloudflare, Vercel or Netlify.

## Made to last

Sinth 6 is the stable base. Everything a project can use is recorded, and a test stops a release that would remove or change any of it. New defaults arrive as [editions](../reference/stability.md#editions) that a project switches on itself. See [Stability](../reference/stability.md) for the exact promise.

## When to use Sinth

Sinth fits company websites, documentation, blogs, shops, dashboards, internal tools and multi-page apps: projects where you want finished pages, reactive interfaces and a server without assembling a framework, a router, a bundler, a component library and a CSS solution yourself.

## Next steps

- [Install Sinth](installation.md) and create a project
- Follow the [tutorial](tutorial.md) to build a small app
- Try the [playground](https://sinth.yannosay.com/playground) in your browser
- Coming from Sinth 5? Read [From Sinth 5 to 6](../reference/migration.md)
