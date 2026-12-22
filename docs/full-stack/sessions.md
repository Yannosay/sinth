---
title: Sign-in and sessions
description: Keep visitors signed in with encrypted cookies and block requests from other websites.
---

# Sign-in and sessions

`cookieSession()` from `@yannosay/sinth/server` keeps a small amount of data, such as a user id, in an encrypted cookie. It needs no database and works in `sinth dev`, on your own server and on Cloudflare.

Checking who someone is stays your decision: a password in your database, a link by email, or your company's identity provider. The session starts after that check.

## Set a secret

The secret encrypts the cookies. Create one and add it to `.dev.vars`, and use a different one in production:

```bash
node -p "require('crypto').randomBytes(32).toString('hex')"
```

```
# .dev.vars
SESSION_SECRET=paste-the-value-here
```

## Sign in and out

```ts
// functions/api/session.ts
import { cookieSession } from "@yannosay/sinth/server";
import { checkPassword } from "../../server/users";

const session = ({ request, env }) => cookieSession<{ userId: string }>(request, env.SESSION_SECRET);

export const onRequestPost = async (context) => {
  const { email, password } = await context.request.json();
  const user = await checkPassword(email, password);
  if (!user) return new Response("Wrong email or password", { status: 401 });
  return new Response(null, { status: 204, headers: { "Set-Cookie": await session(context).save({ userId: user.id }) } });
};

export const onRequestDelete = (context) =>
  new Response(null, { status: 204, headers: { "Set-Cookie": session(context).clear() } });
```

`checkPassword` is your own code. Files outside `functions/` are not routes, so shared server code can live in a folder like `server/`.

## Protect routes

A `_middleware.ts` covers every route below its folder:

```ts
// functions/api/_middleware.ts
import { cookieSession, sameOrigin } from "@yannosay/sinth/server";

export const onRequest = async ({ request, env, data, next }) => {
  if (!sameOrigin(request)) return new Response("Forbidden", { status: 403 });
  if (new URL(request.url).pathname === "/api/session") return next();
  data.session = await cookieSession(request, env.SESSION_SECRET).read();
  return data.session ? next() : new Response("Sign in first", { status: 401 });
};
```

Routes then read `data.session`. Prerendered pages are the same for everyone, so load private data through a protected route or show it in a [page on request](pages-on-request.md).

`sameOrigin(request)` is `false` when another website made the browser send a request that can change something. Leave it out for routes that other websites are meant to call.

## Options

`cookieSession(request, secret, { name, maxAge, sameSite })`

| Option | Default | |
|---|---|---|
| `name` | `"session"` | Cookie name. Outside localhost it gets the `__Host-` prefix, so other subdomains cannot set it |
| `maxAge` | 7 days | Seconds until the session ends. The server checks this too |
| `sameSite` | `"Lax"` | With `"Strict"`, a visitor who follows a link from another website looks signed out on the first page |

- `read()` gives the data, or `null` when the cookie is missing, changed or expired.
- `save(data)` gives a `Set-Cookie` value. Saving again starts the time limit again.
- `clear()` gives the `Set-Cookie` value that signs out.

Cookies are `HttpOnly`, and `Secure` everywhere except on localhost. They hold up to 4 KB.

## Replace a secret

Pass both secrets. New cookies use the first, and existing visitors stay signed in:

```ts
cookieSession(request, [env.SESSION_SECRET, env.OLD_SESSION_SECRET]);
```

Remove the old one after `maxAge` has passed.

## Limits

The data lives in the browser, so the server cannot end one particular session early: a copied cookie works until it expires. If you need that, for example to sign someone out on all devices, store a random id in the cookie and look it up in your database on every request.

Limit the sign-in route with [`rateLimit()`](functions.md#rate-limits). With several instances, add a limit in your proxy or at your host, because each instance counts for itself.
