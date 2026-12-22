---
title: Live data
description: Push updates from the server to every open page with channels and server-sent events.
---

# Live data

A page can show changes the moment they happen on the server: a new order, a chat message, a build that finished. A server route sends the updates, and `live()` receives them. The connection is plain HTTP (server-sent events), so it passes through proxies and load balancers and needs no extra service.

## A shared counter

```ts
// functions/api/count.ts
import { channel } from "@yannosay/sinth/server";

let count = 0;
const updates = channel<number>("count");

export const onRequestGet = ({ request }) => updates.stream(request, { initial: () => count });

export const onRequestPost = () => {
  updates.publish(++count);
  return new Response(null, { status: 204 });
};
```

```sinth
import { live, request } from "sinth:data"

var num count = 0
var str status = "closed"

onMount { return live("/api/count", (value) => { count = value }, (next) => { status = next }) }

Main {
  Paragraph { "Count: " + count }
  if status == "closed" { Paragraph(role: "status") { "Reconnecting" } }
  Button(onClick: request("/api/count", { method: "POST" })) { "Add one" }
}
```

Open the page twice and press the button: both windows update.

## On the server

Import these from `@yannosay/sinth/server` in any file in `functions/`:

| Function | |
|---|---|
| `channel(name)` | A named channel. Every route that asks for the same name gets the same channel |
| `channel.publish(data)` | Sends `data` (anything JSON can hold) to every listener |
| `channel.stream(request, { initial })` | The response for one page. `initial`, a value or a function, is sent first, so a page that opens later starts with the current data |
| `channel.subscribe(listener)` | Listens on the server. Returns a function that stops |
| `channel.size` | The number of listeners |
| `live(request, read, { interval })` | Calls `read` every `interval` milliseconds (2000 by default) and sends the result when it changed |
| `eventStream(request, start)` | The building block: `start(send, signal)` sends whatever it wants. A function it returns runs when the page leaves |

Protect a stream like any other route: check the session in the handler or in `_middleware.ts` before returning it.

## In the page

`live(url, onData, onStatus)` from `sinth:data` calls `onData` with each message and reconnects on its own. `onStatus` is optional and gets `"open"` or `"closed"`. It returns a function that closes the connection, so `onMount { return live(...) }` cleans up after itself.

## One server or many

A channel lives in the memory of one process. That fits a [self-hosted](../production/self-hosting.md) app with one instance. With several instances, and on Cloudflare, where requests do not share memory, a message only reaches the pages connected to the same process. Use one of these instead:

- `live(request, read)`, which reads from your database or API and needs no shared memory.
- A broker you already run, such as Redis or Postgres `NOTIFY`: subscribe to it in each instance and call `publish()` there.
