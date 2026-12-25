# Sinth language reference (condensed)

Complete docs: https://sinth.yannosay.com/llms-full.txt

## Declarations

```sinth
var num count = 0                 -- reactive state; assigning updates the UI
const str API = "/api"            -- cannot be reassigned
computed num double = count * 2   -- derived, read-only
persist var str theme = "dark"    -- saved in localStorage
var str? nickname                 -- nullable, starts as null
```

Types: `str`, `num`, `bool`, `obj`, `any`, arrays with `[]` (`str[]`, `obj[]`), nullable with `?`. The type may be omitted when there is an initial value.

Own types: `type Status = "open" | "paid"` and `type Order { num id  Status status  str? note  num[] amounts }`. Misspelled or missing fields and unknown texts are errors. Import them like values. `private` before a declaration keeps it inside the file.

Destructuring: `const { id, customer: buyer, total = 0 } = order`, `var [first, , third, ...rest] = list`. Names are camelCase by convention; hyphenated names (`var str user-name`) work where declared, and elsewhere `-` is minus. Conventions: https://sinth.yannosay.com/docs/language/naming

## Expressions

JavaScript expressions with `and`/`or`/`not`, strict `==` (`===` means the same), `f"Hello {name}"` strings, `range(1, 6)`, arrow functions `(x) => x * 2`, and everything in the JS standard library (`fetch`, `Math`, `JSON`, `Intl`, array methods). `$fn(x)` memoizes a call.

Patterns go between slashes and are checked at compile time (E0003): `s.replace(/\s+/g, " ")`, `/^\d{5}$/.test(zip)`, `text.split(/[,;]\s*/)`. For plain text use `replaceAll("a", "b")`; `replace("a", "b")` changes only the first and warns (W0202).

`match` chooses by value or condition, as a value, in functions and in markup:

```sinth
Paragraph { match status { "paid" => "Paid"  "open", "late" => "Due"  else => "?" } }
Badge { match { if stock == 0 => "Sold out"  if stock < 5 => "Few left"  else => "In stock" } }
match tab {
  "profile" => ProfileForm()
  else => Paragraph { "Pick a tab" }
}
```

Not in Sinth: `let` (use `var`/`const`), `switch` (use `match`), `for (...;...;...)` and `for...of` (use `for x in list`, `for i in range(0, n)`), classes, JSX.

## Functions

```sinth
function greet(str name, str greeting = "Hello") -> str {
  return greeting + ", " + name + "!"
}

async function load() {
  try {
    items = await request("/api/items")
  } catch (e) {
    error = e.message
  }
}
```

`request` comes from `import { request, query } from "sinth:data"`; it throws on error statuses. To load data for a page, prefer `var obj items = query("/api/items")`. Functions can be declared inside functions, and `delete obj.key` updates the page.

Calls are checked: missing or extra arguments are compile errors. Named arguments work: `greet(name: "Ada")`. For an argument that is sometimes passed, give the parameter a default (`num count = 1`) or make it nullable (`num? count`, which is `null` when left out; test it with `count != null`).

## Markup

```sinth
Main {
  Heading(level: 1) { "Welcome" }
  Paragraph(class: "lead") { "Hello, " + name }
  Link(href: "/about") { "About" }
  Img(src: "/logo.png", alt: "Logo")
}
```

Attributes: `class` accepts a string, a list or `{ active: on }`; `style` a string or object; CSS properties can be attributes (`color: "gray"`). Special: `model`/`bind`, `ref: el`, `show: cond`, `hide: cond`, `html: trusted`, `key`.

## Events

`onClick: count += 1`, `onClick: save()`, `onClick: (e) => log(e)`, `onInput: q = e.target.value`, several statements in a block: `onClick: { count += 1; save() }`. Modifiers: `.prevent .stop .once .self .passive .capture`, keys `.enter .esc .space .tab .up .down .left .right .delete`, system keys `.ctrl .shift .alt .meta`.

## Conditionals and loops

```sinth
if loggedIn { Paragraph { "Hi" } } elif loading { Spinner() } else { LoginButton() }
if open persist { Settings() }            -- keep state while hidden
if visible transition { Toast() }         -- move, ease and blur; also transition(fade | blur | scale | slide, ms)
if visible transition("pop") { Toast() }  -- own CSS: classes pop-enter / pop-leave

for item, i in items key item.id { Li { (i + 1) + ". " + item.name } }
for item in items if item.visible { Card(title: item.title) } else { Paragraph { "Nothing here." } }
for n in range(1, 11) { Span { n } }
for value, i, key in settings { Dt { key } Dd { value } }
```

Use `key` when list items are replaced by new objects (for example after a fetch). `transition` goes before the braces: `for item in items key item.id transition(slide) { ... }`. Declarations inside a loop belong to the row: `const total = item.price * item.amount`.

## Waiting and errors

```sinth
await loadOrders(page) {
  Paragraph { "Loading..." }
} then orders {
  for order in orders key order.id { Paragraph { order.name } }
} catch err, retry {
  Paragraph(role: "alert") { err.message }
  Button(onClick: retry()) { "Try again" }
}

try { Chart(points: points) } catch err { Paragraph { "The chart failed: " + err.message } }
```

The expression runs again when a variable in it changes, and only the latest answer is shown. The first block and `catch` are optional. `import lazy { Chart } from "./Chart.sinth"` loads a component when it is first shown.

## Forms

```sinth
Input(model: name)
Input(type: "number", model: age)
Textarea(model: bio)
Checkbox(model: agree)
Checkbox(value: "cheese", model: toppings)   -- str[] of checked values
Radio(name: "plan", value: "pro", model: plan)
Select(model: plan) { Option(value: "free") { "Free" } Option(value: "pro") { "Pro" } }
```

