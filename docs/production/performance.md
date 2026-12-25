---
title: Rendering and performance
description: How Sinth renders pages and keeps them fast.
---

# Rendering and performance

## What a visitor downloads

- **Finished HTML.** Every page is rendered when you build, or on the server for [pages on request](../full-stack/pages-on-request.md), so its content is visible before any script runs and readable for search engines.
- **No framework code when none is needed.** A page without events, bindings, scripts or values that only a browser knows ships no runtime. It loads the navigation script (2 kB gzipped, 2.5 kB with animated page changes), or nothing with `"router": false` and on sites with a single page.
- **Only the parts you use.** The compiler takes the pieces of the runtime that a page needs. A counter is 2.3 kB of script, the whole runtime 10 kB.
- **Shared code once.** Code that several pages use is split into files of its own, loaded early with `modulepreload` and cached for a year. File names contain a checksum, so a new version is always fetched.
- **Large parts later.** [`import lazy`](../language/async-content.md#load-a-component-later) loads a component when it is first shown.

`sinth build` prints the size of every page, and a [budget](../tooling/configuration.md) stops a build whose pages have grown too much.

## What happens on a change

The compiler knows which text, attribute, condition and loop reads which variable. When a variable changes, only those are worked out again and the elements whose value is different are changed. The rest of the page costs nothing, however large it is:

| 1,000 rows, in Chrome | Sinth 5 | Sinth 6 |
|---|---|---|
| Create all rows | 5.6 ms | 4.8 ms |
| Change every tenth row | 0.6 ms | 0.5 ms |
| Select a row | 0.6 ms | 0.3 ms |
| Remove all rows | 6.2 ms | 4.6 ms |
| Change something else on the page | 0.4 ms | below 0.1 ms |
| The same with 10,000 rows | 2.3 ms | below 0.1 ms |

Medians of the script time on one desktop computer. They show the difference between the versions, not what your visitors measure.

- A loop keeps the elements of rows that stay, and moves as few as possible.
- Values that the compiler cannot follow, such as `window.innerWidth` or the fields of an object from an npm package, are read again at every update.
- Assigning a variable several times in one handler gives one update.
- A `$` in front of a call, as in `$report(year)`, [keeps its result](../language/expressions.md#memoized-calls) for the same arguments.

For lists with many thousands of rows, [`VirtualList` and the pages of `Table`](../components/sinth-ui.md#long-lists) create only what is visible.

## Links

Links to other pages are fetched when a visitor points at them, then changed in place without loading styles and shared code again. See [client-side navigation](../getting-started/pages-and-routing.md#client-side-navigation).

## From your own scripts

`window.sinth.update()` updates the page after foreign code has changed something, and `window.sinth.schedule()` does it once, soon, however often you call it. Both exist on pages with interactive code.
