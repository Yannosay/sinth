---
title: Imports
description: Importing Sinth files, npm packages, CSS, content, workers and fonts.
---

# Imports

```sinth
-- Sinth modules
import { Card, Badge } from "./components/ui.sinth"   -- named
import { Card as Tile } from "./components/ui.sinth"  -- renamed
import Card from "./components/Card.sinth"            -- default: the component named like the file
import * as UI from "./components/ui.sinth"           -- namespace: UI.Card { ... }
import "./components/Navbar.sinth"                    -- all components of the file
import { Button } from "sinth:ui"                     -- built-in library
import * as UI from "sinth:ui"                        -- all of it, as UI.Button, UI.Card, ...
import { Chart } from "charts/Chart"                  -- from a library folder (libraryPaths)
import { Map } from "sinth-maps"                      -- npm package with a "sinth" field

-- JavaScript and npm
import confetti from "canvas-confetti"                -- bundled from node_modules
import { format } from "date-fns"
import * as utils from "./utils.js"                   -- .js, .mjs, .ts, .tsx, .jsx
import "./analytics.js"                               -- side effects only

-- Styles
import "./styles/reset.css"
import css "./styles/theme.scss"
import "https://cdn.example.com/lib.css"             -- external stylesheet link

-- Data and fonts
import data from "./data.json"                        -- inlined at build time
import { posts, site } from "./content.json"
import posts from "./posts.ts?build"                  -- runs at build time, inlined like JSON
import terms from "./terms.txt?raw"                   -- the text of a file
import font "Inter:400,600,800"                       -- Google Fonts (with preconnect)

-- External scripts
import "https://cdn.example.com/widget.js" { defer: true }
extern Widget                                          -- declare the global it creates
```

Rules:

- Extensions are optional for `.sinth` files (`./components/Card`).
- Paths starting with `/` are relative to the source folder: the project root, or `app/` (see [Project structure](../getting-started/project-structure.md#the-app-folder)).
- Missing npm packages produce a clear error with the `npm install` command to run.
- Circular imports between `.sinth` files are an error (E0609).
- Importing a name that does not exist lists the available exports (E0602).

## Namespace imports

`import * as Name` gives you everything a Sinth file exports under one name: components, functions, constants and state.

```sinth
import * as UI from "sinth:ui"

Main {
  UI.Button(onClick: UI.toast("Saved", "success")) { "Save" }
  UI.Toaster()
}
```

- Only what you use is built in. `UI.Button` produces the same files as `import { Button }`.
- Members are checked like named imports: a typo (`UI.Buton`), a wrong type or a missing parameter is an error, with a suggestion where possible.
- The name has to start with a capital letter to be used in markup, and `Html` is reserved for built-in elements.
- A namespace is not a value. `UI[name]` or passing `UI` around is an error (E0610), because the build could no longer tell which components are used.

## Content from Markdown, a CMS or a database

Add `?build` to import what a JavaScript or TypeScript module returns while the site is built. The module runs in Node.js, so it can read files, call an API or use any npm package, and none of its code reaches the browser:

```ts
// content/posts.ts
import { readdir, readFile } from "node:fs/promises";
import { marked } from "marked";

const folder = new URL("./posts/", import.meta.url);

export default async () => {
  const files = await readdir(folder);
  return Promise.all(files.map(async (file) => ({
    slug: file.replace(".md", ""),
    html: await marked(await readFile(new URL(file, folder), "utf-8")),
  })));
};
```

```sinth
-- pages/blog/[slug].sinth
import posts from "../../content/posts.ts?build"

paths = posts.map((p) => p.slug)
const post = posts.find((p) => p.slug == slug)

Main {
  -- sinth-ignore W0301: Markdown from this repository
  Article(html: post.html)
}
```

- The default export is the data, or a function (async is fine) that returns it. It has to be plain data: objects, arrays, text, numbers, `true`, `false` and `null`.
- Variables from `.env` and the environment are available in `process.env`. What you return ends up in the page, so do not return secrets.
- A page that takes one entry with a `const`, as above, contains only that entry, even when it is interactive. As soon as the page uses the whole list elsewhere, the script contains the whole list.
- An error in the module stops the build (E0612) and names the file and line. `sinth dev` runs the module again when a file in the project changes.

## Files made at build time

A module in `pages/` whose name ends in another extension creates that file. `pages/feed.xml.ts` becomes `/feed.xml`:

```ts
import posts from "../content/posts";

export default async () => {
  const items = (await posts()).map((p) => `<item><title>${p.slug}</title></item>`).join("");
  return `<?xml version="1.0"?><rss version="2.0"><channel>${items}</channel></rss>`;
};
```

Return text, bytes (`Uint8Array`) or an object, which is written as JSON. A `robots.txt`, `sitemap.xml` or `llms.txt` made this way replaces the one Sinth would write.

## Web workers

Start a worker from a `.ts` or `.js` file in the way browsers define it. Sinth bundles the worker with its imports into its own file:

```ts
export const start = () => new Worker(new URL("./search.worker.ts", import.meta.url));
```

## Loading code later

`await import("./editor")` in a `.ts` or `.js` file puts the module into its own file, which the browser loads when that line runs. Use it for large parts that not every visitor needs.

## Publishing Sinth components on npm

Add a `sinth` field pointing to your entry file:

```json
{ "name": "sinth-charts", "sinth": "index.sinth" }
```

Users can then write `import { BarChart } from "sinth-charts"`.
