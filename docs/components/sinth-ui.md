---
title: The sinth:ui library
description: The built-in component library.
---

# The sinth:ui library

`sinth:ui` ships with Sinth: 45 components and the functions `toast()` and `ask()` for forms, overlays, data and layout, written in Sinth itself. Import single components, `import { Button, Field, Modal } from "sinth:ui"`, or all of them under one name, `import * as UI from "sinth:ui"`, and write `UI.Button`. The build is the same: only the components you use end up in it. Every component is keyboard accessible, follows the WAI-ARIA pattern for its role and shares one set of sizes, so a page built only from `sinth:ui` looks finished without custom CSS.

The library is dark unless you [choose another mode](#your-own-design), and new projects start with the glass look [Clear](#looks). Colors, corners, spacing and fonts are yours to set.

## Your own design

Set your design once in `sinth.config.json`. One color is enough:

```json
{ "ui": { "theme": { "accent": "#ffd400" } } }
```

Buttons use exactly this color; only a color too dark to see in dark mode is lightened there. The compiler derives the rest for light and dark mode: black or white text on it, the hover color, and a variant for links, focus rings and thin lines that is readable on your background. A yellow brand color therefore gives yellow buttons with black text; links are yellow on dark pages and dark yellow on light ones.

```json
{
  "ui": {
    "theme": {
      "accent": "#0a7d5a",
      "neutral": "#6b7f99",
      "radius": "0",
      "density": "compact",
      "font": "Inter, sans-serif",
      "headingFont": "'Playfair Display', serif",
      "tokens": { "--ui-button-radius": "99px", "--ui-bg": { "light": "#fffdf8", "dark": "#12100c" } }
    }
  }
}
```

| Option | |
|---|---|
| `accent` | Brand color as hex, or `{ "light": "...", "dark": "..." }` to choose both yourself |
| `neutral` | A color that tints the grays |
| `radius` | Corners of controls, like `"0"`, `"8px"` or `"0.5rem"`. Cards, dialogs and glass follow |
| `density` | `compact`, `normal` or `spacious`: control height and inner spacing |
| `font`, `headingFont`, `monoFont` | Font lists. Load the files with [`import font`](imports.md) or your own `@font-face` |
| `mode` | `dark` (without the setting) and `light` are the same for every visitor. `auto` follows the visitor's system. `switch` follows the system until you set `data-theme` |
| `tokens` | Any single token from the table below, as one value or per mode |

A misspelled option or token stops the build and lists the valid names.

### A light and dark switch

With `"mode": "switch"`, set `data-theme` on the `<html>` element:

```sinth
import { Toggle } from "sinth:ui"

persist var bool dark = true

function applyTheme() {
  document.documentElement.dataset.theme = dark ? "dark" : "light"
}

onMount { applyTheme() }
watch dark { applyTheme() }

Toggle(checked: dark, label: "Dark mode")
```

`persist` remembers the choice in the visitor's browser.

Use the tokens in your own styles, such as `background: "var(--ui-surface)"`, and they always match the library. In a project that uses `sinth:ui`, `dark { ... }` and `light { ... }` blocks in your styles follow a fixed `mode` too. With `auto` and `switch` they follow the visitor's system.

### Tokens

| Group | Tokens |
|---|---|
| Color | `--ui-bg --ui-surface --ui-surface-2 --ui-elevated --ui-text --ui-muted --ui-border --ui-border-strong --ui-overlay` (behind dialogs) |
| Accent and status | `--ui-accent --ui-accent-text --ui-accent-hover --ui-accent-strong` (links, focus, thin lines) `--ui-success --ui-warning --ui-danger --ui-info` |
| Corners and lines | `--ui-radius --ui-radius-lg --ui-button-radius --ui-field-radius --ui-card-radius --ui-toggle-radius --ui-border-width` |
| Size | `--ui-control` (control height) `--ui-space` (factor for inner spacing) `--ui-width` (widest content) |
| Depth | `--ui-shadow --ui-shadow-lg --ui-card-shadow --ui-ring` (focus ring) |
| Type and motion | `--ui-font --ui-heading-font --ui-mono --ui-text-size --ui-weight --ui-heading-weight --ui-ease` |

Tokens are CSS custom properties, so you can also set them in CSS, for the whole site or for one part of it. Everything inside follows, focus rings and hover colors included:

```sinth
style {
  .sale { --ui-accent: "#b3261e"; --ui-accent-text: "#ffffff"; --ui-button-radius: "99px" }
}
```

In CSS nothing is derived for you except the hover color, so check the contrast there yourself. If the config sets an `accent`, also set `--ui-accent-hover` and `--ui-accent-strong` for the part, because the site then has values for them.

### One component

`class`, `style` and other attributes go to the root element of a component:

```sinth
import { Button } from "sinth:ui"

Main {
  Button(class: "buy") { "Buy now" }
}

style {
  .buy { textTransform: "uppercase"; letterSpacing: "0.05em" }
}
```

## Looks

The library has four looks. They share all components, parameters and tokens, so you can change the look at any time without touching a page:

```json
{ "ui": { "look": "clear" } }
```

| `look` | |
|---|---|
| `plain` (without the setting) | Solid surfaces with a border and a shadow |
| `clear` | The standard look, set in every new project: thin, bright glass with round corners, a floating bar and glass dialogs |
| `facet` | Glass for what floats over content: `Navbar`, `Dropdown`, notifications and `Panel`. Tables, forms, cards and dialogs stay solid |
| `frosted` | Thick, milky glass, dialogs included |

`sinth create` writes `"look": "clear"` into the configuration. A project without the setting keeps `plain`, so an update never changes how your site looks. Glass is made with CSS only and adds no JavaScript. The styles of the look are part of the shared stylesheet.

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
| `NumberField` | `label`, `bind value`, `min`, `max`, `step`, `hint`, `error`, `required`, `disabled`, `name`. Buttons step the value without rounding errors |
| `Slider` | `label`, `bind value`, `min`, `max`, `step`, `format` (a function that writes the value), `disabled`, `name` |
| `Segmented` | `label`, `bind value`, `options` (strings or `{ value, label }`), `disabled`, `name`: one choice out of a few, side by side |
| `Combobox` | `label`, `bind value`, `options` (strings or `{ value, label }`), `placeholder`, `hint`, `error`, `required`, `disabled`, `name`, `empty` (text without a match). A select with search; ignores case and accents |
| `TagInput` | `label`, `bind value` (a list of strings), `placeholder`, `hint`, `error`, `max` (number of tags), `disabled`, `name`. Enter or a comma adds, Backspace removes, pasted lists are split |
| `DatePicker` | `label`, `bind value` (`"2027-01-31"`), `min`, `max`, `placeholder`, `hint`, `error`, `required`, `disabled`, `name`, `locale`. Arrow keys, Page Up and Page Down (with Shift by years), Home and End |
| `FileUpload` | `label`, `bind files` (a list of files), `accept` (like `".pdf, image/*"`), `multiple`, `maxSize` (MB per file), `hint`, `error`, `disabled`, `name`. Click or drop. The server must check files again |

`hint` and `error` are linked to the control with `aria-describedby`; `error` also sets `aria-invalid`.

Inside a `Form`, every field, select and toggle takes its own row with even spacing, and buttons line up side by side after them. No layout wrapper is needed.

## Overlays and disclosure

| Component | Parameters |
|---|---|
| `Modal` | `bind open`, `title`, `label` (name for screen readers without a `title`), `width`, `dismissible` (default true), `placement` (`center`, or `end` for a side panel); slot `footer`. Traps focus, restores it on close, locks page scroll, closes on Escape and backdrop click |
| `Tabs` | `tabs` (labels), `bind selected` (index), `label` (name for screen readers); slot: one element per tab, in order. Arrow keys, Home and End |
| `Accordion` | `title`, `open`; built on `<details>`, works without JavaScript |
| `Popover` | `label`, `variant`, `align` (`start` `end`), `title`; the content gets `close`: `Popover(label: "Filter") with close { ... }` |
| `CommandMenu` | `bind open`, `items` (`{ label, group, hint, keywords, href, action }`), `placeholder`, `shortcut` (the letter for Ctrl or Cmd, `"k"`; `""` for none), `empty`. Matching labels come before matching keywords; the first 100 results are shown |
| `ask(message, options)` | function: asks a yes or no question and returns a promise of `true` or `false`. Options `title`, `confirm`, `cancel`, `tone` (`"danger"` puts the focus on Cancel). Needs one `Dialogs()` on the page |

### Ask before something happens

```sinth
import { Button, Dialogs, ask, toast, Toaster } from "sinth:ui"

async function remove() {
  if await ask("The project and its pages are deleted.", { title: "Delete project?", confirm: "Delete", tone: "danger" }) {
    toast("Deleted", "success")
  }
}

Main {
  Button(variant: "danger", onClick: remove()) { "Delete project" }
  Dialogs()
  Toaster()
}
```

## Data and navigation

| Component | Parameters |
|---|---|
| `Table` | `columns` (`{ key, label, align: "end", format: (value, row) => text, sortable: false }`), `rows`, `caption`, `sortable`, `empty`, `striped` |
| `Pagination` | `bind page` (1-based), `total`, `label` |
| `VirtualList` | `items`, `rowHeight` (px), `height`, `label`, `extra` (rows kept above and below). Draws only the visible rows of a long list; the content gets `item` and `index` |
| `Stat` | `label`, `value`, `change`, `trend` (`up` `down` `flat`), `hint` |
| `Steps` | `steps` (strings or `{ title, description }`), `current` (index), `label` |
| `Timeline` | `items` (`{ title, time, datetime, text, tone }`); the content gets `item` |
| `Breadcrumbs` | `items` (`{ label, href }`, the last is the current page) |
| `Navbar` | `brand`, `brandHref`; links as children, slot `brand` |
| `Panel` | `title`; a surface for controls that float over a map, a picture or other content |
| `Avatar` | `name`, `src`, `size`; initials without `src` |
| `Kbd` | keyboard key, e.g. `Kbd { "Ctrl" }` |

### Long lists

```sinth
import { VirtualList } from "sinth:ui"

var obj[] people = range(1, 100001).map((n) => { return { id: n, name: "Person " + n } })

VirtualList(items: people, rowHeight: 44, label: "People") with item, index {
  Strong { index + 1 }
  Span { item.name }
}
```

All rows need the same height. Rows outside the visible part are not in the page, so the browser's own search does not find them; offer a search field for long lists.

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

Components you do not use are left out, however you import them: their JavaScript is removed from each page, and their styles from the stylesheet of the site. A `Button` adds almost nothing over a plain button; a page that uses all 45 components, markup included, ships about 25 kB of gzipped JavaScript, Sinth's runtime included. With all of them the stylesheet is 7 kB gzipped, and up to 1 kB more with a look and a theme; a site that only uses `Button` gets 1.6 kB. It is built once as a shared, content-hashed file (`_sinth/lib-<hash>.css`), so a site downloads it once no matter how many pages use the library. Pages that do not import `sinth:ui` do not load it.

## Using a plain element inside a component

A component named after an element, like a `component Button` in your own library, replaces that element everywhere in its file. Write `Html.Button(...)` when you need the native element anyway; `Html.` works with every built-in element.

`Button`, `Select`, `Checkbox`, `Table` and `Kbd` exist as elements and as `sinth:ui` components. If a file imports some components by name but not the one it uses, `sinth check` and your editor give a hint (W0311). Import the component, or write `Html.Button` to say that you mean the plain element. With `import * as UI` there is nothing to mix up.

The library also sets a small base style for `body`, links and focus rings.
