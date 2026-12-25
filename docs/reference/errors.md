---
title: Error reference
description: Every error and warning code, what it means and what to do.
---

# Error reference

Codes with an `E` stop a build, codes with a `W` are warnings. The terminal explains each of them, often with an example:

```bash
sinth explain E0302
```

A comment turns a warning off for the next line: `-- sinth-ignore W0301: the text comes from our own editors`.

## Reading a file

| Code | What it means | What to do |
|---|---|---|
| E0001 | A character, string, number or comment that Sinth cannot read | Look for a missing quote or a character that does not belong there. |
| E0003 | A pattern that is not closed, has unknown flags or that the pattern engine rejects | The message says what is wrong with the pattern. |
| E0100 | The text does not follow Sinth's syntax | The message names what was expected. The mistake is often one line above, such as a missing `}`. |
| E0102 | A reserved word used as a name | Choose another name. |
| E0103 | The left side of an assignment is not something that can be assigned to | Assign to a variable, a field or a list entry. |
| E0104 | The old `page` keyword | Delete the line. A file in `pages/` is a page. |

## Names, types and markup

| Code | What it means | What to do |
|---|---|---|
| E0201 | Unknown type | Use `str`, `num`, `bool`, `obj`, `any`, `fn`, or declare it with `type`. |
| E0202 | A name is declared twice in the same place | Rename one of them. |
| E0203 | A type contains itself without an end, so no value could ever fit | Make the field optional or a list. |
| E0204 | A variable is used in its own declaration, before it has a value | Give the new variable another name than the outer one. |
| E0205 | `provide` or `inject` in a place where it has no meaning | Write `provide` in a page or component, and `inject` in a component inside it. [More](../components/components.md) |
| E0210 | `persist` outside of page or component state | Use `persist` with a `var` of a page or a component. |
| E0301 | An element or component with this name does not exist here | Check the spelling, or import the component. |
| E0302 | A name that was never declared or imported | Declare it with `var` or `const`, or import it. For a global of another script, write `extern name`. |
| E0303 | `Html.Name` with something that is not a built-in element | `Html.` only works with elements such as `Html.Button`. |
| E0310 | `$slot` outside of a component | Write `$slot` in the component that shows the content. [More](../components/slots.md) |
| E0311 | An argument or a slot that does not exist | The message lists what the function or component takes. |
| E0312 | The same parameter is passed twice | Remove one of them. |
| E0313 | A positional argument after a named one | Put positional arguments first. |
| E0314 | More arguments than the function takes | Remove the extra ones, or add a parameter to the function. |
| E0315 | A required argument is missing | Pass it, or give the parameter a default value. |
| E0316 | Named arguments for a JavaScript function | JavaScript functions take their arguments in order. |
| E0317 | Content takes a value with `with` that the component does not give | In the component, pass it with `$slot(name: value)`. [More](../components/slots.md) |
| E0320 | A heading level outside of 1 to 6 | Write `Heading(level: 2)`. [More](../production/accessibility.md) |
| E0330 | An element has both `html` and children | Use one of them. |
| E0331 | Children in an element that cannot have any, such as `Input` or `Image` | Put the text next to the element. |
| E0332 | The element needs an attribute that is missing | The message names it. |
| E0333 | `...` on a plain element | Write the attributes one by one. Spreading works for components. |
| E0334 | An event handler written as HTML text | Use a Sinth event. |
| E0336 | `Portal` with an attribute other than `to` | Put other attributes on an element inside the portal. |
| E0340 | `model` or `bind` without a variable | Two-way binding writes to the value, so it needs a variable, a field or a list entry. [More](../language/forms.md) |
| E0341 | `ref` without a variable | Declare `var obj box = null` and write `ref: box`. |
| E0350 | An event handler that is not a function | Write the code to run, or the name of a function. |
| E0351 | An event handler written as a string | Write the code without quotes. |
| E0352 | An event handler that is a plain value such as a number | Write code, for example `onClick: count += 1`. |
| E0360 | A required parameter of a component is missing | Pass it, or give the parameter a default value or a `?` type. |
| E0370 | A function that returns markup is used as a value | Call it inside of markup. |
| E0371 | A component is called like a function | Use it as markup. |
| E0372 | A function is used as text | Call it. |
| E0380 | A `void` function returns a value | Remove the value, or change the type after `->`. |
| E0390 | An assignment to a parameter | Copy it into a variable, or declare it with `bind` for two-way binding. |
| E0391 | An assignment to a constant | Declare it with `var` when it changes. |
| E0392 | An assignment to a computed value | Change the variables it is computed from. |
| E0393 | An assignment to a function, component or namespace | Use another name for the variable. |
| E0394 | An assignment to the variable of a loop | Change the list. |
| E0400 | Values of these types cannot be combined like this, or a style block has invalid syntax | Convert one side first, or correct the style. |
| E0401 | Values of different types are compared, or SCSS is used without the `sass` package | Convert one side with `Number(...)` or `String(...)`, or run `npm install -D sass`. |
| E0402 | The SCSS of a style block has an error | The message comes from the SCSS compiler. |
| E0403 | A value of the wrong type | Convert the value or change the declared type. |
| E0404 | A text that is not one of the values of its type | The message lists the values. [More](../language/variables.md) |
| E0405 | A field that the type does not have | Check the spelling, or add the field to the type. [More](../language/variables.md) |
| E0406 | A required field of the type is missing | Add it, or make the field optional with `?`. [More](../language/variables.md) |
| E0500 | JavaScript with a syntax error in a `script` block | The message comes from the JavaScript parser. |
| E0501 | `import` in the `script` block of a component | Put the import at the top of the .sinth file. |

