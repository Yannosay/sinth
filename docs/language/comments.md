---
title: Comments
description: Line and block comments.
---

# Comments

```sinth
-- line comment
--[
  block comment
  --[ block comments nest ]--
]--
// JavaScript-style line comments also work
/* and block comments */
```

## Accepting a warning

When you have checked a warning and it is fine, say so on the line above it (or at the end of the same line):

```sinth
-- sinth-ignore W0301: Markdown from this repository
Article(html: post.html)
```

The reason after the colon is required; without it the warning stays. Several codes are separated by commas. This way `sinth check --max-warnings 0` can stay strict in CI, and a review shows what was accepted and why. Errors cannot be ignored. `sinth explain W0301` tells you what a code means.
