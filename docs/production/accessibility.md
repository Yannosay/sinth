---
title: Accessibility checks
description: Problems Sinth finds in your pages, and what still needs a person.
---

# Accessibility checks

`sinth check` and `sinth build` render every page and look at the resulting HTML. Problems are warnings with the file, the line and a way to fix them:

```
warning[W1503]: Form field without a label
  hint: Put it inside a Label, connect one with for: and id:, or add ariaLabel: "...". A placeholder is not a label
```

| Code | Problem |
|---|---|
| W1501 | Image without `alt` |
| W1502 | Button or link without a name, often one that only holds an icon |
| W1503 | Form field without a label |
| W1504 | `IFrame` without a `title` |
| W1505 | The same `id` twice on a page |
| W1506 | Positive `tabIndex` |
| W1507 | Click handler on an element the keyboard cannot reach |
| W1508 | A heading level is skipped, like `H1` followed by `H3` |
| W1509 | Unknown `aria-` attribute, usually a typo |

Because the checks look at whole pages, they see problems that a check of single files misses: an `id` that two components share, or a heading order that depends on which component comes first. Inside components from `sinth:ui` or npm, problems are reported at the place where your page uses the component.

## In a pipeline

```json
{ "accessibility": "error" }
```

Now `sinth check` and `sinth build` fail on these problems. `false` turns the checks off. `sinth dev` does not run them.

## What the checks cannot see

They look at the page as it is first shown. Content that appears after a click or comes from an API is not checked, and neither are contrast, focus order or whether a text describes its image well. No automatic check proves that a site meets WCAG. Test with a keyboard and a screen reader before you state that it does.
