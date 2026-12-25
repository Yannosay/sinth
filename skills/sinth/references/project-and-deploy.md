# Sinth projects, configuration and deployment

## Layout

```
my-site/
├─ pages/              every .sinth file is a page (index.sinth is /)
├─ components/         reusable components
├─ assets/             copied to dist/assets/
├─ public/             copied to the output root (robots.txt, favicon.ico)
├─ functions/          server routes, the same on every host that runs functions
├─ sinth.config.json   optional
└─ package.json
```

**Nuxt-style `app/` folder.** When `app/` exists and the root has no `pages/` folder and no `.sinth` files, Sinth reads pages, components, libraries and assets from `app/` (`app/pages/`, `app/components/`, ...). `public/` and `functions/` stay in the project root (`app/public/` also works). Set `"srcDir"` in `sinth.config.json` to choose the folder explicitly. In imports, `/components/Card.sinth` means the source folder.

Without a `pages/` folder, every `.sinth` file with markup in the source folder is a page.

## CLI

```
npx sinth dev                 dev server with hot reload (http://localhost:3000)
npx sinth check [--json]      type-check everything, no output files (--max-warnings 0 for CI)
npx sinth test [filter]       run *.test.sinth files (--only text, --json)
npx sinth fmt [--check]       format the code
npx sinth explain E0302       what a code means, with an example
npx sinth doctor [--json]     look over the whole project
npx sinth upgrade [--write]   what a newer Sinth or edition changes
npx sinth fetch [--check]     save the data of `import fetch` in the repository
npx sinth openapi --out openapi.json
npx sinth run tool.sinth      run a program
npx sinth build [--platform name] [--report] [--locked]
npx sinth preview             serve the production build locally
npx sinth serve               production server for self-hosting (dist/ plus functions/)
npx sinth routes [--json]     list pages, server routes and redirects
npx sinth deploy [--platform name] [--preview] [--create] [--project name]
npx sinth new page blog/first-post
npx sinth new component ProductCard
npx sinth info
npx sinth skill               refresh this skill from the installed Sinth version
```

## sinth.config.json

```json
{
  "edition": 6,
  "platform": "cloudflare",
  "site": "https://example.com",
  "cloudflare": { "projectName": "my-site" }
}
```

Redirects and headers work the same in `sinth dev`, `sinth preview` and on every platform:

```json
{
  "redirects": { "/old": "/new", "/blog/:slug": "/posts/:slug", "/docs/*": { "to": "https://docs.example.com/:splat", "status": 302 } },
  "headers": { "/api/*": { "Access-Control-Allow-Origin": "*" } }
}
```

The dev and preview servers answer only to localhost and IP addresses; tunnels need `"allowedHosts": [".ngrok.app"]`.

`edition` chooses the defaults (5 when missing; new projects have 6). Do not change it unless asked. `pageTransition` is `"move"`, `"blur"`, `"fade"` or `"none"`.

Other options: `srcDir`, `outDir` (default `dist`), `pagesDir`, `publicDir`, `staticDirs`, `base`, `minify`, `router`, `security.headers`, `security.csp`, `security.hsts`, `server`, `budgets` (kB per page: `js`, `css`, `html`), `accessibility` (`"warn"`, `"error"`, `false`), `policy` (`licenses`, `licenseExceptions`, `hosts`), `ui.look` (`plain`, `facet`, `clear`, `frosted`), `errorReporting` (`true` on `platform: "node"`, or a route such as `"/api/errors"`). `sinth build --report` writes packages, licenses, hosts, sizes and checksums as JSON. Full list: https://sinth.yannosay.com/docs/tooling/configuration

## Platforms

| `platform` | Build output | `sinth deploy` | Server functions |
|---|---|---|---|
| `cloudflare` (default) | `dist/` with `_headers` | Cloudflare Pages via Wrangler | yes (Pages Functions) |
| `cloudflare-workers` | `dist/` plus `.sinth/deploy/wrangler.json` (and a Worker when `functions/` exists) | `wrangler deploy` | yes (bundled into the Worker) |
| `vercel` | `.vercel/output/` (Build Output API: clean URLs, headers, 404) | `vercel deploy --prebuilt` | yes (one Vercel Function) |
| `netlify` | `dist/` with `_headers`, and `.netlify/v1/` with the function | `netlify deploy` | yes (one Netlify Function) |
| `github-pages` | `dist/` with `.nojekyll` | none: publish with GitHub Actions | no |
| `node` | `dist/` plus `.sinth/deploy/` (one `server.mjs` with the functions, the site, a Dockerfile) | none: `node .sinth/deploy/server.mjs` or `docker build .sinth/deploy` | yes |
| `static` | `dist/` | none: upload `dist/` anywhere | no |

- Deploying needs the user's own login for the host (`npx wrangler@4 login`, `npx vercel login`, `npx netlify-cli login`) or a CI token (`CLOUDFLARE_API_TOKEN` plus `CLOUDFLARE_ACCOUNT_ID`, `VERCEL_TOKEN`, `NETLIFY_AUTH_TOKEN` plus `NETLIFY_SITE_ID`). Never ask the user to paste tokens into the chat.
- `sinth deploy --preview` makes a preview deployment instead of production.
- On Vercel and Netlify, a `_middleware` file sends every request through the function; `server.external` is an error there (E0803).
- `rateLimit({ limit, window })` from `@yannosay/sinth/server`: `check(key)` returns `{ allowed, remaining, retryAfter }`. Counts per process.
- On GitHub Pages under a repository path, set `"base": "/repo-name/"`.
- With your own `wrangler.json`/`wrangler.jsonc`/`wrangler.toml` in the root, `sinth deploy` uses it. Point `assets.directory` at `dist`, and for functions set `"main": ".sinth/deploy/worker.js"` and `"assets": { "binding": "ASSETS" }`.

