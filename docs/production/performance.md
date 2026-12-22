---
title: Rendering and performance
description: How Sinth renders pages and keeps them fast.
---

# Rendering and performance

- **Prerendering**: every page is rendered to static HTML at build time, so content is visible before any script runs and indexable by search engines.
- **No framework code when none is needed**: if a page has no events, bindings, scripts, watchers or values that can only be known in the browser, it ships no runtime. It only loads the navigation script (2 kB gzipped), or nothing at all with `"router": false`.
- **Instant navigation**: links to other pages are prefetched on hover and swapped in place, without reloading styles and shared code. See [client-side navigation](../getting-started/pages-and-routing.md#client-side-navigation).
- **Small updates**: interactive pages load the runtime (6 kB gzipped in full; only the parts a page uses are bundled, so a simple counter page ships 3.5 kB including the router). After a change, the runtime compares every value shown on the page with the last one and touches only the elements whose value is different. On pages that show thousands of values at once, this comparison is the cost to watch: show long lists in pages. Text, attributes and keyed lists are patched in place; nothing is re-rendered with `innerHTML`.
- **Code splitting**: shared code across pages is split into cached chunks, and `<link rel="modulepreload">` tags are added automatically.
- **Static subtrees**: purely static markup inside interactive pages is created from cached templates.
- **Hashed assets**: files in `dist/_sinth/` have content hashes and are served with long-lived caching headers.

The browser runtime is exposed for interop as `window.sinth` (`sinth.update()`, `sinth.schedule()`) and `window.sinthRender()`.