## Imports and data

| Code | What it means | What to do |
|---|---|---|
| E0600 | A .sinth file that does not exist | Check the path. |
| E0601 | An imported file or package that cannot be found | Check the path, or install the package. |
| E0602 | An import that the module does not export | The message lists what it exports. |
| E0603 | A named import from a file without named exports | Import it with a name: `import data from "./data.json"`. |
| E0604 | A file without a default component | Name the component like the file, or write `import { Name } from "..."`. |
| E0605 | An unknown built-in library | Built in are `sinth:ui`, `sinth:data`, `sinth:desktop`, `sinth:env`, `sinth:system` and `sinth:test`. |
| E0606 | A JSON file with a mistake | The message names the place. |
| E0607 | A variable of `sinth:env` that is not set or does not start with `PUBLIC_` | Everything in `sinth:env` ends up in the browser, so only names with `PUBLIC_` are allowed. Secrets belong in `functions/`. [More](../full-stack/environment.md) |
| E0608 | A page is imported | Move what you share into a component file. |
| E0609 | Files import each other in a circle | Move the shared part into a file of its own. |
| E0610 | A namespace used as a value | Use one of its exports, such as `UI.Button`. |
| E0611 | A namespace called `Html` | Choose another name; `Html.` means the built-in elements. |
| E0612 | A module that runs during the build failed or returned something other than plain data | Return text, numbers, lists and objects. [More](../full-stack/data-fetching.md) |
| E0613 | `import lazy` of something that is not a component | Load other modules with `await import("./file")` when you need them. |
| E0614 | A program contains a function that returns markup | Programs have no page to show it on. Move the function into a component file. |
| E0615 | `sinth:system` or `sinth:test` in a page | Pages run in the browser. Read files at build time with a `?build` import. |
| E0616 | The program could not start | The message comes from Node.js. |
| E0617 | `import fetch` with an address that is not allowed, or a request that failed | Use an https address without a password. Check that it answers with JSON or text. [More](../full-stack/data-fetching.md) |
| E0618 | Saved data is missing or was changed by hand | Run `sinth fetch` and commit `sinth.lock.json` together with `fetched/`. [More](../full-stack/data-fetching.md) |
| E0619 | Imported data does not fit the type in the import | Correct the data, or mark the field as optional with `?`. [More](../full-stack/data-fetching.md) |

## Pages

