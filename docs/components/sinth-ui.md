---
title: The sinth:ui library
description: The built-in component library.
---

# The sinth:ui library

`sinth:ui` ships with Sinth: 31 components and a `toast()` function for forms, overlays, data and layout, written in Sinth itself. Import single components, `import { Button, Field, Modal } from "sinth:ui"`, or all of them under one name, `import * as UI from "sinth:ui"`, and write `UI.Button`. The build is the same: only the components you use end up in it. Every component is keyboard accessible, follows the WAI-ARIA pattern for its role, follows the system light or dark mode, and shares one set of sizes, so a page built only from `sinth:ui` looks finished without custom CSS. Theme it with custom properties instead of new CSS:

```sinth
style {
  :root { --ui-accent: "#7a3e0b"; --ui-accent-hover: "#5c2e08"; --ui-radius: "4px"; --ui-font: "'Inter', system-ui, sans-serif" }
}
```

Tokens:

| Group | Tokens |
|---|---|
| Color | `--ui-bg --ui-surface --ui-surface-2 --ui-elevated --ui-text --ui-muted --ui-border --ui-border-strong` |
| Accent and status | `--ui-accent --ui-accent-hover --ui-accent-text --ui-success --ui-warning --ui-danger --ui-info` |
| Shape and depth | `--ui-radius --ui-radius-lg --ui-control` (control height) `--ui-ring` (focus ring) `--ui-shadow --ui-shadow-lg` |
| Type and motion | `--ui-font --ui-mono --ui-ease` |

Set them on `:root` for the whole site, or on any element to theme just that part. The default colors have a contrast of at least 4.5:1 in both modes; check yours when you change them, and set the dark values inside `dark { ... }`.

## Looks

The library has four looks. They share all components, parameters and tokens, so you can change the look at any time without touching a page:

```json
{ "ui": { "look": "facet" } }
```

| `look` | |
|---|---|
| `plain` (default) | Solid surfaces with a border and a shadow |
| `facet` | Glass for what floats over content: `Navbar`, `Dropdown`, notifications and `Panel`. Tables, forms, cards and dialogs stay solid. New projects from the starter template use it |
| `clear` | Thin glass with large round corners, a floating bar and glass dialogs |
| `frosted` | Thick, milky glass, dialogs included |

Existing sites keep `plain` until you set another look. Glass is made with CSS only and adds no JavaScript. The styles of the look are part of the shared stylesheet.

- With the default colors, text on `Navbar`, `Panel`, menus and notifications has a contrast of at least 4.5:1 over any background, even pure black or white. Check it when you change `--ui-elevated`, `--ui-text` or `--ui-glass-opacity`.
- Visitors who ask their system for less transparency, more contrast or forced colors get solid surfaces, and so do browsers without `backdrop-filter`.
- Put a `Panel` over a map, a picture or a video. On an empty page there is nothing to see through it.

Fine-tune a look with `--ui-glass-opacity`, `--ui-glass-blur`, `--ui-glass-saturate`, `--ui-glass-radius` and `--ui-glass-radius-sm`. A large blur costs the most time to draw, so keep it small when many panels are visible at once.

## Actions and feedback

| Component | Parameters |
|---|---|
| `Button` | `variant` (`primary` `secondary` `ghost` `danger`), `size` (`sm` `md` `lg`), `href` (renders a link), `disabled`, `loading` (spinner, disabled, `aria-busy`), `type`, `block` |
| `Dropdown` | `label`, `variant`, `align` (`start` `end`); slot: `Button`/`Link` items. Arrow keys, Escape and outside clicks work |
| `Alert` | `tone` (`info` `success` `warning` `danger`), `title` |
| `Badge` | `tone` (`neutral` `accent` `success` `warning` `danger`) |
| `toast(message, tone, duration)` | function: shows a notification; `duration` 0 keeps it open. Needs one `Toaster(position)` (`bottom-end` `bottom-start` `top-end` `top-start`) |
| `Tooltip` | `text`, `placement` (`top` `bottom`); slot: the trigger |
| `Spinner` | `size`, `label` |
| `ProgressBar` | `value` (omit for indeterminate), `max`, `label` |
| `Skeleton` | `width`, `height`, `radius` |
| `EmptyState` | `title`, `description`; slot: actions |

## Forms