## Server functions

```ts
// functions/api/hello.ts  ->  /api/hello
export const onRequestGet = ({ request, env }) => {
  const name = new URL(request.url).searchParams.get("name") ?? "world";
  return Response.json({ message: `Hello, ${name}!` });
};
```

`[id].ts` gives `params.id`, `[[path]].ts` catches the rest as an array, `_middleware.ts` runs before routes below its folder and calls `next()`. Functions run in `sinth dev` and `sinth preview` too.

Prefer `route()` for input. It checks and converts, answers 400 with every problem, and feeds `sinth openapi`:

```ts
// functions/api/todos.ts
import { bool, HttpError, route, str } from "@yannosay/sinth/server";
export const onRequestPost = route({
  summary: "Add a to-do",
  body: { text: str({ min: 1, max: 200, trim: true }), done: bool().default(false) },
}, async ({ body, env }) => {
  if (!env.DB_URL) throw new HttpError(503, "No database");
  return { id: crypto.randomUUID(), ...body };
});
```

Rules: `str num int bool oneOf list shape` with `.optional() .default(x) .describe(text)`; also `params` and `query`; Zod and other Standard Schema objects work. `cors({ origin: [...], credentials: true })` is a middleware for `_middleware.ts`.

Self-hosting (`platform: "node"` or `sinth serve`): settings in `"server": { port, host, trustProxy, maxBodyMb, drainSeconds, external }`, overridden by `PORT`, `HOST`, `SINTH_TRUST_PROXY`, `SINTH_DRAIN_SECONDS` and `SINTH_LOG` (`json`, `text`, `off`). Health check at `/_sinth/health`. Prometheus metrics at `/_sinth/metrics` when `SINTH_METRICS_TOKEN` is set (bearer token). Sign-in: `cookieSession(request, env.SESSION_SECRET)` from `@yannosay/sinth/server` has `read()`, `save(data)` and `clear()`; the last two return a `Set-Cookie` value. `sameOrigin(request)` in `_middleware.ts` blocks cross-site changes. Native npm modules go into `server.external`. Set `trustProxy` only behind a proxy that sets `X-Forwarded-*`.

### Pages on request

Pages are prerendered. For a page that depends on the visitor, put `account.server.ts` next to `pages/account.sinth`. It exports `load`, whose return value is `data` in the page; the server renders the page for each request.

```ts
import type { PageLoad } from "@yannosay/sinth/server";
export const load: PageLoad = async ({ request, params, env, response, next }) => ({ name: "Ada" });
```

Return a `Response` to redirect, `next()` for a 404. Set `response.status` and `response.headers` for the page. Export `onRequestPost` for forms: check `sameOrigin(request)`, then `render(data)` to show errors or answer with a 303 redirect. `load` must not change data (links are fetched ahead of the click) and must return only what this visitor may see. Default is `Cache-Control: private, no-store`. No `paths` on such pages (E0713), not for the 404 page (E0715), not on GitHub Pages (E0717).

### Live updates

```ts
// functions/api/orders.ts
import { channel } from "@yannosay/sinth/server";
const orders = channel("orders");
export const onRequestGet = ({ request }) => orders.stream(request, { initial: () => loadOrders() });
export const onRequestPost = async ({ request }) => { orders.publish(await saveOrder(await request.json())); return new Response(null, { status: 204 }); };
```

In the page: `onMount { return live("/api/orders", (data) => { orders = data }) }` with `live` from `sinth:data`. Channels live in one process. With several instances or on Cloudflare, use `live(request, read, { interval })` from `@yannosay/sinth/server`, which polls `read` and sends changes.

## Environment variables

`.env`, `.env.local`, `.env.development` / `.env.production` (and `.env.<mode>.local`), with the process environment winning. Pages import only `PUBLIC_` variables: `import { PUBLIC_API_URL } from "sinth:env"` (inlined at build time; a missing or non-public name is error E0607). Functions get every variable, secrets included, on `context.env`; `.dev.vars` wins locally. Never put secrets in `PUBLIC_` variables or commit `.env.local`/`.dev.vars`.

## Desktop apps (opt-in)

`npx sinth desktop init --name "App" --identifier com.acme.app` adds `src-tauri/` (Tauri 2). `sinth desktop dev` opens the app with hot reload; `sinth desktop build` writes installers to `src-tauri/target/release/bundle` (needs Rust). Native features come from `sinth:desktop`: `isDesktop()`, `pickFile(accept)` (resolves `{ name, path, text }` or null), `saveFile(name, contents)`, `notify(title, body)`, `confirmDialog(message, title)`, `setTitle(title)`, `openExternal(url)`. Each also works in a browser, so do not branch on `isDesktop()` just to call them. Keep `capabilities/default.json` minimal; never add broad `fs` scopes.

## Content and generated files

- `import posts from "./posts.ts?build"` runs a module at build time and inlines the plain data it returns. Use it with `paths` for blogs and documentation. A page that only does `const post = posts.find(...)` ships just that post.
- `pages/feed.xml.ts` with a default export returning text, bytes or an object creates `/feed.xml`.
- `new Worker(new URL("./x.ts", import.meta.url))` and `await import("./x")` in `.ts` files are bundled into their own files.
- Accept a checked warning on the line above it: `-- sinth-ignore W0301: reason`. Do not add one to hide a problem.
