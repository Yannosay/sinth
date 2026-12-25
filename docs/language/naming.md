---
title: Naming conventions
description: The official naming conventions for Sinth projects.
---

# Naming conventions

These are the official conventions. The compiler accepts more than this; following them keeps projects consistent, reads well in reviews, and matches what `sinth create`, `sinth:ui` and the Sinth skill for AI agents produce.

## Summary

| What | Convention | Example |
|---|---|---|
| Pages | kebab-case files; the path is the URL | `pages/order-history.sinth` → `/order-history` |
| Dynamic routes | the parameter in brackets | `pages/blog/[slug].sinth` |
| Components | PascalCase, one per file, file named like the component | `components/ProductCard.sinth` with `component ProductCard` |
| Variables and functions | camelCase | `cartTotal`, `formatPrice()` |
| Booleans | a question: `is`, `has`, `can`, `show` | `isOpen`, `hasAccess`, `showDetails` |
| Event parameters | `on` + PascalCase, type `fn` | `component Row(fn onSelect)` |
| Two-way parameters | the noun they bind | `bind value`, `bind open`, `bind selected` |
| Lists | plural nouns | `orders`, `selectedIds` |
| CSS classes | kebab-case | `.order-row`, `.is-active` |
| Custom properties | kebab-case | `--brand-color` |
| Environment variables | SCREAMING_SNAKE_CASE, `PUBLIC_` for pages | `PUBLIC_API_URL`, `STRIPE_SECRET` |
| Types | PascalCase, singular | `type Order { ... }`, `type Status = "open" \| "paid"` |
| Tests | the file they test, ending in `.test.sinth` | `lib/format-money.test.sinth` |
| Server routes | kebab-case paths in `functions/` | `functions/api/order-items/[id].ts` |
| Modules of functions | kebab-case files | `lib/format-money.sinth` |

## Names in code

A name starts with a letter, `_` or `$` and continues with letters, digits, `_` and `$`. It cannot be a JavaScript keyword or `and`, `or`, `not`, and cannot start with `$$`.

**camelCase is the convention.** It is what JavaScript libraries, `sinth:ui` and browser APIs use, so code that mixes them reads the same everywhere.

**Hyphenated names are also valid** when they are declared that way:

```sinth
var str user-name = "Ada"
function format-price(num amount-in-cents) -> str { return (amount-in-cents / 100).toFixed(2) + " €" }

Main { Paragraph { user-name + ": " + format-price(1999) } }
```

A hyphen joins a name only where that exact name is declared in the file (or imported into it). Everywhere else `-` is minus, so `total-discount` means `total - discount` unless a `total-discount` is declared. Write minus with spaces (`total - discount`) and the two never look alike. Pick one style per project; camelCase is the default for shared libraries.

## Components

- PascalCase, a noun for what it shows: `OrderTable`, `UserAvatar`, `CheckoutForm`.
- One exported component per file, in `components/`, named like the component. Small helper components used only by that file can live next to it.
- Do not name a component after a built-in element (`Button`, `Table`, `Form`) unless it is meant to replace that element across the file, as `sinth:ui` does. Write `Html.Button` when you need the native element in that file.
- Parameters: camelCase nouns (`title`, `items`, `pageSize`), booleans as questions (`isLoading`), events as `onSomething` (`onClose`, `onSave`).

## Pages and routes

- File and folder names are the URL, so they are lowercase kebab-case: `pages/pricing.sinth`, `pages/docs/getting-started.sinth`.
- `index.sinth` is the folder's own page, `404.sinth` the not-found page.
- Files and folders starting with `_` are not pages (`pages/_layout-parts.sinth`).

## Styles

- Classes in `style` blocks are kebab-case: `.order-row`, `.price-tag`. Styles in a component are scoped to it, so short names are fine.
- State classes read as conditions: `.is-active`, `.has-error`.
- The `ui-` class prefix and the `--ui-` custom properties belong to `sinth:ui`. Theme through the `--ui-*` tokens; do not reuse the prefix for your own classes.

## Reserved

| Reserved | For |
|---|---|
| Names starting with `$$` | The Sinth runtime |
| `Html.` before a name | The built-in element of that name |
| `sinth:` imports | Built-in libraries (`sinth:ui`, `sinth:data`, `sinth:env`, `sinth:desktop`, `sinth:system`, `sinth:test`) |
| `PUBLIC_` environment variables | Values that may reach the browser |
| `ui-` classes, `--ui-` properties | `sinth:ui` |
| `_sinth/`, `.sinth/` | Build output and caches |
| `fetched/`, `sinth.lock.json` | Data that `sinth fetch` saved |