| Component | Parameters |
|---|---|
| `Field` | `label`, `bind value`, `type` (any input type or `textarea`), `placeholder`, `hint`, `error`, `required`, `disabled`, `name`, `autocomplete` |
| `Select` | `label`, `bind value`, `options` (strings or `{ value, label }`), `placeholder`, `hint`, `error`, `required`, `disabled`, `name` |
| `Checkbox` | `label`, `bind checked`, `hint`, `disabled`, `required`, `name` |
| `RadioGroup` | `label`, `bind value`, `options` (strings or `{ value, label, hint }`), `disabled`, `required`, `name` |
| `Toggle` | `bind checked`, `label`, `disabled` |

`hint` and `error` are linked to the control with `aria-describedby`; `error` also sets `aria-invalid`.

Inside a `Form`, every field, select and toggle takes its own row with even spacing, and buttons line up side by side after them. No layout wrapper is needed.

## Overlays and disclosure

| Component | Parameters |
|---|---|
| `Modal` | `bind open`, `title`, `width`, `dismissible` (default true), `placement` (`center`, or `end` for a side panel); slot `footer`. Traps focus, restores it on close, locks page scroll, closes on Escape and backdrop click |
| `Tabs` | `tabs` (labels), `bind selected` (index); slot: one element per tab, in order. Arrow keys, Home and End |
| `Accordion` | `title`, `open`; built on `<details>`, works without JavaScript |

## Data and navigation

| Component | Parameters |
|---|---|
| `Table` | `columns` (`{ key, label, align: "end", format: (value, row) => text, sortable: false }`), `rows`, `caption`, `sortable`, `empty`, `striped` |
| `Pagination` | `bind page` (1-based), `total`, `label` |
| `Breadcrumbs` | `items` (`{ label, href }`, the last is the current page) |
| `Navbar` | `brand`, `brandHref`; links as children, slot `brand` |
| `Panel` | `title`; a surface for controls that float over a map, a picture or other content |
| `Avatar` | `name`, `src`, `size`; initials without `src` |
| `Kbd` | keyboard key, e.g. `Kbd { "Ctrl" }` |

## Layout

| Component | Parameters |
|---|---|
| `Content` | `width` (`sm` `md` `lg` `full`): centered page column |
| `Columns` | `min` (minimum column width), `gap`: responsive grid |
| `Inline` | `gap`, `align`, `justify`, `wrap`: horizontal row |
| `VStack` | `gap`, `align`: vertical stack |
| `Card` | `title`, `subtitle`, `interactive`; slot `footer` |
| `Divider` | `label` |

## Example: a settings page

```sinth live
import { Button, Content, Field, Select, Toggle, Modal, Toaster, toast } from "sinth:ui"

var str name = ""
var str plan = "free"
var bool newsletter = true
var bool confirm = false

Content(width: "sm") {
  Heading(level: 1) { "Settings" }
  Form(onSubmit.prevent: toast("Saved", "success")) {
    Field(label: "Name", value: name, required: true)
    Select(label: "Plan", value: plan, options: [{ value: "free", label: "Free" }, { value: "pro", label: "Pro" }])
    Toggle(checked: newsletter, label: "Product updates by email")
    Button(type: "submit") { "Save" }
    Button(variant: "danger", onClick: confirm = true) { "Delete account" }
  }
  Modal(open: confirm, title: "Delete account?") {
    Paragraph { "This cannot be undone." }
    slot(name: "footer") {
      Button(variant: "secondary", onClick: confirm = false) { "Cancel" }
      Button(variant: "danger", onClick: confirm = false) { "Delete" }
    }
  }
  Toaster()
}
```

## Size

Components you do not use are left out, however you import them: their JavaScript is removed from each page, and their styles from the stylesheet of the site. A `Button` adds almost nothing over a plain button; a page that uses all 31 components, markup included, ships about 14 kB of gzipped JavaScript. With all of them the stylesheet is 5.2 kB gzipped; a site that only uses `Button` gets 1.7 kB. It is built once as a shared, content-hashed file (`_sinth/lib-<hash>.css`), so a site downloads it once no matter how many pages use the library. Pages that do not import `sinth:ui` do not load it.

## Using a plain element inside a component

A component named after an element, like a `component Button` in your own library, replaces that element everywhere in its file. Write `Html.Button(...)` when you need the native element anyway; `Html.` works with every built-in element.

The library also sets a light base style for `body`, links and focus rings.
