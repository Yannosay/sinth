---
title: Stability
description: What stays the same between versions of Sinth, how that is checked, and how new defaults arrive.
---

# Stability

Sinth 6 is made to be updated without fear. This page says exactly what that means.

## The promise

Within Sinth 6, code that `sinth check` accepts keeps working, with the same meaning. That covers:

- the language: every keyword, element, attribute, event modifier and type
- the libraries `sinth:ui`, `sinth:data`, `sinth:desktop`, `sinth:system` and `sinth:test`: their components, functions, parameters and slots
- `@yannosay/sinth/server` and the other exports of the package
- the options in `sinth.config.json` and what they do when you leave them out
- the commands of `sinth` with their options and exit codes
- the codes of errors and warnings, such as E0302
- the layout of the output folder: which page becomes which file, `_headers`, `_redirects`, `sitemap.xml`

Versions follow [semantic versioning](https://semver.org). 6.1, 6.2 and so on add things, 6.0.1 and 6.0.2 correct things, and only 7.0 may take something away.

## How it is checked

A promise that nobody checks breaks by accident. Two tests run before every release, and a release that fails one of them cannot be published:

- [stability/surface.json](https://github.com/Yannosay/sinth/blob/main/stability/surface.json) lists everything a project can use. The test compares it with the code. Removing a parameter, making one required, changing a default or renaming a command stops the release.
- A complete Sinth 5 project is built and used in a simulated browser. Its pages, its files and its behavior after every click have to be the same as they were with Sinth 5.10.1.

## Editions

Some improvements change what a project looks like without any change to its code, for example animated page changes. They do not arrive with an update. They belong to an edition, and a project says which one it uses:

```json
{ "edition": 6 }
```

| Edition | What it changes |
|---|---|
| `5` | The defaults of Sinth 5. Used when the option is missing |
| `6` | Pages change with a short [move, ease and blur](../language/transitions.md#between-pages): `pageTransition` is `"move"` instead of `"none"` |

New projects start with the newest edition. `sinth upgrade` explains what a newer one would change in yours, and `sinth upgrade --write` switches. Every later version of Sinth 6 keeps knowing both.

## What may change

- **More errors for wrong code.** A new version may find a mistake that the old one missed. New checks for code that works arrive as warnings, so only `--max-warnings 0` can stop on them. Pin the exact version in CI if that matters to you.
- **The generated code.** The contents of `_sinth/`, the names in it, generated class names such as `s-1a2b3c`, sizes and the exact HTML of `sinth:ui` components. Style the components with [`class`, tokens and `ui.theme`](../components/sinth-ui.md#your-own-design) instead of their inner HTML.
- **Texts.** The wording of messages and the look of the terminal. Use `--json` in scripts.
- **Browsers and Node.js.** Sinth 6 needs Node.js 20.19 or newer. A later 6.x may stop supporting a Node.js version that no longer receives security updates.
- **Security.** If something can only be made safe by changing it, it changes, and the changelog says so first.

Everything not described in this documentation is internal.

## The same source gives the same files

A build depends on your files, the configuration, the environment variables and the versions of Sinth and your packages, and on nothing else. The same project built on two computers has the same bytes, so you can compare [checksums](../production/build.md#build-report) and deploy from any of them.
