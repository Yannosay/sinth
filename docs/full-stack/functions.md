---
title: Server functions
description: API routes and server code in functions/, from development to your own server, Cloudflare, Vercel or Netlify.
---

# Server functions

Files in `functions/` are server routes. They run in `sinth dev` and `sinth preview`, and unchanged on [your own server or container](../production/self-hosting.md), Cloudflare Pages and Workers, Vercel and Netlify. File names and handlers follow the conventions of [Cloudflare Pages Functions](https://developers.cloudflare.com/pages/functions/) on every host. They use the standard Fetch API (`Request`, `Response`, `URL`, `Headers`), and `@yannosay/sinth/server` adds the parts an API usually needs: [checked input and OpenAPI](api-routes.md), [sessions](sessions.md), [live data](live-data.md) and [rate limits](#rate-limits).

```
my-site/
├─ pages/
├─ functions/
│  ├─ api/
│  │  ├─ hello.ts          → /api/hello
│  │  ├─ todos/index.ts    → /api/todos
│  │  └─ todos/[id].ts     → /api/todos/42
│  ├─ files/[[path]].ts    → /files/a/b/c
│  └─ _middleware.ts       → runs before every request
└─ .dev.vars               secrets for local development
```

## A first route

```ts
// functions/api/hello.ts
export const onRequestGet = ({ request }) => {
  const name = new URL(request.url).searchParams.get("name") ?? "world";
  return Response.json({ message: `Hello, ${name}!` });
};
```

Call it from a page:

```sinth
var str message = "Loading..."

onMount {
  const res = await fetch("/api/hello?name=Sinth")
  message = (await res.json()).message
}

Main { Paragraph { message } }
```

## Handlers

Export `onRequest` to handle every method, or one handler per method: `onRequestGet`, `onRequestPost`, `onRequestPut`, `onRequestPatch`, `onRequestDelete`, `onRequestHead`, `onRequestOptions`. A method-specific handler wins over `onRequest`. When a route has no handler for the method, the request falls through to the static site.

Every handler receives a context and returns a `Response` (or a promise of one):

| Field | |
|---|---|
| `request` | the incoming `Request`. `request.signal` aborts when the visitor leaves |
| `params` | route parameters: `[id]` gives a string, `[[path]]` an array of segments |
| `env` | environment variables and bindings; `env.ASSETS.fetch(request)` serves a static file |
| `data` | an object shared between middleware and the route |
| `next()` | continues with the next middleware, the route or the static site |
| `waitUntil(promise)` | lets work finish after the response is sent |

```ts
// functions/api/todos/[id].ts
const todos = new Map([["1", { id: "1", text: "Ship it", done: false }]]);

export const onRequestGet = ({ params }) => {
  const todo = todos.get(params.id);
  return todo ? Response.json(todo) : new Response("Not found", { status: 404 });
};

export const onRequestPatch = async ({ params, request }) => {
  const todo = todos.get(params.id);
  if (!todo) return new Response("Not found", { status: 404 });
  Object.assign(todo, await request.json());
  return Response.json(todo);
};
```

[`route()`](api-routes.md) does the checking and converting of input for you.

In-memory data like this map resets when the server restarts. For persistent data, use a database binding such as Cloudflare D1 or KV through `env`, or any HTTP API.

For sign-in, see [Sign-in and sessions](sessions.md). To push changes to open pages, see [Live data](live-data.md).

## Routing rules

- `index.ts` handles the folder's own path.
- `[name]` matches one path segment, `[[name]]` one or more.
- Static segments win over `[name]`, which wins over `[[name]]`.
- Function routes take precedence over pages and static files with the same path.
- `.ts`, `.js`, `.mjs`, `.tsx` and `.jsx` files are routes; `*.test.*`, `*.spec.*` and `*.d.ts` files are ignored.

## Middleware

`_middleware.ts` runs before every route in its folder and below, and before static pages. Call `next()` to continue:

```ts
// functions/_middleware.ts
export const onRequest = async ({ next }) => {
  const started = Date.now();
  const response = await next();
  const out = new Response(response.body, response);
  out.headers.set("Server-Timing", `total;dur=${Date.now() - started}`);
  return out;
};
```

## Secrets and environment variables

Locally, `env` contains the variables in `.dev.vars` (and `.env`), written as `KEY=value` lines. Keep these files out of git. In production, set variables on your server or in the dashboard of your host; they appear on `env` with the same names, as do Cloudflare bindings (KV, D1, R2, ...).

```
# .dev.vars
API_KEY=dev-key-123
```

```ts
export const onRequest = ({ env }) => Response.json({ hasKey: Boolean(env.API_KEY) });
```

## Types

For editor types, install `@cloudflare/workers-types` and annotate handlers with `PagesFunction`:

```ts
import type { PagesFunction } from "@cloudflare/workers-types";

interface Env { API_KEY: string }

export const onRequestGet: PagesFunction<Env> = ({ env }) => new Response(env.API_KEY ? "ok" : "missing");
```

## Development and deployment

- `sinth dev` bundles functions with esbuild on the first request and reloads them when a file changes. Errors are shown in the terminal and in the response.
- `sinth preview` serves the production build together with `functions/`.
- `sinth deploy` uploads `dist/`. On Cloudflare Pages, Wrangler compiles `functions/` into Pages Functions; on Cloudflare Workers, `sinth build` bundles them into `.sinth/deploy/worker.js`, which only runs for URLs a function can answer.
- For Vercel and Netlify, `sinth build` bundles them into one function of that host.
- For your own server, they are part of `server.mjs`. See [Self-hosting](../production/self-hosting.md).

Purely static hosts (GitHub Pages, S3) cannot run functions, and the build warns (W0810). Deploy the API separately there and call it by its URL.

## Rate limits

`rateLimit()` from `@yannosay/sinth/server` limits how often something may happen, such as sign-in attempts per address:

```ts
import { rateLimit } from "@yannosay/sinth/server";

const attempts = rateLimit({ limit: 5, window: 60 });

export const onRequestPost = async ({ request }) => {
  const client = request.headers.get("x-real-ip") ?? "unknown";
  const { allowed, retryAfter } = attempts.check(client);
  if (!allowed) return new Response("Too many attempts", { status: 429, headers: { "Retry-After": String(retryAfter) } });
  return signIn(request);
};
```

`check(key)` counts one attempt, and `reset(key)` forgets them, for example after a successful sign-in. Sinth sets `x-real-ip` to the address of the visitor in development, on your own server (behind a proxy, turn on [`trustProxy`](../production/self-hosting.md#settings)), on Vercel and on Netlify. On Cloudflare, use `cf-connecting-ip`.

The counts are kept in the memory of one process. With several instances, and on Cloudflare, Vercel and Netlify, each instance counts for itself, so add a limit in your proxy or at your host there.
