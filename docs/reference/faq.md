---
title: FAQ
description: What Sinth can and cannot do, how it compares, and how it is licensed and maintained.
---

# FAQ

## Choosing Sinth

**How does Sinth differ from React, Vue or Svelte?**
Those are libraries for interfaces; a router, prerendering, a component library, a server, tests and deployment come from other packages or a framework on top. Sinth is a language with all of that in one tool, so the parts fit together, update together and are checked together: types across pages, components, data and API routes, plus accessibility, licenses and external hosts. Their ecosystems are larger, with more ready-made components and more developers who already know them. Plain JavaScript packages and web components from npm work in Sinth as well.

**What do people build with it?**
Company websites, documentation, blogs, shops, dashboards, internal tools, [desktop apps](../full-stack/desktop.md) and [command-line programs](../programs/running.md).

**When is something else a better fit?**
When a project has to use React or Vue components, or when it should become a native app for phones.

**Can pages be different for each visitor?**
Yes. Pages are rendered when you build, and a page with a `.server.ts` file next to it is rendered on the server for each request. See [Pages on request](../full-stack/pages-on-request.md).

**Is it ready for production?**
Yes. Sinth 6 has a [stability promise](stability.md) that is tested before every release, an [upgrade command](../tooling/cli.md#keep-it-healthy), security headers by default and a production server with health checks and metrics. It is maintained by one person. [Using Sinth in a company](../production/company-use.md) answers what legal, security and operations teams ask.

**Will an update break my site?**
Within Sinth 6, code that works keeps working. New defaults come as [editions](stability.md#editions) that you switch on yourself.

**Which browsers does it support?**
Chrome and Edge from version 91, Firefox from 90 and Safari from 15. Change this with [`target`](../tooling/configuration.md).

## Building

**Can I use npm packages and TypeScript?**
Yes, import both directly. Only the parts you use are bundled. Your editor or `tsc` checks the types inside `.ts` files; the Sinth build only compiles them.

**Can I use React, Vue or Svelte components?**
As [web components](../components/custom-elements.md), which all three can export. Plain JavaScript libraries work directly.

**Can I use Sinth without a website?**
Yes. `sinth run` starts a `.sinth` file as a program, with access to files and other programs. See [Programs](../programs/running.md).

**Can I use Sinth in a website I already have?**
Yes. Export a component as a [custom element](../components/custom-elements.md) and use it as an HTML tag in any page, CMS or framework.

**Can pages come from Markdown, a CMS or a database?**
Yes, when you build. A module imported with `?build` loads the content, and a [dynamic route](../getting-started/pages-and-routing.md#dynamic-routes) makes a page for each entry. New content appears after the next build. See [Content](../components/imports.md#content-from-markdown-a-cms-or-a-database).

**Why does my page load JavaScript when nothing on it is interactive?**
It is the navigation script (2 to 2.5 kB gzipped), which makes links open without a full reload. Sites with a single page do not have it. Set `"router": false` to leave it out. See [Rendering and performance](../production/performance.md).

## Hosting

**Do I need a server?**
Not for pages: they are plain files for any web host. Only `functions/` need a host that runs them: [your own server or a container](../production/self-hosting.md), Cloudflare, Vercel or Netlify.

**Can the site be in a subfolder?**
Yes. Set `"base": "/docs/"` in `sinth.config.json`.

## License and help

**Do I have to open-source my site because Sinth is AGPL?**
No. A [runtime exception](https://github.com/Yannosay/sinth/blob/main/RUNTIME-EXCEPTION.md) lets you use everything Sinth generates under any license, including the Sinth code inside your pages and your server. The AGPL applies when you change or redistribute Sinth itself.

**Does Sinth collect data?**
No. The command line only asks the npm registry for new versions, at most once a day; `SINTH_NO_UPDATE_CHECK=1` turns that off.

**Where do I report a bug?**
In the [GitHub issues](https://github.com/Yannosay/sinth/issues), with the output of `sinth info`. Report security problems [privately](https://github.com/Yannosay/sinth/blob/main/SECURITY.md) instead.
