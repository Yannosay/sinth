---
title: Pages on request
description: Render a page on the server for each visitor, with sign-in, forms, status codes and cookies.
---

# Pages on request

Sinth renders pages when you build. A page that depends on the visitor or on data that changes all the time can be rendered on the server for each request instead: put a file with the same name and the ending `.server.ts` (or `.server.js`) next to it.

```
pages/
├─ index.sinth              rendered when you build
├─ account.sinth            rendered for each request
├─ account.server.ts        loads its data
└─ orders/
   ├─ [id].sinth            rendered for each request, /orders/42
   └─ [id].server.ts
```

The visitor gets finished HTML, title and description included, so the page works for search engines and without JavaScript. All other pages stay plain files.

## Load the data

The file exports `load`. What it returns is `data` in the page.

```ts
// pages/account.server.ts
import { cookieSession, type PageLoad } from "@yannosay/sinth/server";

export const load: PageLoad = async ({ request, env }) => {
  const session = await cookieSession(request, env.SESSION_SECRET).read();
  if (!session) return new Response(null, { status: 303, headers: { Location: "/sign-in" } });
  return { name: session.name };
};
```

```sinth
-- pages/account.sinth
title = data.name + "'s account"

Main {
  Heading(level: 1) { "Hello " + data.name }
}
```

`load` gets what every [server function](functions.md) gets (`request`, `params`, `env`, `data`, `waitUntil`, `next`) and two more:

| | |
|---|---|
| `response` | `response.status` and `response.headers` of the page, for example to set a cookie |
| `render(data)` | Renders the page with this data and returns the `Response` |

If `load` returns a `Response`, the visitor gets it instead of the page. Middleware in `functions/` runs before `load`, so one `_middleware.ts` can protect many pages.

> **Return only what this visitor may see.** On a page with interactive parts, everything `load` returns is also sent to the browser as JSON, even values the page never shows.

## Dynamic addresses

A page like `orders/[id].sinth` needs no `paths`. Every address that fits reaches `load`. Return `next()` for one that does not exist, and the visitor gets your 404 page.

```ts
// pages/orders/[id].server.ts
export const load = async ({ params, env, next }) => {
  const order = await env.DB.prepare("SELECT * FROM orders WHERE id = ?").bind(params.id).first();
  return order ?? next();
};
```

A page with a fixed name, like `orders/new.sinth`, wins over `orders/[id].sinth`. Addresses of pages on request are not in the sitemap.

## Forms

Export `onRequestPost` to receive a form that the page sends to itself. It works without JavaScript.

```ts
// pages/account.server.ts
import { sameOrigin, type PageContext } from "@yannosay/sinth/server";

export const onRequestPost = async ({ request, response, render }: PageContext) => {
  if (!sameOrigin(request)) return new Response("Forbidden", { status: 403 });
  const name = String((await request.formData()).get("name") ?? "").trim();
  if (name.length < 2) {
    response.status = 422;
    return render({ name, error: "Enter at least 2 characters" });
  }
  await saveName(name);
  return new Response(null, { status: 303, headers: { Location: "/account" } });
};
```

`load` must only read. It also runs when a visitor points at a link to the page, because Sinth fetches pages ahead of the click. Change data in `onRequestPost`.

## Caching

Pages on request are sent with `Cache-Control: private, no-store`, so neither a CDN nor the browser keeps them. For a page that is the same for everyone, set your own value:

```ts
export const load = async ({ response }) => {
  response.headers.set("Cache-Control", "public, max-age=60");
  return { prices: await currentPrices() };
};
```

A response that sets a cookie is never cached publicly, whatever you set.

## Where it runs

Pages on request run in `sinth dev`, `sinth preview` and `sinth serve`, and on Cloudflare Pages and Workers, Vercel and Netlify, like server functions. GitHub Pages only serves files, so the build stops with E0717 there.

Good to know:

- `data` is JSON: dates become strings, functions are left out. Without a return value it is `null`.
- The page is rendered without a browser. `onMount` and TypeScript or npm imports run in the browser only. Do such work in `load` when the result must be in the HTML.
- When `load` throws, the visitor gets an error page with status 500, and the details are only in the server log.
- `.server` files never reach the browser. The build fails with E0718 if a page or browser code imports one.