| Code | What it means | What to do |
|---|---|---|
| E0700 | Metadata such as `title` that is not known during the build | Use constants, build data or route parameters. [More](../language/metadata.md) |
| E0701 | Metadata that is an object or a list | Write text or a number. [More](../language/metadata.md) |
| E0710 | A page with `[name]` in its path that does not say which pages to build | Add `paths = [...]`, or render it for each request with a `.server` file. [More](../getting-started/pages-and-routing.md) |
| E0711 | `paths` is not a list that is known during the build | Read the data with a `?build` import. [More](../getting-started/pages-and-routing.md) |
| E0712 | A value in `paths` is missing, invalid or there twice | Every entry needs a value for each `[name]`. [More](../getting-started/pages-and-routing.md) |
| E0713 | `paths` in a page without `[name]`, or in one rendered for each request | Remove `paths`. [More](../getting-started/pages-and-routing.md) |
| E0714 | An invalid name between `[` and `]` | Use letters, numbers and `_`. |
| E0715 | A `.server` file for the 404 page | The 404 page is always a static file. [More](../full-stack/pages-on-request.md) |
| E0716 | A `.server` file without a `load` function | Export `load`. [More](../full-stack/pages-on-request.md) |
| E0717 | A page for each request on a host that only serves files | Choose another `platform`, or remove the `.server` file. [More](../full-stack/pages-on-request.md) |
| E0718 | A `.server` file imported in the browser | Its code stays on the server. Return what the page needs from `load`. [More](../full-stack/pages-on-request.md) |

## Building

| Code | What it means | What to do |
|---|---|---|
| E0800 | Bundling failed | Often a package is not installed: run `npm install`. |
| E0801 | The output folder was not created by Sinth | Sinth does not empty folders it does not know. Choose another `outDir` or empty it yourself. |
| E0802 | There are no pages and no custom elements | Create one with `sinth new page index`. |
| E0803 | A file in `functions/` could not be built | The message names the mistake. [More](../full-stack/functions.md) |
| E0805 | The port is taken | Stop the other program, or pass `--port`. |
| E0806 | A page is larger than `budgets` allows | `sinth build --report` lists what is in it. [More](../tooling/configuration.md) |
| E0807 | A package with a license that `policy` does not allow | Replace the package, or allow the license. [More](../production/company-use.md) |
| E0808 | A page loads something from a host that `policy` does not allow | Serve the file yourself, or allow the host. [More](../production/company-use.md) |
| E0899 | A mistake in the compiler itself | Please report it with the file that causes it: https://github.com/Yannosay/sinth/issues |

## Configuration

| Code | What it means | What to do |
|---|---|---|
| E0900 | An option in the config with an invalid value | The message lists what is allowed. [More](../tooling/configuration.md) |
| E0901 | `sinth.config.json` is not valid JSON | Look for a missing comma or quote, or a comma after the last entry. JSON has no comments. |
| E0902 | `outDir` is the project folder itself | Choose a folder such as `dist`, because it is emptied before each build. |
| E0903 | `srcDir` does not exist | Create the folder or correct the path. |

## Publishing

| Code | What it means | What to do |
|---|---|---|
| E1000 | There is no build to preview or serve | Run `sinth build`. [More](../production/build.md) |
| E1100 | An argument that is not safe to pass to another program | Use letters, numbers, dashes and dots. |
| E1101 | An invalid project name for the host | Use 2 to 58 lowercase letters, numbers and dashes. |
| E1102 | An invalid branch name | Use letters, numbers, `/`, `-`, `_` and `.`. |
| E1103 | An invalid Cloudflare account id | Copy the 32 characters from the Cloudflare dashboard. |
| E1104 | There is nothing to deploy | Run `sinth build` for the same `platform`, or leave out `--skip-build`. [More](../production/deploy.md) |
| E1105 | The upload failed | The output above comes from the host's own tool. Often you are not signed in. [More](../production/deploy.md) |
| E1106 | `sinth deploy` cannot upload to this platform | Upload the output folder with the tool of your host. [More](../production/deploy.md) |
| E1107 | Cloudflare could not be reached to set up a custom domain | Sign in, or set `CLOUDFLARE_API_TOKEN`. [More](../production/deploy.md) |
| E1108 | A custom domain could not be set up | The site itself is deployed. Correct the cause and deploy again. [More](../production/deploy.md) |

## Command line

