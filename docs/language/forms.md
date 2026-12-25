---
title: Binding forms
description: Two-way binding for inputs, checkboxes and selects.
---

# Binding forms

`model:` (or its alias `bind:`) keeps a variable and an input in sync:

```sinth
var str name = ""
var num age = 18
var bool agree = false
var str plan = "free"
var str[] toppings = []

Input(model: name, placeholder: "Name")
Input(type: "number", model: age)          -- numbers stay numbers
Input(type: "range", model: age, min: 0, max: 120)
Textarea(model: bio)
Checkbox(model: agree)
Radio(name: "plan", value: "free", model: plan)
Radio(name: "plan", value: "pro", model: plan)
Select(model: plan) {
  Option(value: "free") { "Free" }
  Option(value: "pro") { "Pro" }
}
Checkbox(value: "cheese", model: toppings)  -- array of checked values
Select(multiple: true, model: toppings) { ... }
```

Bindings also work on object fields and array items: `Checkbox(model: todo.done)`, `Input(model: rows[i].name)`.

What visitors type before the script of the page has loaded is kept, together with the focus and the selection.

## Focus

`autofocus: true` focuses a field when it appears, also inside `if` and `for`, where browsers on their own only honor it while the page loads. That makes edit-in-place a few lines:

```sinth
var bool editing = false
var str title = "Groceries"

Main {
  if editing {
    Input(model: title, autofocus: true, onFocus: e.target.select(), onBlur: editing = false, onKeyDown.enter: editing = false)
  } else {
    Heading(level: 2, onClick: editing = true) { title }
  }
}
```
