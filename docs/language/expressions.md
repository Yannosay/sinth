---
title: Expressions
description: Operators, strings, collections and function calls.
---

# Expressions

Sinth expressions are a safe subset of JavaScript with a few additions.

| Category | Operators |
|---|---|
| Arithmetic | `+ - * / % **` |
| Comparison | `== != < > <= >=` (always strict: `==` compiles to `===`; `===` and `!==` are accepted and mean the same) |
| Logic | `and`, `or`, `not` (also `&&`, `\|\|`, `!`) |
| Nullish | `??`, optional chaining `a?.b`, `a?.[0]`, `f?.()` |
| Conditional | `cond ? a : b` |
| Assignment | `= += -= *= /= %= **= ??= &&= \|\|=`, `x++`, `++x` |
| Other | `typeof`, `await`, `new Date()`, spread `...xs` |

Precedence follows mathematics and JavaScript: `2 + 3 * 4` is `14`, `(2 + 3) * 4` is `20`.

## Strings

```sinth
"double"
'single'
"escapes: \n \t \u{1F600}"
f"Hello {name}, you have {items.length} items"
`template ${name} literal`
```

`f"..."` strings interpolate any expression in `{...}`. Escape literal braces as `\{` and `\}`.

## Collections

```sinth
[1, 2, 3]
{ name: "Ada", "data-id": 7, [key]: value, ...other }
{ name }                    -- shorthand for { name: name }
```

Objects and arrays may also be separated by newlines instead of commas.

## Calling functions

Everything from JavaScript's standard library is available: `Math.max(a, b)`, `JSON.stringify(x)`, `items.filter((t) => t.done)`, `Date.now()`, `fetch(url)`, `localStorage`, `Intl.NumberFormat`, and so on.

Arrow functions:

```sinth
(x) => x * 2
(a, b) => { return a + b }
async (url) => await fetch(url)
(num x) -> num { return x * 2 }     -- typed form
```

`range()` is built in:

```sinth
range(5)          -- [0, 1, 2, 3, 4]
range(1, 6)       -- [1, 2, 3, 4, 5]
range(10, 0, -2)  -- [10, 8, 6, 4, 2]
```

## Replacing text and patterns

For fixed text, `replaceAll` changes every occurrence and `replace` only the first. Because forgetting that is a classic bug, `sinth check` warns (W0202) when `replace` is given plain text:

```sinth
"2026-11-29".replaceAll("-", "/")    -- "2026/11/29"
"a-b-c".replace("-", "+")            -- "a+b-c", with warning W0202
```

Patterns match text by shape. Write them between slashes; flags after the closing slash change how they match:

```sinth
var str phone = "+49 (0)30 1234-567"

phone.replace(/[^0-9+]/g, "")                 -- "+490301234567": everything but digits and + removed
const plausible = /^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i.test(email)
"one, two;three".split(/[,;]\s*/)             -- ["one", "two", "three"]
title.match(/\d+/)?.[0]                       -- the first number in the title, or undefined
```

| Flag | Meaning |
|---|---|
| `g` | every match (for `replace`, `matchAll`) |
| `i` | ignore upper and lower case |
| `m` | `^` and `$` match at every line |
| `s` | `.` also matches line breaks |
| `u`, `v` | full Unicode |

Patterns are checked when the page compiles: a broken pattern like `/[a-/` is error E0003 with the reason, not a crash in the browser. A `/` starts a pattern wherever a value is expected (after `(`, `,`, `=`, an operator, `return`, `not` and so on); after a value it divides, so `total / count` is division.

## match

`match` picks a result by comparing a value against arms, top to bottom. It replaces chains of `if` and `? :`:

```sinth
var str status = "pending"

Paragraph {
  match status {
    "paid" => "Paid"
    "open", "pending" => "Waiting for payment"
    else => "Unknown"
  }
}
```

An arm lists one or more values (compared with `==`), `if` and a condition, or `else` for everything left. Without a value, every arm is a condition:

```sinth
Badge {
  match {
    if stock == 0 => "Sold out"
    if stock < 5 => f"Only {stock} left"
    else => "In stock"
  }
}
```

The same `match` works in markup, where arms render elements, and in functions and handlers, where arms run statements:

```sinth
match tab {
  "profile" => ProfileForm()
  "billing" => BillingForm()
  else => Paragraph { "Choose a section" }
}

function priority(str level) -> num {
  match level {
    "high" => return 3
    "medium" => return 2
    else => return 1
  }
}
```

Short text arms can share a line: `match s { "a" => "A"  "b" => "B" }`. A match without `else` gives `undefined` (renders nothing) when no arm applies. The value is evaluated once, even when it is a function call. When it has a [type](variables.md#your-own-types) with fixed texts and an arm is missing, `sinth check` names the missing ones (W0402).

## Memoized calls

Prefix a call with `$` to cache its result for the same arguments:

```sinth
Paragraph { "fib(30) = " + $fib(30) }
```