| Code | What it means | What to do |
|---|---|---|
| E1200 | An unknown option or command | `sinth help <command>` lists all options. |
| E1201 | An option without its value | Write the value after it, such as `--port 4000`. |
| E1202 | An option with a value of the wrong kind | The message says what is expected. |
| E1210 | The program file is missing or cannot be used | Write `sinth run hello.sinth`. |
| E1211 | A file that `sinth fmt` cannot format safely | The file was not changed. Please report it: https://github.com/Yannosay/sinth/issues |
| E1220 | An unknown error code | Codes look like E0302 or W0310. |
| E1300 | An invalid path for a new page | Use letters, numbers, `-`, `_`, `/` and `[name]`. |
| E1301 | An invalid component name | Start with a capital letter, such as `ProductCard`. |
| E1302 | `sinth new` without a kind or a name | Write `sinth new page about` or `sinth new component ProductCard`. |
| E1303 | The file already exists | Choose another name. |
| E1304 | An unknown template | Choose `starter`, `minimal` or `blank`. |
| E1305 | Files of the project would be overwritten | Choose another folder, or pass `--force`. |
| E1310 | The Sinth skill is missing from the installed package | Install Sinth again. |

## Desktop

| Code | What it means | What to do |
|---|---|---|
| E1400 | The project already has a desktop app | Pass `--force` to write `src-tauri/` again. [More](../full-stack/desktop.md) |
| E1401 | An invalid app name or identifier | Identifiers look like `com.acme.orders`. |
| E1402 | The app icons could not be created | Put a square PNG in `public/`. |
| E1403 | The project has no desktop app yet | Run `sinth desktop init`. [More](../full-stack/desktop.md) |
| E1404 | Rust is not installed | Install it from https://rustup.rs. [More](../full-stack/desktop.md) |
| E1405 | The desktop build failed | The output above comes from Tauri. [More](../full-stack/desktop.md) |

## Warnings

| Code | What it means | What to do |
|---|---|---|
| W0101 | Markup outside of a component in a file that is not a page | It is never shown. Move it into a component or into `pages/`. |
| W0201 | The old type `int` | Write `num`. |
| W0202 | `replace` with a text changes only the first match | Use `replaceAll`, or a pattern. |
| W0301 | HTML from a variable is shown without escaping | Make sure it does not come from visitors, or clean it first. [More](../production/security.md) |
| W0302 | An event name that looks like a typo | The message suggests the right one. |
| W0310 | An unknown parameter, which is passed to the root element | Check the spelling. |
| W0311 | A plain element in a file that uses `sinth:ui` components with the same name | Import the component as well, or write `Html.Button`. This is a hint and never fails a check. [More](../components/sinth-ui.md) |
| W0331 | Children in an element that cannot have any; they are ignored | Put them next to the element. |
| W0401 | `null` for a type that does not allow it | Write the type with `?`. |
| W0403 | A default value that does not fit the type of its parameter | Change the default or the type. |
| W0402 | A `match` that does not handle every value of the type | Add the missing arms, or an `else` arm. [More](../language/conditionals.md) |
| W0800 | A warning of the bundler | The message names the place. |
| W0810 | `functions/` on a platform that cannot run it | Choose a `platform` with server code. [More](../full-stack/functions.md) |
| W0811 | Redirects or headers that the platform cannot apply | Set them at your host. |
| W0812 | `errorReporting` without the Sinth server | Set an address that receives the reports. [More](../production/self-hosting.md) |
| W0813 | A page for each request on a platform that cannot render it | Choose a `platform` with server code. [More](../full-stack/pages-on-request.md) |

## Accessibility

With `"accessibility": "error"` in the [configuration](../tooling/configuration.md), these are errors with an `E`. [What Sinth checks](../production/accessibility.md)

| Code | What it means | What to do |
|---|---|---|
| W1501 | An image without a text alternative | Describe it with `alt`, or write `alt: ""` when it is only decoration. |
| W1502 | A button or link without a name | Add text, or `ariaLabel` when it only shows an icon. |
| W1503 | A form field without a label | Put it inside of a `Label`, or add `ariaLabel`. A placeholder is not a label. |
| W1504 | An `IFrame` without a title | Say what it contains with `title`. |
| W1505 | The same `id` twice on a page | Labels, links and scripts only find the first one, so give each element its own. |
| W1506 | A positive `tabIndex` | Use `tabIndex: 0` and put the elements in the right order. |
| W1507 | A click handler on an element that the keyboard cannot reach | Use a `Button` or a `Link`. |
| W1508 | A heading level is skipped | Use the next level and change the size with a style. |
| W1509 | An unknown `aria-` attribute | Check the spelling. |
