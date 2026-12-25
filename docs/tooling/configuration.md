---
title: Configuration
description: All sinth.config.json options.
---

# Configuration

`sinth.config.json` is optional. All options:

```json
{
  "$schema": "./node_modules/@yannosay/sinth/schema/sinth.config.schema.json",
  "edition": 6,
  "platform": "cloudflare",
  "srcDir": "app",
  "outDir": "dist",
  "pagesDir": "pages",
  "publicDir": "public",
  "staticDirs": ["assets"],
  "libraryPaths": ["libraries"],
  "site": "https://example.com",
  "base": "/",
  "minify": true,
  "sourcemap": false,
  "port": 3000,
  "host": "127.0.0.1",
  "previewPort": 4000,
  "target": ["es2021", "chrome91", "firefox90", "safari15", "edge91"],
  "router": true,
  "pageTransition": "move",
  "security": { "headers": true, "hsts": false, "csp": true },
  "redirects": { "/old": "/new", "/blog/:slug": "/posts/:slug" },
  "headers": { "/api/*": { "Cache-Control": "no-store" } },
  "allowedHosts": [".ngrok.app"],
  "server": { "port": 3000, "host": "0.0.0.0", "trustProxy": false, "maxBodyMb": 10, "drainSeconds": 0, "external": [] },
  "budgets": { "js": 60, "css": 30 },
  "accessibility": "warn",
  "policy": { "licenses": ["MIT", "Apache-2.0", "ISC", "BSD-3-Clause"], "hosts": ["cdn.example.com"] },
  "errorReporting": false,
  "ui": { "look": "plain", "theme": {} },
  "cloudflare": { "projectName": "my-site", "accountId": "…", "productionBranch": "main", "domains": ["www.example.com"] },
  "development": { "sourcemap": true },
  "production": { "minify": true }
}
```

