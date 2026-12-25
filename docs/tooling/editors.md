---
title: Editor support
description: VS Code extension, Sinth IDE, the online playground and other editors.
---

# Editor support

## VS Code

The official extension provides syntax highlighting, completions for elements, attributes, events, modifiers, metadata keys, your own components and `sinth:ui` (with auto-import), hover documentation, go to definition, snippets, error checking with `sinth check`, and commands to run the dev server, build, preview and deploy.

Download `sinth-vscode-*.vsix` from the [latest release](https://github.com/Yannosay/sinth/releases/latest) and run **Extensions: Install from VSIX**.

## Sinth IDE

A desktop editor for Windows, macOS and Linux built for Sinth:

- Sinth highlighting, completions and hover docs
- a setup at the first start that gets Node.js and Sinth ready
- new projects that open with their first page
- inline diagnostics on save and a list of problems
- **Run** with a preview beside your code that updates on every save, and **Build and deploy** in one menu
- an integrated terminal where links open with Ctrl+click
- managed compiler versions and signed automatic updates

[Download Sinth IDE](https://sinth.yannosay.com/download).

## Playground

The [playground](https://sinth.yannosay.com/playground) runs the real Sinth compiler in your browser. Edit a page, see the result instantly, inspect the generated HTML, JavaScript and CSS, and share a link to your code. Examples in this documentation marked **Try it** open there. To show an example on your own website, see [Embed examples](embedding.md).

## Other editors

`sinth lsp` is a language server, so every editor that speaks the [Language Server Protocol](https://microsoft.github.io/language-server-protocol/) knows Sinth: errors while you type, completions, hover documentation, go to definition, an outline of the file and formatting.

Neovim (0.11 or newer), in `init.lua`:

```lua
vim.filetype.add({ extension = { sinth = "sinth" } })
vim.lsp.config("sinth", { cmd = { "npx", "sinth", "lsp" }, filetypes = { "sinth" }, root_markers = { "package.json" } })
vim.lsp.enable("sinth")
```

Helix, in `languages.toml`:

```toml
[language-server.sinth]
command = "npx"
args = ["sinth", "lsp"]

[[language]]
name = "sinth"
scope = "source.sinth"
file-types = ["sinth"]
language-servers = ["sinth"]
```

For Zed, Sublime Text, Emacs and others, set the command `npx sinth lsp` for files ending in `.sinth`.

## Formatting

`sinth fmt` gives every file the same indentation and spacing, without options to discuss. `sinth fmt --check` fails in CI when a file is not formatted, and `sinth fmt -` formats text from standard input for editors.

## Other tools

Run `sinth check --json` for machine-readable diagnostics:

```json
{ "version": 1, "errors": [{ "code": "E0302", "message": "Unknown name 'cuont'", "loc": { "file": "...", "line": 12, "col": 20 } }], "warnings": [] }
```