## Components

```sinth
-- components/Card.sinth
component Card(str title, str? subtitle, str accent = "#7c3aed") {
  Article(class: "card") {
    Heading(level: 3) { title }
    if subtitle { Paragraph { subtitle } }
    $slot
  }
  style {
    .card { borderLeft: "4px solid " + accent; padding: "1rem" }
  }
}

component Toggle(bind checked, str label = "") {   -- bind: writes back to the caller
  Label { Checkbox(model: checked) " " + label }
}
```

Use: `Card(title: "Hello") { Paragraph { "Body" } }`, `Toggle(checked: dark, label: "Dark")`. Parameters are read-only inside the component; copy into a `var` for local state. Named slots: `$slot(name: "footer")` in the component (fallback in braces after it, or `fallback: "..."`), `slot(name: "footer") { ... }` at the call site. `if $slot(name: "footer") { ... }` renders only when that slot was filled.

Slots can give values: `$slot(item: item, index: i)` in the component, `List(items: rows) with item, index { ... }` at the call site (`with item as person` renames), and `slot(name: "row") with item { ... }` for named ones.

`provide name = value` in a page or component offers a live value to everything inside; `inject name` in a component takes it (`inject str theme = "light"` with a type and default). `Portal { ... }` shows its content at the end of `<body>`, `Portal(to: "#id")` in another element.

## Lifecycle and watchers

```sinth
onMount {
  const id = setInterval(() => { seconds += 1 }, 1000)
  return () => clearInterval(id)        -- runs when the component is removed
}
onDestroy { console.log("gone") }
watch query { results = search(value) } -- `value` and `previous`
```

## Shared state (stores)

Top-level `var`s and functions in a module file are shared by everything that imports them:

```sinth
-- stores/cart.sinth
var obj[] items = []
computed num count = items.length
function add(obj product) { items.push(product) }
```

## Imports

```sinth
import { Card } from "../components/Card.sinth"
import Card from "/components/Card.sinth"     -- "/" = the source folder (project root or app/)
import { Button, Modal } from "sinth:ui"       -- built-in component library (see ui.md)
import * as UI from "sinth:ui"                 -- the same as UI.Button, UI.Modal (capital letter; only used ones are built)
import { PUBLIC_API_URL } from "sinth:env"     -- PUBLIC_ variables from .env, inlined at build
import confetti from "canvas-confetti"         -- npm packages are bundled
import data from "./data.json"                 -- inlined at build time
import posts from "./posts.ts?build"           -- default export (data or async function) run at build time: Markdown, CMS, database
import text from "./notes.txt?raw"             -- file as text
import Rate[] rates from "./rates.json"        -- checked against the type while building
import "./styles/reset.css"
import font "Inter:400,600"                     -- Google Fonts
extern Chart                                   -- a global from an external script
```

## Styles

```sinth
style {
  main { maxWidth: "960px"; margin: "0 auto" }
  .card {
    padding: "1rem"
    onHover { transform: "translateY(-2px)" }
    .title { fontWeight: 700 }
  }
  media(maxWidth: "640px") { main { padding: "1rem" } }
  dark { body { background: "#0a0a0b" } }
  .box { background: "hsl(" + hue + ", 80%, 60%)" }   -- reactive values work
}
```

## Metadata

`title`, `descr`, `favicon`, `lang`, `canonical`, `ogImage`, `themeColor`, `robots`, `jsonLd`, ... as `key = value` at the top of a page. Evaluated at build time.

## Routing

Every `.sinth` file in `pages/` is a page: `pages/about.sinth` is `/about`, `pages/blog/index.sinth` is `/blog`, `pages/404.sinth` is the 404 page. Files and folders starting with `_` are not pages. Dynamic routes use brackets and list their values:

```sinth
-- pages/blog/[slug].sinth
import posts from "../../content/posts.json"
paths = posts.map((p) => p.slug)
const post = posts.find((p) => p.slug == slug)
title = post.title
Main { Heading(level: 1) { post.title } }
```

Links between pages navigate instantly (no full reload). Add `dataReload: true` to a link to opt out.

`import fetch rates from "https://example.com/rates.json"` (also `import fetch Rate[] rates from ...`) loads data while building; `npx sinth fetch` saves it in the repository.

## Programs and tests

A file without markup runs with `npx sinth run tool.sinth arg1`: `args` holds the arguments, `print(...)` writes, `await` works at the top level. `sinth:system` has `readText writeText appendText readJson writeJson readLines exists list makeFolder remove copy move env run ask readInput sleep exit`. `run("git", ["status"])` returns `{ code, out, err }`.

```sinth
-- lib/price.sinth
function total(num[] prices) -> num { return prices.reduce((sum, p) => sum + p, 0) }
```

```sinth
-- lib/price.test.sinth
import { expect, group, test } from "sinth:test"
import { total } from "./price.sinth"

test("adds the prices", () => { expect(total([10, 5])).toBe(15) })
```

Run it with `npx sinth test`. Matchers: `toBe toEqual toContain toMatch toHaveLength toBeTrue toBeFalse toBeNull toBeAbove toBeBelow toBeCloseTo toThrow`, each also after `.not`. `render(Component, props)` (needs `jsdom` as a dev dependency) has `click type fire update find all has text html`. `spy()` records calls in `.calls`.

## Elements shadowed by components

A component named like an element (`component Button`) replaces that element in its file. `Html.Button(...)` always means the native element (any built-in name works after `Html.`).
