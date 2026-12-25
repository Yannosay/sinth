---
title: Functions
description: Typed functions, defaults, named arguments and UI functions.
---

# Functions

```sinth
function add(num a, num b) -> num {
  return a + b
}

function greet(str name, str greeting = "Hello") -> str {
  return greeting + ", " + name + "!"
}

async function loadUser(num id) -> obj {
  const res = await fetch("/api/users/" + id)
  return await res.json()
}
```

- Parameters may have types and defaults. Parameter syntax `name: type` also works.
- `-> type` declares the return type; returning the wrong type is an error.
- Calling with missing or too many arguments is a compile error (E0315 / E0314).

### Arguments that are sometimes passed

A function can be called with and without an argument when that parameter is optional. There are two ways:

```sinth
function greet(str name, num count = 1) -> ui {     -- a default: count is 1 when it is left out
  Heading { f"Hi {name} x{count}" }
}

function badge(str name, num? count) -> ui {        -- nullable: count is null when it is left out
  Heading { name }
  if count != null {
    Paragraph { f"{count} new" }
  }
}

greet("Ada")
greet("Ada", 3)
badge("Inbox")
badge("Inbox", 5)
```

Use a default when there is a sensible value, and `num?` when "not given" means something different from any number (`count != null` is only true when it was passed, even for `0`). Optional parameters come after the required ones; named arguments let you skip ahead: `badge(name: "Inbox", count: 5)`. Component parameters work the same way.

- A default value may use other names of the file. It is worked out where the function or component is declared.
- Arguments can be named and given in any order: `greet(greeting: "Hi", name: "Ada")`.
- Function bodies support `var`, `const`, `if`/`elif`/`else`, `for ... in`, `while`, `try`/`catch`/`finally`, `throw`, `return`, `break`, `continue`, single-line `if cond return x`, `delete obj.key`, and functions declared inside the function.

```sinth
var obj filters = { city: "Berlin", open: true }

function clear(str name) {
  function log(str text) { console.log(text) }
  delete filters[name]
  log("removed " + name)
}
```

`delete` updates everything that reads the object.

## Errors

`try`, `catch` and `finally` work like in JavaScript. The caught error is only visible inside its `catch` block; `catch { ... }` without a name is allowed too.

```sinth live
var str status = "Not loaded"

async function load() {
  try {
    const res = await fetch("https://example.invalid/data.json")
    status = "Loaded " + res.status
  } catch (e) {
    status = "Failed: " + e.message
  } finally {
    console.log("request finished")
  }
}

function percent(num value) -> num {
  if value < 0 or value > 1 { throw new RangeError("value must be between 0 and 1") }
  return value * 100
}

Main {
  Button(onClick: load()) { "Load" }
  Paragraph { status + " · " + percent(0.5) + "%" }
}
```

Functions can change page state:

```sinth
function addTodo() {
  if draft.trim() == "" { return }
  todos.push({ text: draft.trim(), done: false })
  draft = ""
}
```

## UI functions

A function returning `ui` renders markup and can be called inside markup:

```sinth
function badge(str label, str tone = "info") -> ui {
  Span(class: "badge " + tone) { label }
}

Main {
  badge("New")
  badge("Sale", tone: "danger")
}
```
