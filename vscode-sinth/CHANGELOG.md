# Changelog

## 6.0.0

- Highlighting, completion and hover for everything new in Sinth 6: types, `match`, `provide` and `inject`, transitions, `await` in markup, all 45 components of `sinth:ui`.
- Format Document uses `sinth fmt` of the project, so the editor and your CI agree.
- Error codes link to the error reference.
- Snippets for waiting content, `match`, types and transitions.


## 5.10.1

- The help for `ui.theme.mode` in `sinth.config.json` names the new default, `dark`.

## 5.10.0

- Completion for `data` in pages that are rendered for each request.
- Hints of the compiler, like a plain `Button` in a file that uses `sinth:ui`, are shown as information instead of warnings.

## 5.9.0

- Completions, hover and go to definition for namespace imports: `import * as UI from "sinth:ui"` and then `UI.Button`.
- A snippet for the namespace import.
- Completions for the new `Panel` component.

## 5.6.2

- Version aligned with Sinth 5.6.2 (compiler fix); no editor changes.

## 5.6.1

- Version aligned with Sinth 5.6.1 (compiler fixes); no editor changes.

## 5.6.0

- Highlighting for `match` and pattern literals (`/[0-9]+/g`).

## 5.5.0

- The `sinth.config.json` schema knows `cloudflare.domains`.

## 5.4.0

- `sinth:desktop` in import completions.

## 5.3.4

- Completions and hover documentation for all 28 `sinth:ui` components, including the new `Select`, `Tabs`, `Table`, `Toaster` and others.
- `sinth:env` in import completions.
- The `sinth.config.json` schema knows `redirects`, `headers` and `allowedHosts`.

## 5.3.1

- Version aligned with Sinth 5.3.1 (runtime license exception); no editor changes.

## 5.3.0

- Highlighting for `try`, `catch`, `finally` and `throw`.
- Completions and hover documentation for the `jsonLd` metadata key and the `router` config option.
- The documentation link opens sinth.yannosay.com/docs.

## 5.2.2

- Matches Sinth 5.2: the removed `page` keyword is no longer highlighted or suggested. **New Page** and the empty-file snippet create pages without it.
- Metadata completions (`title`, `descr`, `paths`, ...) appear in files inside `pages/`.
- Hover documentation for `paths` (dynamic routes).

## 5.0.0

- Rewritten for Sinth 5: new grammar, IntelliSense with workspace components, auto-import, parameter completions, hover, go to definition, signature help, outline, formatter, compiler diagnostics, project commands and config validation.
