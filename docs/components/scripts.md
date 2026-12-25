---
title: Script blocks
description: JavaScript blocks inside Sinth files.
---

# Script blocks

Script blocks contain plain JavaScript that shares the page's (or component's) variables:

```sinth
var num ticks = 0

script {
  const timer = setInterval(() => {
    ticks += 1
    sinthRender()
  }, 1000)

  function formatDate(d) {
    return new Intl.DateTimeFormat("en", { dateStyle: "medium" }).format(d)
  }
}

Paragraph { "Ticks: " + ticks + " · " + formatDate(new Date()) }
```

- Functions and variables declared in a script block can be used from Sinth code.
- Code inside a `script` block is plain JavaScript, so Sinth does not see its assignments. After changing state from a script block (for example in a timer or a third-party callback), call `sinthRender()` (or `sinth.update()`). Sinth code outside script blocks updates the page by itself.
- Values that use a name from a script block, like `formatDate(...)` above, are worked out again at every update, because Sinth cannot know what they depend on. Prefer Sinth functions or a `.ts` file for logic, and keep `script` for code that you paste from somewhere else.
- Script syntax errors are reported with the correct `.sinth` line number (E0500).
- `import` statements belong at the top of the `.sinth` file, not inside component scripts.
