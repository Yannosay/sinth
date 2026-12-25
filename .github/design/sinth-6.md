# Sinth 6 design

Status: accepted, 2026-12-25

## Why

Sinth 5 grew by a minor release every few days. Sinth 6 is the version companies can plan around: the same syntax, a faster engine, the language and tooling gaps closed, and compatibility that is enforced by tests instead of promised in text.

## Goals

- Every project that builds without warnings on 5.10 builds on 6.0. `sinth upgrade` covers the rest.
- A change costs as much as the values that depend on it, not as much as the page.
- One tool: build, serve, run, test, format, explain and edit, without extra packages.
- Documentation states only what a test or a measurement backs.

## Not goals

- No virtual DOM, no second syntax, no plugin system before there is a use for it.
- No support periods or service levels: the project has one maintainer.

## Approaches considered for the engine

1. Keep comparing every value after every change. Simple, but the cost grows with the page.
2. Signals or proxies. Precise, but plain objects from npm code would stop being plain, and script blocks that assign variables would break.
3. **Chosen:** the compiler works out which variables an expression reads. Assigning a variable updates its readers. Changing an object in place, or calling code the compiler cannot see, updates everything as in Sinth 5. This is precise where it is provable and never misses an update.

## Parts

| Area | Decision |
|---|---|
| Engine | Compile-time dependencies, cached `computed`, rows updated only when their item changed, input typed before the script loads is kept |
| Types | `type Todo { str text  bool done }`, `type Status = "open" \| "paid"`, field checks, complete `match` |
| Markup | `try`/`catch`, `await`/`then`/`catch`, `Portal`, `provide`/`inject`, `import lazy` |
| Motion | `transition(move)` and other built-in names without quotes, for `if` and `for`; `pageTransition` for navigation. Names in quotes stay CSS classes |
| Standalone | `sinth run`, `sinth repl`, `sinth test`, `sinth:system`, `sinth:test` |
| Tools | `sinth fmt`, `explain`, `doctor`, `upgrade`, `lsp`, `completion`; dev server with shortcuts and incremental builds |
| Server | `route()` with validated input and an OpenAPI description, `HttpError`, `cors()` |
| Build | `import data from "https://..."` with a lockfile |
| Stability | `edition` in the config, a recorded public surface that a test compares, Sinth 5 projects as fixtures |

## Compatibility rule

`stability/surface.json` lists every element, keyword, config option, command, flag, diagnostic code, library component and parameter. A test fails when an entry disappears within a major version. Additions are recorded with `npm run surface`.
