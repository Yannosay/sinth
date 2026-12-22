---
title: Building and output
description: Production builds and the output folder.
---

# Building and output

`sinth build` produces:

```
dist/
├─ index.html, about.html, blog/index.html, 404.html
├─ _sinth/
│  ├─ index-HASH.js       page entry (interactive code, or only the router)
│  ├─ index-HASH.css      page styles
│  ├─ chunks/…            shared code
│  └─ assets/…            images and fonts referenced from CSS
├─ elements/…             custom elements: <tag>.js each, plus index.js
├─ _headers               security and caching headers
├─ sitemap.xml, robots.txt (when "site" is set)
└─ contents of public/ and static folders
```

`dist/` is standard HTML, CSS and JavaScript and needs no server code, so it runs on Cloudflare Pages, Netlify, Vercel, GitHub Pages, S3, nginx or any other static host. Only [`functions/`](#server-functions) need a host that runs them. Pages are written as `about.html`; most hosts serve them at `/about` (on GitHub Pages and nginx, links to `/about.html` or a rewrite rule may be needed).

The build prints what a visitor downloads to open each page, gzipped. This is the starter project:

```
  /       index.html  html 1.0 kB  js 8.8 kB      css 2.8 kB
  /404    404.html    html 641 B   router 2.1 kB  css 2.8 kB
  /about  about.html  html 635 B   router 2.1 kB  css 2.8 kB
```

`router` means the page has no interactive code of its own and only loads the shared navigation script.

## Build report

`sinth build --report` also writes `.sinth/report.json` (or the file you name: `--report out/report.json`). It lists what a review usually asks for:

- the npm packages with code in the browser bundle, with version, license and size. Packages that are only installed, and packages used by `functions/`, are not listed
- the hosts that the prerendered pages load scripts, styles, fonts, images and frames from
- the generated Content Security Policy
- the gzipped size of each page, and the number of warnings by code
- the size and SHA-256 checksum of every file, to prove that the deployed files are the reviewed ones

Keep it as an artifact of your pipeline. To stop a build instead of reading a report, set a [`policy`](../tooling/configuration.md#policy).

Every page includes `<meta name="generator" content="Sinth">` unless you set `generator` yourself. Sinth uses it to recognize its own output folder, so a rebuild never deletes files it did not write.

## Server functions

`functions/` is not copied into `dist/`. Cloudflare Pages compiles it during `sinth deploy`, `platform: "cloudflare-workers"` bundles it into a Worker during the build, and `sinth preview` runs it next to the build. Host-specific output (`.vercel/output/`, `.sinth/deploy/`, `.nojekyll`) depends on the [`platform`](deploy.md). See [Server functions](../full-stack/functions.md).
