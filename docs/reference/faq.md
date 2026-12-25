---
title: FAQ
description: What Sinth can and cannot do, how it compares, and how it is licensed and maintained.
---

# FAQ

## Choosing Sinth

**How does Sinth differ from React, Vue or Svelte?**
Those are for building interfaces; you add a router, prerendering, a component library and deployment yourself or with a framework on top. Sinth is a language with all of that in one compiler, which also checks types, accessibility, licenses and external hosts. In return, their ecosystems are far larger: more ready-made components, more answers online and more developers who know them.

**What is Sinth not made for?**
Projects that depend on the React or Vue ecosystem, and native phone apps. Teams that need paid support or many developers who already know the tool are better served elsewhere, too.

**Can pages be different for each visitor?**
Yes. Pages are rendered when you build, and a page with a `.server.ts` file next to it is rendered on the server for each request. See [Pages on request](../full-stack/pages-on-request.md).

**Is it ready for production?**
Sinth 5 is stable and follows semantic versioning. It is maintained by one person, without paid support. [Using Sinth in a company](../production/company-use.md) lists what to check before you decide.

**Which browsers does it support?**
Chrome and Edge from version 91, Firefox from 90 and Safari from 15. Change this with [`target`](../tooling/configuration.md).

## Building

**Can I use npm packages and TypeScript?**
Yes, import both directly. Only the parts you use are bundled. Your editor or `tsc` checks the types inside `.ts` files; the Sinth build only compiles them.

**Can I use React, Vue or Svelte components?**
Not as Sinth components. Plain JavaScript libraries and web components work.

**Can I use Sinth in a website I already have?**
Yes. Export a component as a [custom element](../components/custom-elements.md) and use it as an HTML tag in any page, CMS or framework.

**Can pages come from Markdown, a CMS or a database?**
Yes, when you build. A module imported with `?build` loads the content, and a [dynamic route](../getting-started/pages-and-routing.md#dynamic-routes) makes a page for each entry. New content appears after the next build. See [Content](../components/imports.md#content-from-markdown-a-cms-or-a-database).

**Why does my page load JavaScript when nothing on it is interactive?**
It is the navigation script (2 kB gzipped), which makes links open without a full reload. Set `"router": false` to leave it out. See [Rendering and performance](../production/performance.md).

## Hosting

**Do I need a server?**
Not for pages: they are plain files for any web host. Only `functions/` need a host that runs them: [your own server or a container](../production/self-hosting.md), Cloudflare, Vercel or Netlify.

**Can the site be in a subfolder?**
Yes. Set `"base": "/docs/"` in `sinth.config.json`.

## License and help

**Do I have to open-source my site because Sinth is AGPL?**
No. A [runtime exception](https://github.com/Yannosay/sinth/blob/main/RUNTIME-EXCEPTION.md) lets you use everything Sinth generates under any license, including the Sinth code inside your pages and your server. The AGPL applies when you change or redistribute Sinth itself.

**Does Sinth collect data?**
No. The command line only asks the npm registry for new versions; `SINTH_NO_UPDATE_CHECK=1` turns that off.

**Where do I report a bug?**
In the [GitHub issues](https://github.com/Yannosay/sinth/issues), with the output of `sinth info`. Report security problems [privately](https://github.com/Yannosay/sinth/blob/main/SECURITY.md) instead.
