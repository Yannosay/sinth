---
title: Conditionals
description: if, else and rendering options.
---

# Conditionals

```sinth
if loggedIn {
  Paragraph { "Welcome back, " + user.name }
} elif loading {
  Paragraph { "Loading..." }
} else {
  Button(onClick: login()) { "Log in" }
}
```

Parentheses around the condition are optional. `else if` and `elif` are equivalent. Only the active branch exists in the DOM.

To choose between several values of one thing, `match` reads better than a chain of `elif` (see [match](./expressions.md#match)):

```sinth
match view {
  "grid" => ProductGrid(items: products)
  "list" => ProductList(items: products)
  else => EmptyState(title: "Pick a view")
}
```

Modifiers go between the condition and the block:

```sinth
if open transition { Help }               -- appears and leaves with a short move, ease and blur
if open transition(fade, 200) { Help }    -- another effect, in 200 ms
if open persist { Settings }              -- stays alive while hidden (state, scroll, focus)
if visible delay(300) { Toast }           -- removed 300 ms later
```

[Transitions](transitions.md) lists the effects and shows how to use your own CSS.

Inline conditionals: `Paragraph { done ? "Done" : "Pending" }`.
