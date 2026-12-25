---
title: Waiting and errors
description: Show content while data loads, handle errors in markup, and load parts of a page later.
---

# Waiting and errors

## Wait for a result

`await` in markup shows one thing while a promise runs and another when the result is there:

```sinth
async function loadOrders(num page) -> any {
  const res = await fetch("/api/orders?page=" + page)
  if not res.ok { throw new Error("The orders could not be loaded") }
  return await res.json()
}

var num page = 1

Main {
  await loadOrders(page) {
    Paragraph { "Loading..." }
  } then orders {
    for order in orders key order.id { Paragraph { order.name } }
    Button(onClick: page += 1) { "Next page" }
  } catch err, retry {
    Paragraph(role: "alert") { err.message }
    Button(onClick: retry()) { "Try again" }
  }
}
```

- The expression runs again when a variable in it changes, here `page`. Other changes on the page do not start it again.
- When answers arrive in the wrong order, only the one for the latest call is shown.
- The first block and `catch` are optional. Without `catch`, the error goes to the next `try` around it.
- `retry` is a function that starts the expression again. The name is up to you, and you can leave it out.
- The prerendered page contains the first block. Load data [at build time](../full-stack/data-fetching.md) or [on the server](../full-stack/pages-on-request.md) when it should be part of the HTML.

For data that several parts of a page use or change, [`query()`](../full-stack/data-fetching.md#in-the-browser) keeps it in a variable.

## Catch errors

`try` in markup keeps an error in one part from taking the rest of the page with it:

```sinth
function parse(str text) -> any { return JSON.parse(text) }

var str text = "{ \"name\": \"Ada\" }"

Main {
  Textarea(model: text, ariaLabel: "JSON")
  try {
    Paragraph { parse(text).name }
  } catch err, retry {
    Paragraph(role: "alert") { "This is not valid JSON: " + err.message }
    Button(onClick: retry()) { "Try again" }
  }
}
```

It catches what happens when the content is created and when it changes later, also inside the components in it. The failed content is removed, including its timers and listeners, and `catch` takes its place until `retry()` is called. An error inside `catch` reaches the next `try` above.

Errors in event handlers and timers are not part of the content. Handle them with [`try` in the function](functions.md#errors).

## Load a component later

`import lazy` puts a component into a file of its own, which the browser loads when the component is first shown:

```sinth
import lazy { Chart } from "../components/Chart.sinth"

var bool open = false

Main {
  Button(onClick: open = true) { "Show the chart" }
  if open { Chart(points: [1, 2, 3]) }
}
```

Use it for large parts that many visitors never open. The styles load with the page, so nothing jumps. If the file cannot be loaded, the error goes to the `try` around the component.
