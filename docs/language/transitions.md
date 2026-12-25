---
title: Transitions
description: Animate what appears, leaves and moves, between pages and within them.
---

# Transitions

## Within a page

Add `transition` to an `if` or a `for`, and what appears or leaves is animated:

```sinth live
var bool open = false
var str[] names = ["Ada", "Grace"]

Main {
  Button(onClick: open = not open) { "Details" }
  if open transition {
    Paragraph { "A short move, ease and blur." }
  }

  Button(onClick: names = ["New " + (names.length + 1), ...names]) { "Add" }
  Ul {
    for name in names key name transition(slide) {
      Li {
        name + " "
        Button(onClick: names = names.filter((n) => n != name)) { "Remove" }
      }
    }
  }
}
```

| Written as | Effect |
|---|---|
| `transition` | `move`, the standard |
| `transition(move)` | a short move with ease and blur |
| `transition(fade)` | only the opacity |
| `transition(blur)` | opacity and blur |
| `transition(scale)` | grows a little |
| `transition(slide)` | opens and closes in height, for list rows and accordions |

A second value sets the time in milliseconds: `transition(fade, 120)`. Without it, appearing takes 240 and leaving 160 milliseconds.

- In a list, the rows that stay glide to their new places. Give rows a [`key`](loops.md#keys), so Sinth knows which one is which.
- Rows that leave cannot be clicked or focused any more and are hidden from screen readers.
- Nothing is animated when the page first appears, in a background tab, or for visitors who asked their system for less motion.
- The code for transitions is only part of pages that use them.

## Between pages

`pageTransition` in `sinth.config.json` sets how the content changes when a visitor follows a link:

```json
{ "pageTransition": "move" }
```

`"move"` is the standard in new projects: the old content fades with a blur, and the new content arrives with a short move and ease. `"blur"` and `"fade"` do without the move, and `"none"` changes pages at once.

The part that moves is `Main`. Header, navigation and footer stay still. Mark another element with `dataTransition` to move that one instead:

```sinth
Main {
  Nav { Link(href: "/") { "Home" } }
  Article(dataTransition: true) { "Only this part moves" }
}
```

## Your own CSS

A name in quotes adds classes instead, for animations written in CSS:

```sinth
var bool visible = false

Main {
  Button(onClick: visible = not visible) { "Toggle" }
  if visible transition("pop") { Div(class: "note") { "Saved" } }
}

style global {
  .note { transition: "opacity 0.2s, transform 0.2s" }
  .pop-enter, .pop-leave { opacity: 0; transform: "scale(0.9)" }
}
```

The element has the class `pop-enter` for its first frame and `pop-leave` for the 200 milliseconds before it is removed. Set another time with `delay(300)` before `transition` or as the second value.
