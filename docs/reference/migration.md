---
title: From Sinth 5 to 6
description: Update a project, what is new, and the few things to look at.
---

# From Sinth 5 to 6

The syntax is the same. Most projects update without changing a line.

## Update

```bash
npm install -D @yannosay/sinth@6
npx sinth check
npx sinth upgrade
```

`sinth upgrade` lists what it would change, such as the old type `int`, and what the new [edition](stability.md#editions) does. `sinth upgrade --write` applies it. Until then your site keeps the defaults of Sinth 5.

You need Node.js 20.19 or newer.

## Things to look at

| | |
|---|---|
| Variables in a loop | A declaration inside `for` belongs to its row now. If code outside of the loop read it, declare it outside |
| Default values | The default of a component parameter is worked out where the component is declared, so it no longer sees variables of the page that uses it |
| New warnings | W0403 finds default values of the wrong type, W0402 a `match` that misses a value of its type |
| Browsers | The standard [`target`](../tooling/configuration.md) moved from Chrome and Edge 90 to 91. Firefox 90 and Safari 15 stay |
| Sites with one page | They load no navigation script any more, and `window.sinth` exists only when the page is interactive |
| `sinth:ui` and `sinth:data` | Helpers that were never documented, such as `compareCells` and `toasts`, are private now |
| Style values | Two `style` blocks with changing values in one page or component overwrote each other. Now each has its own, so a workaround may be superfluous |

## What is new

**In the language**

- [Your own types](../language/variables.md#your-own-types): `type Status = "open" | "paid"` and types for objects, checked everywhere
- [`await` and `try` in markup](../language/async-content.md) for loading, errors and trying again, and `import lazy`
- [`match`](../language/expressions.md#match) with a check that every value is handled
- [Transitions](../language/transitions.md) for content, lists and pages
- [`provide` and `inject`](../components/context.md) and `Portal`
- [Slots that give values](../components/slots.md#give-values-to-the-content) to the content
- `private` for names that stay in their file
- [Programs](../programs/running.md) and [tests](../programs/testing.md) in Sinth, without a website

**Around it**

- [`import fetch`](../full-stack/data-fetching.md#from-an-address) loads data while building, with saved answers for repeatable builds
- [Typed API routes](../full-stack/api-routes.md) with checked input, clear errors, CORS and OpenAPI
- 14 new components in [`sinth:ui`](../components/sinth-ui.md), among them a date field, a combobox, a command menu, file uploads and long lists
- A new [command line](../tooling/cli.md) with a formatter, a check-up, error explanations and a language server for every editor

**Under the hood**

- An update touches only what depends on the changed variable, instead of comparing every value on the page
- Every part of the runtime is optional. A site with a single page no longer loads the navigation script, so a page with a counter went from 3.7 to 2.3 kB of script. On sites with several pages, an interactive page has 0.5 to 1.5 kB more than before, which is what precise updates cost
- Checking a site with 300 pages takes about a third less time
- The same project gives the same files on every computer

The [changelog](https://github.com/Yannosay/sinth/blob/main/CHANGELOG.md) has all of it.
