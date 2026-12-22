---
title: Fetching data
description: Load data at build time, in the browser, or from your own API.
---

# Fetching data

A Sinth page can get its data at four points. Use the earliest one that has the data.

## At build time

Import JSON, or compute values from constants. The result is part of the prerendered HTML, needs no JavaScript and is indexed by search engines.

```sinth
import posts from "../content/posts.json"

const recent = posts.slice(0, 5)

Main {
  for post in recent {
    Article {
      Heading(level: 2) { post.title }
      Paragraph { post.summary }
    }
  }
}
```

[Dynamic routes](../getting-started/pages-and-routing.md#dynamic-routes) generate one page per item from the same data.

## On the server, for each request

For data that depends on the visitor, put a `.server.ts` file next to the page. It loads the data, and the server sends finished HTML. See [Pages on request](pages-on-request.md).

## In the browser

`query()` from `sinth:data` loads JSON and keeps track of it. The page updates on its own:

```sinth live
import { query } from "sinth:data"

var obj users = query("https://jsonplaceholder.typicode.com/users")

Main {
  if users.error {
    Paragraph(role: "alert") { users.error.message }
  } elif users.data {
    Ul {
      for user in users.data key user.id {
        Li { user.name }
      }
    }
    Button(onClick: users.reload(), disabled: users.loading) { "Reload" }
  } else {
    Paragraph { "Loading..." }
  }
}
```

| Field | |
|---|---|
| `data` | The parsed response, `null` until it arrives. It stays visible while a reload runs |
| `error` | The last failure, or `null` |
| `loading` | `true` while a request runs |
| `reload()` | Loads the same address again |
| `load(url)` | Loads another address, for a search or the next page. A slow older answer never replaces a newer one |

The prerendered page shows the loading state. Start with `query("")` to load nothing until you call `load()`, or pass `{ initial: [] }` for a first value.

### Sending data

`request(url, options)` sends one request and returns the parsed answer. Objects in `body` are sent as JSON:

```sinth
import { request } from "sinth:data"

var str draft = ""
var str problem = ""

async function add() {
  try {
    await request("/api/todos", { method: "POST", body: { text: draft } })
    draft = ""
    problem = ""
  } catch (e) {
    problem = e.message
  }
}
```

A failed request throws an error with `message` (the server's `message` or `error` field when it sends one), `status` (0 when the server could not be reached) and `data`. Options:

| Option | Default | |
|---|---|---|
| `method`, `headers`, `body`, `credentials`, `signal` | as in `fetch` | |
| `timeout` | `15000` | Milliseconds per attempt, `0` for none |
| `retries` | 2 for `GET`, otherwise 0 | Repeats after network errors, timeouts, status 429 and 5xx, waiting longer each time |

`query()` takes the same options. Plain `fetch` in `onMount`, a handler or an `async function` works too; the page updates when the promise settles.

Use `key` when a list is replaced by new objects, so Sinth can reuse the existing elements.

## From your own API

Put server code in [`functions/`](functions.md) and call it by its path. Secrets stay on the server, and the same code runs locally, on Cloudflare and on [your own server](../production/self-hosting.md).

```sinth
import { query, request } from "sinth:data"

var obj todos = query("/api/todos", { initial: [] })
var str draft = ""

async function add() {
  todos.data.push(await request("/api/todos", { method: "POST", body: { text: draft } }))
  draft = ""
}

Main {
  Form(onSubmit.prevent: add()) {
    Input(model: draft)
    Button(type: "submit") { "Add" }
  }
  Ul {
    for todo in todos.data key todo.id {
      Li { todo.text }
    }
  }
}
```

To show changes from other visitors right away, use [live data](live-data.md).

## Sharing loaded data

Data loaded in a [store](../components/stores.md) module is shared by every page and component that imports it, and is kept during client-side navigation between pages.
