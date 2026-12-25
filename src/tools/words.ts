export const KEYWORDS: Readonly<Record<string, string>> = {
  import: "Brings in components, functions, stores, packages, styles or data.\n\n`import { Card } from \"./Card.sinth\"`",
  from: "Names the file or package of an import.",
  lazy: "Loads a component only when it is first shown.\n\n`import lazy { Chart } from \"./Chart.sinth\"`",
  fetch: "Downloads data during the build and puts it into the page.\n\n`import fetch rates from \"https://example.com/rates.json\"`",
  extern: "Declares a global of another script: `extern Chart`.",
  type: "Names the shape of data or a set of allowed values.\n\n`type Status = \"open\" | \"done\"`",
  var: "A variable. The page follows its changes.\n\n`var num count = 0`",
  const: "A value that is never assigned again: `const num LIMIT = 20`.",
  computed: "A value that follows the variables it is made from.\n\n`computed num total = price * amount`",
  persist: "Keeps a variable in the browser between visits: `persist var str theme = \"dark\"`.",
  component: "A reusable part of a page: `component Card(str title) { ... }`.",
  function: "A function: `function add(num a, num b) -> num { return a + b }`.",
  async: "A function that can wait with `await`.",
  await: "Waits for a result. In markup it shows other content until the result is there.\n\n`await load() { \"Loading\" } then rows { ... } catch err, retry { ... }`",
  then: "The content that `await` shows with the result.",
  try: "Shows other content when the markup inside fails: `try { ... } catch err, retry { ... }`.",
  catch: "What happens after an error. The second name is a function that tries again.",
  finally: "Runs in any case after `try`.",
  provide: "Gives a value to every component inside, without passing it along: `provide user = account`.",
  inject: "Takes a value that a page or component around this one provides: `inject user`.",
  with: "Names the values that a component gives to its content: `List(items: rows) with row { row.name }`.",
  slot: "Fills a named place of a component: `slot(name: \"footer\") { ... }`.",
  if: "Shows content or runs code under a condition. Takes `persist`, `delay(ms)` and `transition`.",
  elif: "Another condition after `if`.",
  else: "What happens otherwise. After `for`, it shows when the list is empty.",
  match: "Picks by value: `match status { \"open\" => ...  else => ... }`.",
  for: "Repeats for every entry: `for item, i in items key item.id { ... }`.",
  in: "Separates the names of a loop from its list.",
  key: "Says which entry is which, so rows keep their state when a list changes.",
  transition: "Animates what appears and leaves. The default is a short move with blur.\n\n`if open transition { ... }`, `transition(fade, 200)`",
  while: "Repeats code while a condition is true.",
  break: "Ends a loop.",
  continue: "Goes on with the next round of a loop.",
  return: "Ends a function and gives back a value.",
  throw: "Reports an error: `throw new Error(\"...\")`.",
  watch: "Runs code when a value changes: `watch query { load(query) }`.",
  onMount: "Runs once when the page or component is shown.",
  onDestroy: "Runs when the component goes away.",
  bind: "A parameter that the component can also change for its caller: `component Field(bind value)`.",
  style: "Styles for this file. `style global { }` applies them everywhere, `style lang=\"scss\" { }` turns SCSS on.",
  script: "Plain JavaScript that shares the variables of the page.",
  and: "True when both sides are.",
  or: "The first side if it counts as true, otherwise the second.",
  not: "The opposite: `not open`.",
};

export const TYPES: Readonly<Record<string, string>> = {
  str: "Text", num: "A number", bool: "`true` or `false`", obj: "An object", any: "Any value, not checked", fn: "A function", ui: "Markup, for functions that return it", void: "No value, for functions that return nothing",
};

export const METADATA: Readonly<Record<string, string>> = {
  title: "Title of the page", descr: "Description for search results and previews", fav: "Icon of the page, from public/ or assets/", lang: "Language of the page (default: \"en\")",
  author: "Author", keywords: "Keywords", robots: "What search engines may do, such as \"noindex\"", themeColor: "Color of the browser interface", colorScheme: "Color schemes the page supports",
  canonical: "Main address of the page", manifest: "Web app manifest", appleTouchIcon: "Icon for the home screen of Apple devices", ogImage: "Preview image for chats and social networks",
  ogUrl: "Address for previews", twitterSite: "X account of the site", bodyClass: "Class of <body>", htmlClass: "Class of <html>", viewport: "Viewport (has a good default)", base: "Base address for relative links",
  paths: "Values for the [name] in the path of the page: `paths = posts.map((p) => p.slug)`", jsonLd: "Structured data for search engines (schema.org)",
  preload: "Files the first screen needs, such as a font: `preload = \"/fonts/Inter.woff2\"`",
};

export const ATTRIBUTES: Readonly<Record<string, string>> = {
  class: "Text, a list, or an object such as `{ active: selected }`", style: "Text, or an object such as `{ maxWidth: \"20rem\" }`", id: "Id of the element",
  model: "Connects a field and a variable in both directions", bind: "The same as `model`", ref: "Puts the element into a variable", show: "Visible only while this is true", hide: "Hidden while this is true",
  html: "Shows HTML without escaping. Only for text you trust", delay: "Appears after this many milliseconds", key: "Says which entry of a list this is", level: "Level of a heading, 1 to 6",
  href: "Address of a link", src: "Address of an image, video or script", alt: "Text for people who cannot see the image", type: "Kind of field or button", value: "Value", placeholder: "Example text in an empty field",
  name: "Name in a form", title: "Text shown on hover", for: "Id of the field that a label belongs to", disabled: "Cannot be used", required: "Must be filled in", readonly: "Can be read but not changed", checked: "Ticked",
  target: "Where a link opens", rel: "Relation of a link", min: "Smallest value", max: "Largest value", step: "Step between values", width: "Width", height: "Height", loading: "\"lazy\" loads an image when it comes near",
  autocomplete: "What the browser may fill in", tabIndex: "Whether the keyboard reaches the element", role: "Role for assistive technology", ariaLabel: "Name for assistive technology", ariaHidden: "Hidden from assistive technology",
};

export const MODIFIERS: Readonly<Record<string, string>> = {
  prevent: "Stops what the browser would do", stop: "Keeps the event from outer elements", once: "Runs only the first time", self: "Only for events on the element itself", capture: "Listens before inner elements",
  passive: "Promises not to stop scrolling", enter: "Only for Enter", esc: "Only for Escape", space: "Only for the space bar", tab: "Only for Tab", up: "Only for the up arrow", down: "Only for the down arrow",
  left: "Only for the left arrow", right: "Only for the right arrow", delete: "Only for Delete and Backspace", ctrl: "Only with Ctrl", shift: "Only with Shift", alt: "Only with Alt", meta: "Only with Cmd or the Windows key",
};

export const ELEMENT_NOTES: Readonly<Record<string, string>> = {
  Heading: "Heading; set `level` from 1 to 6", Fragment: "Groups content without an element of its own", RawHTML: "Shows HTML without escaping. Only for text you trust", Portal: "Shows its content in another place of the page: `Portal(to: \"#dialogs\")`",
};
