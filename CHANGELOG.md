# Changelog

## 6.0.3

- The preview of Sinth IDE works again. `sinth dev` and `sinth preview` print the address as `Local: http://localhost:3000/`, as in Sinth 5, so that editors and scripts find it.

## 6.0.2

- `clear` is the look of every new project. Before, only the starter template set it, and projects from the minimal and blank templates began with `plain`. Existing projects keep their look.

## 6.0.1

Page changes no longer flash.

- The page you leave keeps its styles until the next one is shown. Before, they were removed while it was still fading out.
- Everything the next page needs is loaded first, then the transition starts. On a slow connection the content no longer disappears while it waits, and the address changes together with the page.
- Sites with `scroll-behavior: smooth` open the next page at the right place instead of scrolling there.
- CSS animations continue when the script takes over a finished page. Before, they started again shortly after the first load.
- The transition starts with the first frame that is shown, also on large pages.
- A click on another link, or Back, while a page is still loading ends that navigation cleanly.
- `sinth fmt` names files correctly in folders that are links.

## 6.0.0

Sinth 6 is the version to build on for years. The syntax is the same, most projects update without changing a line, and what stays stable is written down and tested.

```bash
npm install -D @yannosay/sinth@6
npx sinth upgrade
```

`sinth upgrade` shows what it would change before it changes anything. The [guide](https://sinth.yannosay.com/docs/reference/migration) lists the few things to look at. Node.js 20.19 or newer is needed.

### Stability

- **A public promise**: code that passes `sinth check` keeps working in every 6.x version, with the same meaning. The language, the library, the configuration and the command line are recorded in this repository, and a test fails when any of it changes.
- **Editions**: new defaults arrive with an edition that a project chooses in `sinth.config.json`. Without one, a project keeps the defaults it had. A complete Sinth 5 project is rebuilt with every release and has to behave as before.
- The same source gives the same files on every computer, byte for byte.

### Language

- **Your own types**: `type Status = "open" | "paid"`, types for objects and lists, checked in functions, components, loops and imported data.
- **`await` and `try` in markup** for loading, errors and trying again. A late answer never replaces a newer one. `import lazy` loads a component when it is first shown.
- **`match`** in markup and values, with a warning when a value of the type is missing.
- **Transitions**: `if open transition { }` lets content appear and leave with a short move and blur. Lists animate moves, and pages change in place. All of it respects reduced motion.
- **`provide` and `inject`** give a value to every component inside, `Portal` shows content elsewhere on the page, and slots can hand values to their content.
- Patterns as parameters, `({ id, name }) => ...`, and `watch [a, b] { }` for several values.
- `private` keeps a name inside its file, `sinth.navigate()` goes to a page from code, and `preload` loads a font or picture early.
- Reading a variable in its own declaration is an error (E0204) instead of a crash in the browser.

### Without a website

- **`sinth run`** starts a program, with files, arguments and processes from `sinth:system`. `sinth compile` turns it into one file for Node.js, and `sinth repl` tries things line by line.
- **`sinth test`** runs tests in files ending in `.test.sinth`.

### Server and data

- **`route()`** checks the input of a server route against a description, answers mistakes in a readable way and gives the handler typed values. `sinth openapi` writes the description for other teams. `HttpError` and `cors()` cover the rest.
- **`import fetch`** loads data while building and saves the answers, so a build is repeatable and works offline.
- `@yannosay/sinth/server` can be imported in any Node.js program.

### sinth:ui

- 14 new components: `Popover`, `CommandMenu`, `NumberField`, `Slider`, `Segmented`, `Combobox`, `TagInput`, `FileUpload`, `DatePicker`, `VirtualList`, `Stat`, `Steps`, `Timeline` and `Dialogs` with `ask()`. That makes 45, [all of them live](https://sinth.yannosay.com/components).
- Every component takes further attributes such as `id`, `class` and `data-*`.

### Command line and editors

- New: `fmt`, `explain`, `doctor`, `upgrade`, `test`, `run`, `compile`, `repl`, `openapi`, `lsp` and `completion`. Help is grouped, every command has examples, and typing mistakes get a suggestion.
- **`sinth lsp`** brings completion, hover, definitions, renaming and diagnostics to every editor that speaks the Language Server Protocol.
- The VS Code extension formats with the compiler of the project and knows everything new. Diagnostics also appear in projects opened through a linked folder.
- Errors in the browser point to the lines of your `.sinth` files.

### Speed and size

- An update touches only what depends on the changed variable. With 1,000 rows, selecting one takes 0.3 instead of 0.6 ms, creating all of them 4.8 instead of 5.6 ms, and a change elsewhere on the page less than 0.1 instead of 0.4 ms (median in Chrome on one desktop computer).
- A page loads only the parts of the runtime it uses. A site with one page and a counter went from 3.7 to 2.4 kB of script. On sites with several pages, an interactive page has 0.5 to 1.5 kB more than before, which pays for precise updates and page transitions.
- Checking a site with 300 pages takes about a third less time.

### Fixed

- What visitors type before the script has loaded is kept.
- Two `style` blocks with changing values in one component no longer overwrite each other.
- A `ref` stays on the new element when an entry of a keyed list is replaced.
- `NAMES[key]` with a constant in capitals works in markup.
- Metadata that cannot be known while building names the variable that is the reason.
- The search of `CommandMenu` puts matching titles first.

### Website

[sinth.yannosay.com](https://sinth.yannosay.com) is written in Sinth now, and each section of its home page can show its own source.


## 5.10.1

- **`sinth:ui` is dark by default.** Before, it followed the visitor's system. Set `"ui": { "theme": { "mode": "auto" } }` to get that back, or `"light"` for a site that is always light.
- In projects with `sinth:ui`, `dark { }` and `light { }` in your own styles follow the mode when it is fixed, so your styles and the library always match.

## 5.10.0

Pages can now be rendered on the server for each visitor.

- **Pages on request**: put `account.server.ts` with a `load` function next to `account.sinth`, and the server renders the page for each request, with the data in `data`. Sign-in, redirects, status codes, cookies and forms work without JavaScript in the browser. All other pages stay plain files. Runs with `sinth serve`, Cloudflare Pages and Workers, Vercel and Netlify. Guide: https://sinth.yannosay.com/docs/full-stack/pages-on-request
- Pages on request are never cached unless you allow it, and never publicly when they set a cookie.
- Types `PageLoad`, `PageContext` and `PageResponse` in `@yannosay/sinth/server`.
- `sinth check` and the editor give a hint when a file uses the plain `Button`, `Select`, `Checkbox`, `Table` or `Kbd` although it imports other components from `sinth:ui` (W0311). `Html.Button` says that the plain element is meant. Hints never fail a build or `--max-warnings`.
- Links inside the site show the right address after a redirect.

## 5.9.0

Sinth for larger sites and stricter teams: content from anywhere, functions on more hosts, rules that the build enforces, and a `sinth:ui` that takes on your design.

### Security

- **Middleware could be bypassed on self-hosted servers** (`"platform": "node"` and `sinth serve`, 5.7.0 and 5.8.0). A page protected only by a `_middleware` file in a subfolder of `functions/` was served without running it when the address was written differently, for example `/admin%2Fusers`, or `/Admin` on Windows and macOS. The server now refuses ambiguous addresses and compares folders exactly. Update if you protect pages this way. Cloudflare deployments were not affected.
- **`rateLimit()`** in `@yannosay/sinth/server` limits attempts, for example at sign-in.
- Responses from functions carry `X-Content-Type-Options: nosniff`.

### Content

- **`import posts from "./posts.ts?build"`** runs a module at build time, so pages can be made from Markdown, a CMS or a database. `?raw` imports a file as text.
- **Files made at build time**: `pages/feed.xml.ts` creates `/feed.xml`.
- An interactive page that takes one entry from imported data now contains only that entry instead of the whole list.
- **Web workers** started with `new URL("./worker.ts", import.meta.url)` are bundled.

### Hosts

- **`functions/` run on Vercel and Netlify**, including middleware, as one function of the host.
- A `headers` rule replaces a default header for its paths, so one page can have its own Content Security Policy. On Cloudflare, both values were sent before.
- `sinth deploy` uses the version of `wrangler`, `vercel` or `netlify-cli` that is installed in the project.

### Rules for the build

- **Accessibility checks** for the finished pages (W1501 to W1509). With `"accessibility": "error"`, a problem stops the build.
- **`policy`** lists the licenses packages may have and the hosts pages may load from.
- **`sinth build --report`** writes packages, licenses, hosts, sizes and checksums as JSON.
- **Accepting a warning** with a reason: `-- sinth-ignore W0301: Markdown from this repository`.
- **`errorReporting`** sends errors in the browser to your server's log and metrics, without cookies or a third party.

### Components

- **`import * as UI from "sinth:ui"`** imports a whole file under one name: `UI.Button`, `UI.Card`. Only what a page uses is built in.
- **Your own design for `sinth:ui`**: `"ui": { "theme": { "accent": "#ffd400" } }`. From one brand color the compiler derives readable text, hover and link colors for light and dark mode. Corners, spacing, fonts, tinted grays, a light and dark switch and every single token can be set, too. Guide: https://sinth.yannosay.com/docs/components/sinth-ui#your-own-design
- **`sinth:ui` has a neutral default design**: plain grays, one blue, the system font and flat buttons, instead of colors and details of its own. Your own tokens keep working. To keep the old colors, set `"accent": { "light": "#0b5a7a", "dark": "#7cc7e2" }` and `"neutral": "#4d8096"`.
- Tokens set on a part of a page now reach focus rings and hover colors there. For this, `--ui-accent-hover` and `--ui-ring` have no default value any more: if your own CSS reads them, set them or add a fallback.
- **Glass looks for `sinth:ui`**: `"ui": { "look": "clear" }` gives bars, menus, notifications, panels and dialogs thin glass, with CSS only and readable text over any background. `frosted` is thicker, and `facet` keeps dialogs solid. New projects from the starter template use `clear`; existing sites keep `plain`. Guide: https://sinth.yannosay.com/docs/components/sinth-ui#looks
- **`Panel`**: a surface for controls that float over a map or a picture.
- Styles of `sinth:ui` components that a page does not use are left out.
- Borders of form fields in `sinth:ui` have more contrast, at least 3:1.

### Embeds

- **Live examples on any website**: `<sinth-embed>` shows editable Sinth code and its result, with your colors, size and view. The playground has an **Embed** button that writes the snippet. Guide: https://sinth.yannosay.com/docs/tooling/embedding
- `compileFiles` takes `builtinStyles`, and the browser build takes `look`.

### Improved

- The build table shows what a visitor downloads, compressed.
- Imported JSON lists are typed as lists, so they fit parameters such as `obj[]`.

### Fixed

- The list of components (SBOM) attached to a release named the wrong packages.
- Dev server: a changed start value, such as `var num count = 5` or an item in a list, shows up after saving instead of being replaced by the kept state.
- The dark strip at the bottom of `sinth:ui` buttons is gone.
- Dev server: changed text on pages that need no code of their own shows up after saving.

## 5.8.0

Sign-in, metrics and calmer restarts for sites that companies run themselves.

### Added

- **`cookieSession()`** in `@yannosay/sinth/server` keeps sign-ins in encrypted cookies, with time limits and replaceable secrets, on Node.js and Cloudflare. **`sameOrigin()`** detects changes sent from other websites. Guide: https://sinth.yannosay.com/docs/full-stack/sessions
- **Metrics** for Prometheus at `/_sinth/metrics` on self-hosted servers, once `SINTH_METRICS_TOKEN` is set.
- **`server.drainSeconds`**: after `SIGTERM` the health check reports 503 while the server keeps answering, so load balancers can move visitors first.
- Releases include a CycloneDX list of components (SBOM).
- Guide for legal, security and operations teams: https://sinth.yannosay.com/docs/production/company-use

### Fixed

- Projects opened through a symbolic link, which includes temporary folders on macOS, lost scoped styles and stored `persist` variables under a different name.

### License

- The runtime exception now names the server code that `sinth build` places in `server.mjs` and `worker.js`, so it is clear that your deployed server is covered too.

## 5.7.0

Sinth sites can now run on your own server and show changes as they happen. `sinth:ui` has a new look, and a round of testing with unusual input fixed bugs in the runtime, the compiler and the servers.

### Self-hosting

- **`"platform": "node"`** builds `.sinth/deploy/`: one server file with your `functions/` and no dependencies, the site, and a Dockerfile. `sinth serve` runs the same server from the project folder.
- The server compresses text, answers with 304 and byte ranges, applies your headers and redirects, logs one JSON line per request with a request id, has a health check at `/_sinth/health`, and on `SIGTERM` finishes running requests before it exits. Errors in functions show visitors only the request id.
- New `server` options in `sinth.config.json`: `port`, `host`, `trustProxy`, `maxBodyMb` and `external`. `"security": { "hsts": true }` sends `Strict-Transport-Security`.
- Guide: https://sinth.yannosay.com/docs/production/self-hosting

### Live data

- **`channel()`** from `@yannosay/sinth/server` publishes to every open page over server-sent events, and **`live()`** from the new `sinth:data` library receives it and reconnects on its own. For several instances and for Cloudflare there is a variant that needs no shared memory.
- **`query()`** and **`request()`** in `sinth:data` load and send JSON with loading and error states, timeouts and retries. An older, slower answer never replaces a newer one.
- `request.signal` in functions aborts when the visitor leaves, and streamed responses follow the speed of the client.

### sinth:ui

- New look: solid colors, clear borders, one petrol accent instead of violet, readable contrast in both modes, no blur or tinted pills. The tokens and parameters are the same, so your theme and pages keep working. Set `--ui-accent` if you relied on the violet.
- New `Checkbox` and `RadioGroup`. `Modal(placement: "end")` opens as a side panel. Table columns accept `format` and `sortable: false`, and sorting handles text with numbers and empty values.
- Escape closes only the topmost dialog or menu, menus support Home, End and Tab, tooltips close with Escape, and tabs work with up to 20 panels.
- Tables are no longer striped unless you set `striped: true`.

### Language and tools

- Handlers accept a block: `onClick: { count += 1; save() }`, also over several lines.
- `if $slot` and `if $slot(name: "footer")` test whether a slot was filled.
- `delete item.note` removes a property and updates the page.
- Functions can be declared inside functions and call themselves.
- `persist var` works in stores and stays the same in every open tab.
- New SVG elements: `Marker`, `Pattern`, `TextPath`, `ForeignObject`, `Animate`, `AnimateTransform` and `AnimateMotion`.
- `sinth routes` lists every page, server route and redirect. `"budgets"` fails the build when a page grows past a size you set.

### Changed

- `sinth serve` was another name for `sinth preview`. It is now the production server and listens on all addresses. Keep using `sinth preview` to look at a build on your computer.

### Fixed

- An error in one component or list row no longer stops the rest of the page.
- Content that fades out no longer reads state that is already gone.
- `aria-*`, `draggable`, `spellcheck` and `contenteditable` render `"true"` and `"false"`. SVG attributes such as `strokeWidth` get their real names.
- `range()` with decimals has no rounding errors. An `onMount` with `await` may return its cleanup. Watchers notice changes inside a `Map` or `Set`.
- Redirects to addresses with non-English letters no longer crash the preview server, and too large request bodies get status 413 instead of 500.
- Functions run under `base` as well as from the root.
- `sinth check --json` prints JSON also when the config is invalid.

## 5.6.2

### Fixed

- **An omitted nullable parameter is `null`.** With `function badge(str name, num? count)`, calling `badge("Inbox")` left `count` as `undefined`, so `count != null` was true and the "only when passed" branch rendered anyway. Nullable parameters of functions and components now start as `null`, like an unset `var num? x`, in the browser and in prerendered HTML.
- The function docs show how to call one function with and without an argument (a default, or a nullable parameter).

## 5.6.1

### Fixed

- **A function used as text no longer shows compiled code on the page.** `Paragraph { myFunction }`, `"Hi " + myFunction` or `f"{myFunction}"` printed the function's generated JavaScript. They are now error E0372, which says to call it (`myFunction(greeting_name)`). As a safety net, the runtime and prerendered HTML never turn a function into text, also for `any` values the compiler cannot check.
- **Argument errors say how to fix them.** A missing argument shows the full signature and how to make the parameter optional (`num number_custom = 0`); too many arguments shows the signature; type mismatches suggest `String(value)` or `Number(value)` where that is the fix.

## 5.6.0

Sinth stays a small, readable language, and this release fills the gaps people hit when they write real apps: text patterns, multi-way choices, destructuring, hyphenated names, and clear errors for habits from JavaScript.

### Patterns

- **Pattern literals** between slashes, with flags: `s.replace(/\s+/g, " ")`, `/^\d{5}$/.test(zip)`, `text.split(/[,;]\s*/)`. They are checked when the page compiles, so a broken pattern is error E0003 with the reason, not a crash in the browser. They work in prerendered HTML too.
- **`replace` with plain text warns** (W0202), because it changes only the first occurrence. Use `replaceAll`, or a pattern without `g` when you mean the first one.

### match

- **`match`** chooses by value (`"open", "late" => ...`), by condition (`if stock < 5 => ...`) or falls back to `else`. It works as a value, in functions and handlers, and in markup, where it renders the matching branch like `if`. A subject that is a function call is evaluated once.

### Declarations and names

- **Destructuring**: `const { id, customer: buyer, total = 0 } = order` and `var [first, , third, ...rest] = list`.
- **Hyphenated names** such as `var str user-name` and `function format-price(num amount-in-cents)` work where they are declared, across imports and as component parameters (`Card(card-title: ...)`). Everywhere else `-` is still minus, so existing code is unchanged.
- **Official naming conventions** for Sinth 5 projects: https://sinth.yannosay.com/docs/language/naming
- `Heading(level: ...)` accepts a variable or parameter, for reusable section components.

### Clearer errors for JavaScript habits

- `===` and `!==` are accepted and mean `==` and `!=` (which are always strict). `export` before a top-level function or variable is accepted.
- `let`, `switch`, `for (const x of xs)`, `for (let i = 0; ...)`, `class` and JSX markup now fail with an error that shows the Sinth way to write them, instead of a parser message about an unexpected token.



Fixes and additions from an AI agent's report of building and shipping a real app with Sinth.

### Fixed

- **`undefined` is JavaScript's `undefined` again.** It compiled to `null`, so `sinth check` passed code that then failed in the browser: `new Date().toLocaleDateString(undefined, { ... })` threw on every render, and `x == undefined` never matched an unset value. Prerendered pages now evaluate `undefined` too, instead of leaving the content empty.
- **`autofocus` works on fields that appear later**, inside `if` or `for` or after hydration. Browsers only honor it while the page loads, so edit-in-place fields silently stayed unfocused. Combine it with `onFocus: e.target.select()` to select the text.
- `sinth deploy` on Windows no longer prints Node's DEP0190 warning about shell arguments.

### Custom domains

- **`"cloudflare": { "domains": ["app.example.com"] }`** in `sinth.config.json`. On Cloudflare Pages, `sinth deploy` attaches each domain after a production deploy and, for zones in your account, creates the proxied CNAME to `<project>.pages.dev`. Existing DNS records are never changed. A plain `wrangler login` cannot edit DNS, so it attaches the domain and prints the one record to add; a `CLOUDFLARE_API_TOKEN` with Zone DNS Edit does everything. On Cloudflare Workers the domains become Worker custom domains, and Wrangler creates the DNS records.

### Projects

- **`sinth create .`** scaffolds into the current folder, even one that already holds `.git/`, `.claude/` or a README. Your README is kept, missing `.gitignore` lines are appended, and it stops only when a project file would be overwritten (it lists them; `--force` overwrites).

### AI agents

- The skill says plainly that `Button`, `Input`, `Form` and other element names are native HTML unless a component with that name is imported or defined, and how to start in the current folder with `--template minimal`.
- The install guide (`agents.md`) asks agents to include the closing message instead of replying with it alone, so it no longer clashes with agents that are told to report their work.

## 5.4.0

### Desktop apps

- **`sinth desktop`** ships a project as a native app for Windows, macOS and Linux, built on Tauri 2. `sinth desktop init` adds `src-tauri/` with a locked-down configuration and app icons, `sinth desktop dev` opens the app with hot reload, and `sinth desktop build` produces installers (`.msi`/`.exe`, `.dmg`, `.deb`/`.rpm`/`.AppImage`). Installers are a few MB because apps use the system web view. Desktop support is opt-in; projects without it are unchanged.
- **`sinth:desktop`**: `pickFile`, `saveFile`, `notify`, `confirmDialog`, `setTitle`, `openExternal` and `isDesktop`. Every function also works in a browser with the closest web equivalent, so one project serves as a website and as an app. Apps can only read or write files the user picked in a dialog.
- `sinth dev --strict-port` fails when the port is taken instead of moving to the next free one (error E0805).

### sinth:ui

- **Redesigned.** Every control shares one height and focus ring, cards, modals, menus and toasts have proper depth, switches behave like system switches, and light and dark mode were tuned side by side. New tokens: `--ui-elevated`, `--ui-border-strong`, `--ui-control`, `--ui-ring`, `--ui-shadow-lg`, `--ui-ease`.
- **Forms lay themselves out**: inside a `Form`, every field, select and toggle gets its own row and buttons line up side by side. `Content` spaces its children evenly. `Card` and `Modal` footers right-align their buttons.
- **Fixed:** tabs, pagination buttons, sortable table headers and the dropdown trigger rendered as primary `Button`s, because the library's own `Button` component replaced the element inside it. They now render as the native buttons they are, with `type="button"`, so they no longer submit a surrounding form.
- Icons are crisp SVGs instead of text characters, and sortable headers show their direction.
- **The stylesheet ships once per site**: library CSS is built into one shared, content-hashed file (`_sinth/lib-<hash>.css`), linked only by pages that use the library. Before, every page carried its own copy.

### Language

- **`Html.Name`** always means the built-in element, even where a component of the same name is in scope: `Html.Button { "Plain" }`. Using it with anything else is error E0303.

### Fixes

- Escaped quotes in style values work: `backgroundImage: "url(\"/hero.png\")"` produced a backslash in the CSS. CSS escapes such as `"'\e900'"` are kept.
- `url("/image.png")` in a style no longer fails the build. Root-relative, `data:` and remote URLs are left for the server, and a missing relative image now suggests `public/` instead of `npm install`.
- Hot reload keeps the scroll position, also when it falls back to a full reload.
- The dev error overlay no longer says the obvious ("The page updates automatically").

## 5.3.4

### Security

- **URL sanitizing can no longer be bypassed.** Browsers ignore tabs, newlines and control characters inside a URL scheme, so a value like `"java<tab>script:alert(1)"` in `href` or `src` got past the check. Both the runtime and prerendered HTML now strip those characters before checking, and prerendered pages also block HTML `data:` URLs, as the runtime already did. Relative links that merely start with "javascript" (`javascript-guide.html`) are no longer blocked.
- **The dev and preview servers reject requests for unknown host names**, which protects them from DNS rebinding (a website you visit reaching your local server through a domain it controls). `localhost`, `*.localhost`, IP addresses and the `--host` name always work; tunnels and custom local domains go in the new `allowedHosts` option.
- Request bodies sent to `functions/` in `sinth dev` and `sinth preview` are limited to 64 MB.
- `--open` on Windows no longer passes the URL through `cmd`, which interpreted characters like `&` in it.

### Environment variables

- **`sinth:env`**: `import { PUBLIC_API_URL } from "sinth:env"` reads variables from `.env`, `.env.local`, `.env.development` / `.env.production` and the environment. Only names starting with `PUBLIC_` are available to pages, so secrets cannot reach the browser; a missing or non-public name is compile error E0607 with a suggestion. Values are inlined at build time and work in metadata and prerendered HTML.
- `functions/` get every variable on `context.env` (`.dev.vars` still wins), and `sinth dev` rebuilds when a `.env` file changes.

### Redirects and headers

- **`redirects`** in `sinth.config.json`, with `:params` and `*` splats: `{ "/blog/:slug": "/posts/:slug" }`. They apply in `sinth dev` and `sinth preview` and are written for every platform (`_redirects` on Cloudflare and Netlify, routes in the Vercel output, redirect pages on GitHub Pages).
- **`headers`** adds response headers by path pattern, on top of the security headers.
- A `_headers` file in `public/` is now merged with the generated one. Before, it replaced it, which silently dropped the security headers and CSP.

### sinth:ui

- **New components:** `Select`, `Tabs`, `Accordion`, `Tooltip`, `Table` (sortable), `Pagination`, `Breadcrumbs`, `ProgressBar`, `Skeleton`, `EmptyState`, `Dropdown`, `Kbd`, and `Toaster` with a `toast()` function you can call from anywhere.
- **`Modal`** traps focus, returns it to the element that opened it, locks page scrolling, labels itself with its title and takes `dismissible: false`.
- `Button` has `loading`; `Field` links `hint` and `error` to the control with `aria-describedby` and takes `disabled` and `autocomplete`; `Toggle` takes `disabled`. Dark mode has brighter status colors.

### AI agents

- **`sinth skill`** installs the Sinth skill from the installed package (Claude Code, or `.agents/skills/sinth` plus an `AGENTS.md` section for Codex, Cursor, Copilot, Gemini CLI and others), so it always matches your Sinth version.
- The skill teaches agents to write lean Sinth (`sinth:ui`, `computed`, `model`, `for … else` before custom code), adds a `sinth:ui` reference, covers environment variables and redirects, and has agents report results instead of narrating their steps.
- Sites with `site` set get an **`llms.txt`** listing every page with its title and description, for AI assistants and answer engines.

### CLI

- `sinth check --max-warnings 0` fails on warnings, for CI.
- `sinth create` mentions `sinth skill`, and new projects ignore `.vercel/`, `.env.local` and `.env.*.local`.

### Fixes

- `Select` with `model` shows the bound value when its options come from a loop or arrive later. Before, it showed the first option.
- A capitalized constant written as text, like `P { API_URL }`, renders its value. Before, it was reported as an unknown component, with the same name as the suggestion.
- Elements leaving with `transition(...)` are inert while they fade out, so they no longer catch clicks.
- Editing several files quickly in `sinth dev` reports the last one changed.

### Editors

- VS Code and Sinth IDE complete every `sinth:ui` component and the `sinth:env` import; the config schema knows `redirects`, `headers` and `allowedHosts`.

## 5.3.3

### Hosting

- **`platform` option** (`sinth.config.json`, or `--platform` on `sinth build` and `sinth deploy`): `cloudflare` (default), `cloudflare-workers`, `vercel`, `netlify`, `github-pages` or `static`. The build writes what the host needs and `sinth deploy` uploads to it.
- **Cloudflare Workers.** The site is served with Workers Static Assets. Routes in `functions/` are bundled into a Worker that keeps the Pages Functions conventions (`onRequestGet`, `[id]`, `[[path]]`, `_middleware`, `next()`, `env.ASSETS`) and only runs for URLs a function can answer. `sinth deploy` runs `wrangler deploy`, `--preview` uploads a preview version, and your own `wrangler.jsonc` is used when present (for KV, D1, R2 and other bindings).
- **Vercel.** The build writes `.vercel/output/` (Build Output API) with clean URLs, the security headers and the 404 page; `sinth deploy` runs `vercel deploy --prebuilt`.
- **Netlify** (`netlify deploy`) and **GitHub Pages** (adds `.nojekyll`, without which GitHub drops the `_sinth/` folder).
- A `functions/` folder on a platform that cannot run it produces warning W0810.

### Project layout

- **Optional `app/` folder**, like Nuxt: when `app/` exists and the root has no `pages/` folder or `.sinth` files, pages, components, libraries and assets are read from `app/`. `public/` and `functions/` stay in the root (`app/public/` also works). The new `srcDir` option sets the folder explicitly. Imports starting with `/` resolve inside it. `sinth new`, `sinth info` and the VS Code extension follow it.

### AI agents

- **The Sinth skill** teaches coding agents (Claude Code, Codex, Cursor, Copilot, ...) the syntax, common mistakes and a check-after-every-change workflow. Install it by pasting this prompt into your agent: `Install the Sinth skill: fetch https://sinth.yannosay.com/agents.md and follow its instructions exactly.` The skill also ships in the npm package under `skills/sinth/`.

### Fixes

- **Cleanups returned from `onMount`** now run when the component is removed. Before, they were attached to the wrong owner, so intervals and listeners started in a component's `onMount` kept running after it disappeared.
- **`Select` with `model`** shows the bound value on the first render. Before, it showed the first option until the user changed it, because the value was set before the options existed.
- **Number fields bound with `model`** can be cleared while typing. Before, the old number came back as soon as the field was empty. Text inputs no longer have their value rewritten while the user types.
- **Build output no longer contains absolute paths** of the build machine. Unminified CSS and JS had comments like `/* sinth-css:C:\Users\...\pages\index.sinth */`; module names are now relative to the project.
- **Client navigation** follows server redirects (the address bar shows the final URL), and a malformed `#hash` no longer stops the next page from starting.
- `range()` with an infinite bound throws instead of hanging, and memoized calls (`$fn(x)`) keep at most 500 results per function.
- **Clearer errors:** event handlers that are literals (`onClick: 1`) report E0352 instead of "handlers cannot be strings", likely typos in event names (`onClik`) get a suggestion (W0302), and children of void elements such as `Input { "x" }` in static markup are reported (W0331) instead of being dropped silently.
- `functions/`: a malformed URL escape falls through to the static site instead of failing the request.

### Documentation and website

- New pages: [AI agents](https://sinth.yannosay.com/docs/tooling/ai-agents), and a rewritten [Deploying](https://sinth.yannosay.com/docs/production/deploy) covering every platform. Project structure, configuration, CLI and server functions pages describe `app/`, `srcDir` and `platform`.
- The SEO example for `jsonLd` used the `title` metadata as a variable, which does not compile; it now uses a constant.
- The home page has a copyable agent prompt; `llms.txt` points agents to the skill.

## 5.3.2

- **`for … else` empty state.** The `else` content of a loop is removed once the list gets items. Before, it stayed on the page after the first item was added to an empty list.
- **Reactive page styles.** Expressions in a page's `style` block (for example `background: "hsl(" + hue + ", 80%, 60%)"`) now update when the variables change. Prerendered pages also include their initial values, so the page is styled before its script runs. Component styles were not affected.

## 5.3.1

- **Runtime exception.** Sinth is now licensed under the AGPL-3.0 with an additional permission ([RUNTIME-EXCEPTION.md](./RUNTIME-EXCEPTION.md)): sites built with Sinth, including the runtime code bundled into them, can be licensed however you like. Sinth itself stays under the AGPL. The exception covers all versions of Sinth.
- README and docs state measured output sizes instead of approximations.

## 5.3.0

### Instant navigation

- Links between pages no longer reload the whole page. Sinth fetches the next page's prerendered HTML, updates the head, swaps the content and starts the page's code. Pages are prefetched on hover and focus. Back/forward, scroll positions and `#anchors` work as before, and every page is still a complete HTML file.
- Each page starts with fresh state; shared stores keep theirs across pages. A `sinth:navigate` event fires after each navigation.
- Opt out per link with `dataReload: true`, or for the whole site with `"router": false` (static pages then ship no JavaScript at all).

### Server functions

- Files in `functions/` are API routes, following the Cloudflare Pages Functions conventions: `onRequest` / `onRequestGet` / ... handlers, `[param]` and `[[catchall]]` segments, `_middleware` files, `env` from `.dev.vars`, and `next()` / `env.ASSETS`.
- They run in `sinth dev` (reloaded on save) and `sinth preview`, and deploy with `sinth deploy` unchanged.

### Language

- State changed from timers, promise callbacks and other callbacks in Sinth code now updates the page, e.g. `setInterval(() => { seconds += 1 }, 1000)` in `onMount`. Before, only event handlers triggered updates. Updates are batched, and code in `script` blocks still calls `sinthRender()`.
- `try` / `catch` / `finally` and `throw` in functions, handlers and lifecycle blocks.
- `x--` reports that `--` starts a comment and suggests `x -= 1`, instead of a confusing syntax error.
- `jsonLd` page metadata writes schema.org structured data.
- Pages include `<meta name="generator" content="Sinth">` (override with `generator`).

### Custom elements

- `dist/elements/index.js` registers every element of the project at once.
- A project with only components (no pages) builds just its elements, for use in any HTML site.
- Elements are also served by the dev server.

### Compiler API and playground

- `compileFiles()` compiles in-memory sources without a file system or bundler.
- A browser build of the compiler ships at `dist/browser/sinth.js`; it powers the new playground at sinth.yannosay.com/playground.

### Fixes

- `"base"` (hosting in a subfolder) now works in `sinth dev` and `sinth preview`: pages, assets and hot reload are served under the base path.
- Rebuilding a site without interactive pages failed with E0801, because Sinth did not recognize its own output folder.
- `public/` dotfiles such as `.nojekyll` and `.htaccess` are copied; OS junk files (`.DS_Store`, `Thumbs.db`, `desktop.ini`) are skipped.
- The dev and preview servers accept POST, PUT, PATCH and DELETE requests for function routes.

### Documentation

- The documentation moved into this repository (`docs/`) and was rewritten, with a tutorial and new pages for data fetching, server functions, SEO and client-side navigation. Runnable examples are compiled in CI. `DOCS.md` was replaced by it.

## 5.2.3

- `script { }` and `style { }` blocks are now recognized on the line after a statement that ends in `)` or `]`, such as `var data = JSON.parse(text)`. Before, this failed with a confusing syntax error.

## 5.2.2

- Documentation: clearer README and package description, working links for the VS Code extension and Sinth IDE.

## 5.2.1

- The E0104 hint now covers projects without a `pages/` folder, where root files are pages.

## 5.2.0

- **The `page` keyword is removed.** A file that starts with `page` now fails with E0104 and a hint to delete the line. Every `.sinth` file in `pages/` is a page, and files outside it are modules. `page` can still be used as a variable name.
- Editors no longer suggest or highlight `page` as a keyword.

## 5.1.1

- Dynamic routes and page detection now work when the project path contains a symlink or junction (macOS temp folders, linked workspaces).
- Dev server logs use forward slashes on Windows.

## 5.1.0

### Routing

- **No more `page` keyword.** Every `.sinth` file in `pages/` is a page. Files and folders starting with `_` are skipped, and files that only declare components or functions are treated as modules. Without a `pages/` folder, root files with markup are pages. `page` is still accepted.
- **Dynamic routes.** `pages/blog/[slug].sinth` with `paths = posts.map((p) => p.slug)` generates one prerendered page per item, with route params available as constants, in metadata and at runtime. Several params per route are supported (`pages/[lang]/[page].sinth`).
- **Computed metadata.** `title`, `descr` and other metadata can be expressions evaluated at build time (constants, imported JSON, route params).
- Clearer `E0802` message when no pages are found, and new errors E0701 and E0710 to E0714 for metadata and dynamic routes.

### CLI

- `sinth build` lists at most 30 pages on large sites; `--verbose` lists all.

### Editors

- Templates, snippets and the VS Code extension no longer add `page`; `paths` has completions and hover docs.

## 5.0.0

Sinth 5 is a ground-up rewrite of the compiler, runtime and toolchain. Most Sinth 4 code compiles unchanged; see [Migrating from Sinth 4](./DOCS.md#35-migrating-from-sinth-4).

### Language

- New parser with full operator precedence (`**`, `??`, `?.`, compound assignment, `typeof`, `await`, `new`), arrow functions, spread, f-strings and template literals.
- Compile-time checks: unknown names and components (with suggestions), missing or extra function arguments, named arguments, type mismatches, num/str comparisons, read-only parameters/constants/computed values, missing required component parameters, reserved words, circular imports.
- `computed`, `const` and `persist var` declarations.
- `watch`, `onMount` and `onDestroy`.
- Typed functions with defaults, named arguments, `async`, and `-> ui` functions that render markup.
- Components with reactive parameters, `bind` (two-way) parameters, callback parameters, attribute fallthrough, named slots with fallbacks, local state and functions.
- Loops with index, key, inline filters, `key` expressions and `else` blocks; objects and Maps; `range()`.
- `if` modifiers: `persist`, `delay(ms)`, `transition("name")`.
- Event modifiers: `prevent`, `stop`, `once`, `self`, `capture`, `passive`, key and system-key filters.
- `ref`, `show`, `hide`, `delay`, `html`, object/array `class` and object `style` attributes.
- Shared stores: top-level variables and functions in modules are shared between pages.
- `extern` declarations for browser globals.

### Styling

- New style compiler: camelCase properties, nesting with `&`, element-name selectors, pseudo shorthands, `media(...)` and `dark`/`mobile`/... shorthands, all CSS at-rules.
- Component styles are scoped automatically; `style global` and `:global()` opt out.
- Style values can use parameters and variables and update reactively.
- SCSS support for style blocks and imported files.

### Imports

- Named, default, namespace and side-effect imports for `.sinth` modules.
- npm packages, local JS/TS modules, CSS/SCSS, JSON, Google Fonts and external scripts.
- `sinth:ui`: a built-in, themeable component library (Button, Card, Badge, Alert, Content, Columns, Inline, VStack, Field, Toggle, Modal, Avatar, Spinner, Navbar, Divider).
- npm packages can ship Sinth components via a `"sinth"` field.

### Runtime and output

- Fine-grained DOM updates with keyed list reconciliation; no `innerHTML` re-rendering.
- Build-time prerendering of every page; static pages ship no JavaScript.
- esbuild-powered bundling with code splitting, hashed assets, module preloading and minification.
- Standalone custom element bundles (`dist/elements/<tag>.js`).
- `_headers` with Content Security Policy and caching rules, `sitemap.xml` and `robots.txt`.
- Automatic SEO tags (Open Graph, Twitter) from page metadata.

### Tooling

- New CLI: `create`, `dev`, `build`, `preview`, `deploy`, `check` (with `--json`), `new`, `info`.
- Dev server with hot module replacement that preserves state, CSS hot swapping and an error overlay.
- Cloudflare Pages deployment via Wrangler, with project creation and preview deployments.
- Clear diagnostics with codes, code frames and hints.
- JSON schema for `sinth.config.json`.

### Security

- Fixed a path traversal in the dev server that exposed files outside the project.
- Fixed unescaped compiler errors in the dev error page.
- Fixed shell command injection through `cloudflare.projectName` in `sinth deploy`.
- Event handlers no longer use inline attributes; strict CSP is supported.
- Dynamic URLs are sanitized; dynamic text is never interpreted as HTML.
- The dev server binds to localhost by default.
- `sinth build` no longer deletes output folders it did not create.

### Removed

- `sharedRuntime`, `inlineJS` and `inlineCSS` options (accepted and ignored).
- The `fullscreen` and `fullscreenSync` attributes.
