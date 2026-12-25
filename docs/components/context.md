---
title: Values for everything inside
description: Provide a value to all components below, and show content in another place of the page.
---

# Values for everything inside

## provide and inject

A theme, the signed-in user or a form are needed in many components. `provide` offers a value to every component inside, however deep, and `inject` takes it. The components in between do not have to pass it along.

```sinth
-- components/UserBadge.sinth
component UserBadge() {
  inject user
  Span(class: "badge") { user.name }
}
```

```sinth
-- pages/index.sinth
import { UserBadge } from "../components/UserBadge.sinth"

var obj user = { name: "Ada" }
provide user = user

Main {
  UserBadge()
  Button(onClick: user.name = "Grace") { "Rename" }
}
```

- The value stays live: when it changes, everything that shows it changes too.
- Give a type and a default when the value may be missing: `inject str theme = "light"`. Without a default, a missing value is an error that names it. `inject str? theme` is `null` instead.
- To let components change something, provide a function: `provide logOut = () => { user = null }`.
- A component can provide values as well. They reach its own content and what is passed into its [slots](slots.md), and win over values of the same name from further out.

Values that the whole site shares, such as a shopping cart, belong in a [store](stores.md).

## Content in another place

`Portal` shows its content at the end of `<body>`, or in the element that `to` names. Dialogs and menus use it, so that no surrounding element cuts them off:

```sinth
var bool open = false

Main {
  Button(onClick: open = true) { "Help" }
  if open {
    Portal {
      Div(class: "help", role: "dialog", ariaLabel: "Help") {
        Paragraph { "How can we help?" }
        Button(onClick: open = false) { "Close" }
      }
    }
  }
}
```

The content keeps the variables, styles and provided values of the place where it is written. It leaves together with the part of the page around `Portal`. Prerendered HTML does not contain it. [`Modal`, `Drawer` and `Popover`](sinth-ui.md#overlays-and-disclosure) of `sinth:ui` bring focus handling and keyboard control along.
