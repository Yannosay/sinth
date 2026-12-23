# sinth:ui components

Import what a file uses, `import { Button, Field, Modal } from "sinth:ui"`, or everything as `import * as UI from "sinth:ui"` and write `UI.Button`, `UI.toast(...)`. Both build only what is used. Every component is keyboard accessible, follows the WAI-ARIA pattern for its role, and supports light and dark mode. Set the design once in `sinth.config.json`, not with new CSS:

```json
{ "ui": { "theme": { "accent": "#0a7d5a", "radius": "8px", "density": "normal", "font": "Inter, sans-serif" } } }
```

Text, hover and link colors for light and dark mode are derived from `accent`. More options: `neutral` (tints the grays), `headingFont`, `monoFont`, `mode` (`dark` is the default, `light` `auto` `switch`; `dark { }` blocks in styles follow a fixed mode, `auto` follows the visitor's system, `switch` obeys `data-theme` on `<html>`) and `tokens` (`{ "--ui-button-radius": "99px" }`).

Tokens for `tokens` or CSS: `--ui-bg --ui-surface --ui-surface-2 --ui-elevated --ui-text --ui-muted --ui-border --ui-border-strong --ui-overlay --ui-accent --ui-accent-text --ui-accent-hover --ui-accent-strong --ui-success --ui-warning --ui-danger --ui-info --ui-radius --ui-radius-lg --ui-button-radius --ui-field-radius --ui-card-radius --ui-toggle-radius --ui-border-width --ui-control --ui-space --ui-width --ui-shadow --ui-shadow-lg --ui-card-shadow --ui-ring --ui-font --ui-heading-font --ui-mono --ui-text-size --ui-weight --ui-heading-weight --ui-ease`. Use them in your own styles too. `class` and `style` on a component go to its root element.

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

## Overlays and disclosure

| Component | Parameters |
|---|---|
| `Modal` | `bind open`, `title`, `width`, `dismissible` (default true), `placement` (`center`, or `end` for a side panel); slot `footer`. Traps focus, restores it on close, locks page scroll, closes on Escape and backdrop click |
| `Tabs` | `tabs` (labels), `bind selected` (index), `label`; slot: one element per tab, in order. Arrow keys, Home and End |
| `Accordion` | `title`, `open`; built on `<details>`, works without JavaScript |

## Data and navigation

| Component | Parameters |
|---|---|
| `Table` | `columns` (`{ key, label, align: "end", format: (value, row) => text, sortable: false }`), `rows`, `caption`, `sortable`, `empty`, `striped` |
| `Pagination` | `bind page` (1-based), `total`, `label` |
| `Breadcrumbs` | `items` (`{ label, href }`, the last is the current page) |
| `Navbar` | `brand`, `brandHref`; links as children, slot `brand` |
| `Panel` | `title`; floating surface for controls over a map or picture |

The look is set once in `sinth.config.json`: `{ "ui": { "look": "clear" } }` (thin glass, used by the starter template), `"facet"` (glass only on floating surfaces), `"frosted"` or `"plain"` (without the setting, solid). Do not write your own `backdrop-filter` styles for library components.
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

```sinth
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

Layout rules that keep markup short:

- Inside `Form`, each `Field`, `Select` and `Toggle` gets its own row and buttons sit side by side. Do not wrap form controls in `VStack` or `Inline`.
- `Content` spaces its children evenly. Do not add margins between sections.
- Put the actions of a `Card` or `Modal` in `slot(name: "footer")`.
- Theme with `--ui-*` tokens on `:root`; do not restyle `.ui-*` classes.
