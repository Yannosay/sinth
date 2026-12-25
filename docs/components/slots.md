---
title: Slots
description: Passing content into components, and values back to it.
---

# Slots

```sinth
component Panel(str title) {
  Section(class: "panel") {
    Header { $slot(name: "header") { Strong { title } } }
    $slot
    Footer { $slot(name: "footer", fallback: "No footer") }
  }
}

Panel(title: "Settings") {
  Paragraph { "This goes to $slot" }
  slot(name: "footer") {
    Button { "Save" }
  }
}
```

- `$slot` shows the content that the caller puts between the braces.
- `$slot(name: "x")` shows the part that the caller puts into `slot(name: "x") { ... }`.
- What to show without content stands in braces after `$slot`, or in `fallback:`.
- `if $slot { ... }` and `if $slot(name: "footer") { ... }` show something only when the caller filled that slot, such as a frame around it.
- The content uses the variables and styles of the caller.

## Give values to the content

A list, a table or a search field knows its entries, but the page decides how they look. Put values into `$slot`, and the caller takes them with `with`:

```sinth
-- components/Results.sinth
component Results(any[] items) {
  Ul {
    for item, i in items key item.id {
      Li { $slot(item: item, position: i + 1) { item.name } }
    }
  }
}
```

```sinth
-- pages/index.sinth
import { Results } from "../components/Results.sinth"

const people = [{ id: 1, name: "Ada", role: "Author" }, { id: 2, name: "Grace", role: "Editor" }]

Main {
  Results(items: people) with item, position {
    Strong { f"{position}. {item.name}" }
    " " + item.role
  }
}
```

- Take only the values you need, in any order. `with item as person` gives one another name.
- Named slots work the same way: `slot(name: "row") with item { ... }`.
- The values stay live. A function can be a value too, for example to select a row.
- A name that the component does not give is an error (E0317), with a suggestion.
