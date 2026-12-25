---
title: Lifecycle and watchers
description: onMount, onDestroy and watch.
---

# Lifecycle and watchers

```sinth
onMount {
  const res = await fetch("/api/posts")
  posts = await res.json()
  loading = false
}

onDestroy {
  clearInterval(timer)
}

watch query {
  results = search(value)          -- `value` is the new value, `previous` the old one
}
```

These work at page level and inside components.

- `onMount` runs once after the page or component is in the DOM. A function that it returns runs when the page or component is removed, like `onDestroy`.
- `watch` runs whenever the expression's value changes. Arrays and objects are compared by content.
- To follow several values with one block, put them in a list: `watch [query, page] { load() }`. It runs once when several of them change together.
- For a value that follows from others, use [`computed`](../language/variables.md) instead of `watch`. To show data that has to load first, use [`await`](../language/async-content.md) in the markup.

## What updates the page

Every assignment to a variable in Sinth code updates what shows it, in event handlers, timers, promises and callbacks alike. Several assignments in a row give one update.

Sinth cannot see changes made by other code, such as a `script` block or an npm package that keeps your object. Call `sinth.update()` after them.
