---
title: Typed API routes
description: Check and convert input, answer with clear errors, allow other websites and describe the API as OpenAPI.
---

# Typed API routes

`route()` wraps a handler in [`functions/`](functions.md). It checks what arrives, converts it, and hands your code values it can rely on, in TypeScript with the right types:

```ts
// functions/api/todos/[id].ts
import { bool, HttpError, int, route, str } from "@yannosay/sinth/server";
import { findTodo, saveTodo } from "../../../server/todos";

export const onRequestPatch = route({
  summary: "Change a to-do",
  params: { id: int({ min: 1 }) },
  body: { text: str({ min: 1, max: 200, trim: true }).optional(), done: bool().optional() },
}, async ({ params, body }) => {
  const todo = await findTodo(params.id);
  if (!todo) throw new HttpError(404, "There is no such to-do");
  return saveTodo({ ...todo, ...body });
});
```

- What the handler returns is sent as JSON. Nothing becomes status 204, and a `Response` is sent as it is.
- Text from the address and from forms is converted: `"7"` becomes `7`, a ticked checkbox `true`.
- Bodies may be JSON or forms. Fields that are not in the rules are left out.
- The handler also gets everything a [server function](functions.md#handlers) gets, such as `request`, `env` and `data`.

## Wrong input

Input that breaks a rule never reaches your code. The answer has status 400 and names every problem:

```json
{ "message": "text must have at least 1 character", "issues": [{ "path": "body.text", "message": "must have at least 1 character" }] }
```

[`request()`](data-fetching.md#sending-data) in the page throws an error with this `message` and has the list in `err.data.issues`, so a form can show each problem next to its field.

## Rules

| Rule | Options |
|---|---|
| `str()` | `min`, `max` (100,000 characters unless you set it), `trim`, `pattern`, `format`: `"email"`, `"url"`, `"date"` or `"uuid"` |
| `num()`, `int()` | `min`, `max` |
| `bool()` | |
| `oneOf("low", "high")` | |
| `list(rule)` | `min`, `max` |
| `shape({ ... })` | |

Every rule has three additions: `.optional()`, `.default(value)` and `.describe("...")` for the documentation. `list(str())` in `query` takes a parameter that appears several times.

If you already use Zod, Valibot, ArkType or another library with [Standard Schema](https://standardschema.dev), pass its schema to `params`, `query` or `body` instead.

`validate(rule, value)` checks a value anywhere else, such as a message from a queue. It resolves to `{ value, issues }`.

## Errors

Throw `HttpError` to answer with a status and a message for the visitor:

```ts
import { HttpError, route } from "@yannosay/sinth/server";

export const onRequestPost = route({}, async ({ env }) => {
  if (!env.SHOP_OPEN) throw new HttpError(503, "The shop is closed", { headers: { "Retry-After": "3600" } });
  throw new HttpError(409, "This name is taken", { details: { field: "name" } });
});
```

`details` are added to the JSON. Any other error answers with status 500, and only the server log contains what happened.

## Other websites

Browsers only let other websites use your API when you allow it. `cors()` is a middleware for that:

```ts
// functions/api/_middleware.ts
import { cors } from "@yannosay/sinth/server";

export const onRequest = cors({ origin: ["https://app.example.com"], credentials: true });
```

`origin` is a list, `"*"` for everyone, or a function. `credentials: true` includes cookies and needs a list. More options: `methods`, `headers`, `expose` and `maxAge`.

## OpenAPI

```bash
sinth openapi --out openapi.json
```

This writes an [OpenAPI 3.1](https://www.openapis.org) description of every route, for documentation, client generators and tests. Paths, parameters and bodies come from the rules. Add what a reader wants to know:

```ts
import { int, list, route, shape, str } from "@yannosay/sinth/server";

export const onRequestGet = route({
  summary: "List the orders",
  description: "Newest first, 20 per page.",
  tags: ["Orders"],
  query: { page: int({ min: 1 }).default(1).describe("Page number") },
  returns: list(shape({ id: int(), customer: str() })),
}, ({ query }) => loadOrders(query.page));
```

`returns` only describes the answer; it is not checked. `hidden: true` leaves a route out. The command warns about routes without `route()`, because their input is unknown.