| Option | Default | Description |
|---|---|---|
| `platform` | `cloudflare` | Where the site is hosted: `cloudflare`, `cloudflare-workers`, `vercel`, `netlify`, `github-pages`, `node` or `static`. Decides the host-specific build output and what `sinth deploy` does (see [Deploying](../production/deploy.md)) |
| `edition` | `5` | Whose defaults the project uses, `5` or `6`. New projects have `6` (see [Editions](../reference/stability.md#editions)) |
| `srcDir` | `app` or `.` | Folder holding pages, components, libraries and assets. `app` when an `app/` folder exists and the root has no `pages/` folder or `.sinth` files, otherwise the project root (see [Project structure](../getting-started/project-structure.md#the-app-folder)) |
| `outDir` | `dist` | Build output folder (relative to the project root) |
| `pagesDir` | `pages` | Folder containing pages (relative to `srcDir`) |
| `publicDir` | `public` | Copied to the output root, including dotfiles like `.nojekyll` and `.well-known/` (relative to the project root; `app/public` is used when there is no root `public/`) |
| `staticDirs` | `["assets"]` | Folders in `srcDir` copied to `<outDir>/<name>` |
| `libraryPaths` | `["libraries"]` | Folders in `srcDir` searched for bare imports like `"ui/Button"` |
| `site` | none | Public URL; enables `sitemap.xml`, `robots.txt` and `llms.txt` |
| `base` | `/` | URL prefix when hosting in a subfolder |
| `minify` | `true` in build | Minify JS and CSS |
| `sourcemap` | `true` in dev | Emit source maps |
| `port` / `host` | `3000` / `127.0.0.1` | Dev server address |
| `previewPort` | `4000` | Preview server port |
| `target` | `es2021`, `chrome91`, `firefox90`, `safari15`, `edge91` | Oldest browsers the output is compiled for (esbuild targets for JS and CSS) |
| `router` | `true` | [Client-side navigation](../getting-started/pages-and-routing.md#client-side-navigation) between pages; `false` uses full page loads |
| `pageTransition` | `"move"` in edition 6, else `"none"` | How the content changes when a visitor follows a link: `"move"`, `"blur"`, `"fade"` or `"none"` (see [Transitions](../language/transitions.md#between-pages)) |
| `security.headers` | `true` | Security and caching headers (`_headers`, or the Vercel config on `platform: "vercel"`) |
| `security.hsts` | `false` | Send `Strict-Transport-Security` for one year, including subdomains. Turn it on once the whole domain runs on HTTPS |
| `security.csp` | `true` | `true` (generated), `false`, or a custom policy string |
| `redirects` | `{}` | [Redirects](#redirects), applied the same way in `sinth dev`, `sinth preview` and on every platform |
| `headers` | `{}` | [Custom response headers](#custom-headers) by path pattern |
| `allowedHosts` | `[]` | Host names the dev and preview servers answer to besides `localhost` and IP addresses. A leading dot allows subdomains (`".ngrok.app"`); `true` allows any host |
| `server` | see above | The production server used by `sinth serve` and `platform: "node"` (see [Self-hosting](../production/self-hosting.md#settings)) |
| `budgets` | `{}` | Largest size per page in kB, uncompressed: `js`, `css` and `html`. The build fails with E0806 and names the pages when one is exceeded |
| `accessibility` | `"warn"` | [Accessibility checks](../production/accessibility.md): `"warn"`, `"error"` (fails `sinth check` and `sinth build`) or `false` |
| `policy` | `{}` | [Licenses and hosts](#policy) the site may use |
| `ui.look` | `"plain"` | Look of `sinth:ui`: `plain`, `facet`, `clear` or `frosted` (see [Looks](../components/sinth-ui.md#looks)) |
| `ui.theme` | `{}` | Your design for `sinth:ui`: color, corners, spacing, fonts and tokens (see [Your own design](../components/sinth-ui.md#your-own-design)) |
| `errorReporting` | `false` | Sends errors in visitors' browsers to the log of the Sinth server (`true`) or to a route such as `"/api/errors"` (see [Browser errors](../production/self-hosting.md#browser-errors)) |
| `cloudflare` | `{}` | Deployment settings: `projectName`, `accountId`, `productionBranch` and `domains`, custom domains `sinth deploy` attaches (see [Deploying](../production/deploy.md#custom-domains)) |
| `development` / `production` | none | Overrides per mode |

Command-line flags override the config file. Unknown keys produce a warning; wrong types produce an error.

## Redirects

```json
{
  "redirects": {
    "/old-pricing": "/pricing",
    "/blog/:slug": "/posts/:slug",
    "/docs/*": { "to": "https://docs.example.com/:splat", "status": 302 }
  }
}
```

Keys are paths on your site. `:name` matches one path segment and `*` matches the rest of the path; use them in the target as `:name` and `:splat`. The status defaults to `301` (permanent); `302`, `303`, `307` and `308` are also allowed. Query strings are kept.

The build writes what each host understands: a `_redirects` file on Cloudflare (Pages and Workers), Netlify and `static`, routes in the Vercel output, and a small redirect page for each exact path on GitHub Pages, which has no server-side redirects (patterns produce warning W0811 there). A `_redirects` file in `public/` is kept and applied after these rules.

## Custom headers

```json
{
  "headers": {
    "/api/*": { "Access-Control-Allow-Origin": "https://app.example.com" },
    "/downloads/*": { "Content-Disposition": "attachment" }
  }
}
```

`*` matches any characters. These headers are added to the security headers on Cloudflare, Netlify, Vercel and your own server, and `sinth preview` serves them. When a rule names a header that is already set, such as `Content-Security-Policy`, its value replaces the earlier one for these paths, so a single page can have a looser or stricter policy than the rest of the site. When several rules match, the last one wins. A `_headers` file in `public/` is appended to the generated one, so both apply.

## Policy

```json
{
  "policy": {
    "licenses": ["MIT", "Apache-2.0", "ISC", "BSD-2-Clause", "BSD-3-Clause"],
    "licenseExceptions": ["some-reviewed-package"],
    "hosts": ["cdn.example.com", "*.images.example.com"]
  }
}
```

- `licenses`: the build fails (E0807) when an npm package with code in the browser bundle has another license. Names are [SPDX identifiers](https://spdx.org/licenses/); expressions such as `(MIT OR GPL-3.0-only)` are understood. A package that declares no license counts as `UNKNOWN`. Packages used only by `functions/` or by your tools are not checked.
- `licenseExceptions`: packages allowed regardless, after a review.
- `hosts`: the build fails (E0808) when a prerendered page loads something from another host. `*.example.com` covers subdomains, not `example.com` itself. Links to other websites are always allowed. Addresses that only a script knows cannot be seen at build time, so the generated Content Security Policy is narrowed to the same hosts and the browser blocks them. A `csp` you write yourself is not changed.

A license check compares names. It does not replace legal advice.

## Environment variables

Variables from `.env` files are available to pages through `sinth:env` when their name starts with `PUBLIC_`, and to `functions/` in full. See [Environment variables](../full-stack/environment.md).
