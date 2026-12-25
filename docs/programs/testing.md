---
title: Tests
description: Test functions, stores and components with sinth test.
---

# Tests

Files that end in `.test.sinth` are tests. Put them next to the code they test:

```sinth
-- lib/price.sinth
function total(num[] prices, num discount = 0) -> num {
  if discount < 0 or discount > 1 { throw new RangeError("The discount must be between 0 and 1") }
  return prices.reduce((sum, p) => sum + p, 0) * (1 - discount)
}
```

```sinth
-- lib/price.test.sinth
import { expect, group, test } from "sinth:test"
import { total } from "./price.sinth"

group("total", () => {
  test("adds the prices", () => {
    expect(total([10, 5.5])).toBe(15.5)
  })

  test("takes off the discount", () => {
    expect(total([100], 0.25)).toBeCloseTo(75)
  })

  test("refuses a wrong discount", () => {
    expect(() => total([100], 25)).toThrow("between 0 and 1")
  })
})
```

```bash
sinth test                  # every test of the project
sinth test lib              # one folder or file
sinth test --only discount  # tests whose name contains a text
sinth test --watch          # again after every change
sinth test --json           # results for other tools
```

A failed test shows the expected and the actual value and the line, and the command ends with exit code 1. A test may take 5 seconds; `--timeout 20000` changes that.

## Expectations

| | |
|---|---|
| `toBe(x)` | the same value |
| `toEqual(x)` | the same content, for objects and lists |
| `toContain(x)` | a text or list contains `x` |
| `toMatch(pattern)` | a text contains the text or fits the pattern |
| `toHaveLength(n)` | |
| `toBeTrue()`, `toBeFalse()`, `toBeNull()` | |
| `toBeAbove(n)`, `toBeBelow(n)`, `toBeCloseTo(n, digits = 2)` | |
| `toThrow(message)` | a function throws. For an async function: `await expect(load).toThrow()` |

Put `not` in front for the opposite: `expect(names).not.toContain("Ada")`.

`beforeEach(...)` and `afterEach(...)` run around every test of their group, `skip(name, ...)` leaves a test out, and tests can be `async`.

## Components

`render(Component, props)` puts a component on a small page that you can use like a visitor. It needs [jsdom](https://github.com/jsdom/jsdom) in the project, once:

```bash
npm install -D jsdom
```

```sinth
-- components/Counter.sinth
component Counter(num start = 0, fn? onSave) {
  var num count = start
  Output { "Count: " + count }
  Button(id: "more", onClick: count += 1) { "More" }
  Button(id: "save", onClick: onSave?.(count)) { "Save" }
}
```

```sinth
-- components/Counter.test.sinth
import { expect, render, spy, test } from "sinth:test"
import { Counter } from "./Counter.sinth"

test("counts and saves", async () => {
  const save = spy()
  const view = render(Counter, { start: 2, onSave: save })
  await view.click("#more")
  expect(view.text("output")).toBe("Count: 3")

  await view.click("#save")
  expect(save.calls).toEqual([[3]])
})
```

| | |
|---|---|
| `await view.click(target)` | clicks a selector or an element, then waits for the update |
| `await view.type(target, "text")` | fills a field |
| `await view.fire(target, "keydown", { key: "Enter" })` | any other event |
| `await view.update({ start: 5 })` | gives the component other values |
| `view.find(selector)`, `view.all(selector)`, `view.has(selector)` | elements |
| `view.text(selector)`, `view.html()` | what is shown. Without a selector, `text()` is everything |
| `view.remove()` | removes the component. After each test this happens by itself |

`spy()` is a function that remembers its calls in `calls`. Give it a function to run as well: `spy((id) => id * 2)`. The value `children` in the props is the text for `$slot`.

jsdom has no layout, so sizes and positions are 0. Test whole pages with a browser tool such as Playwright against `sinth preview`.

## In CI

```bash
npx sinth check --max-warnings 0
npx sinth fmt --check
npx sinth test
```
