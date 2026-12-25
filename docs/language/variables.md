---
title: Variables and types
description: State, constants, computed values and types.
---

# Variables and types

```sinth
var str name = "Sinth"
var num count = 0
var bool open = false
var str[] tags = ["web", "ui"]
var num[] scores = [1, 2, 3]
var obj user = { name: "Ada", age: 36 }
var obj[] todos = [{ text: "Write docs", done: false }]
var str? nickname          -- nullable, starts as null
var any data = null
```

Types: `str`, `num`, `bool`, `obj`, `any`, plus `[]` for arrays and `?` for nullable. `ui`, `void` and `fn` are used in function signatures. `int` is the old name of `num` and still works.

The type can be omitted when there is an initial value:

```sinth
var count = 0          -- inferred as num
var name: str = "x"    -- colon syntax also works
```

Uninitialized variables get a default: `""` for `str`, `0` for `num`, `false` for `bool`, `[]` for arrays, `null` for everything else.

## Kinds of declarations

```sinth
var num count = 0                          -- reactive state
const str API = "https://api.example.com"  -- cannot be reassigned
computed num double = count * 2            -- recalculated from other values
persist var str theme = "dark"             -- saved in localStorage
```

- **`var`**: assigning to it updates every place in the UI that uses it. This works wherever the assignment happens in Sinth code: event handlers, functions, timers, promise callbacks and watchers. In-place changes such as `items.push(x)` or `user.name = "Ada"` count too.
- **`const`**: assigning to it is a compile error.
- **`computed`**: an expression that stays up to date. It cannot be assigned.
- **`persist var`**: survives reloads (stored in `localStorage` under `sinth:<file>:<name>`) and stays the same in every open tab. It works in pages, components and stores.
- **`private`** in front of a declaration, a function or a component keeps it inside the file: `private const LIMIT = 20`. Other files that import it get an error (E0602), so you can change it freely.

Changes to variables always reach the page. Values that belong to the browser or to foreign code, such as `document.title` or a field of a map library, are read again at every update. When only such a value changes, outside of a Sinth event handler, call `sinth.update()`.

## Type checking

The compiler catches clear mistakes:

```sinth
var num count = "zero"        -- error E0403: cannot assign str to num
count = "1"                    -- error E0403
if count == "1" { ... }        -- error E0401: cannot compare num and str
count += "1"                   -- error E0400
```

Unknown names are errors with suggestions:

```
error[E0302]: Unknown name 'cuont'
  --> pages/index.sinth:12:20
> 12 |   Paragraph { "Count: " + cuont }
     |                           ^^^^^
  hint: Did you mean 'count'?
```

## Your own types

`type` gives a name to a set of allowed texts or to the shape of an object:

```sinth
type Status = "open" | "paid" | "void"

type Order {
  num id
  str customer
  Status status
  str? note
  num[] amounts
}

var Order[] orders = [{ id: 1, customer: "Ada", status: "paid", amounts: [20, 5] }]

function isOpen(Order order) -> bool {
  return order.status == "open"
}

Main {
  for order in orders { Paragraph { order.customer + ": " + (isOpen(order) ? "open" : order.status) } }
}
```

The compiler then finds misspelled fields (E0405), missing ones (E0406) and texts that are not in the set (E0404), in functions, components, loops and [imported data](../full-stack/data-fetching.md#check-the-data). Fields with `?` may be left out. Import a type like any other name: `import { Order } from "../lib/orders.sinth"`.

Types exist only while Sinth compiles. They add nothing to the page and do not check data that arrives in the browser; for the input of your API there are [rules](../full-stack/api-routes.md).

## Destructuring

Take several values out of an object or a list in one declaration:

```sinth
const obj order = { id: 7, customer: { name: "Ada" }, items: [] }

const { id, customer: buyer, total = 0 } = order    -- id, buyer (renamed), total (0 when missing)
var [first, second, ...rest] = [1, 2, 3, 4]          -- rest is [3, 4]
```

Each name becomes its own variable, with the same rules as a single declaration: `var` names are state, `const` names never change. A missing property gives the default after `=`, or `undefined`. Leave a gap in a list pattern to skip an item: `[first, , third]`.

The same patterns work as parameters of functions, also with a type or a default value:

```sinth
type Order { num id  str customer  num total  str? currency }

const Order[] orders = [{ id: 7, customer: "Ada", total: 40 }]
const labels = orders.map(({ id, customer }) => f"No. {id}: {customer}")

function price({ total, currency = "€" }: Order) -> str {
  return total.toFixed(2) + " " + currency
}
```

A component takes its values by name, so list its parameters one by one.

## Names

Names follow the [naming conventions](./naming.md): camelCase by default, and hyphenated names such as `user-name` work where they are declared that way. JavaScript keywords (`class`, `new`, `default`, ...) and Sinth operators (`and`, `or`, `not`) cannot be used as names. Names starting with `$$` are reserved for the runtime.
