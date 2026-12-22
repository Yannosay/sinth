# Sinth Runtime Exception

Copyright (c) Yannosay Productions

This is an additional permission under section 7 of the GNU Affero General Public License, version 3 (the "AGPL"), which covers Sinth. It applies to every version of Sinth published by Yannosay Productions.

## Definitions

- **"Runtime Code"** means the files in `src/runtime/` and `lib/` of Sinth, and those files of `src/server/` and `src/deploy/` that `sinth build` places in a deployable server or Worker (such as `server.mjs` and `worker.js`), in source or compiled form, including copies that the Sinth compiler places in its output, and any code that the Sinth compiler generates from your input.
- **"Output"** means the files written by the Sinth compiler and its commands (for example `sinth build`, `sinth dev`, `sinth preview` and `sinth deploy`, or the `compileFiles` API): HTML, CSS, JavaScript and other assets, together with any Runtime Code they contain.
- **"Your Input"** means the `.sinth` files, components, styles, scripts and other files that the compiler processes, other than Sinth itself.

## Permission

You may use, copy, modify, distribute, sublicense and sell Output produced from Your Input, including the Runtime Code it contains, under terms of your choice. You are not required to apply the AGPL to the Output, to provide its source code, or to include the AGPL with it.

This holds whether the Output was produced by an unmodified or a modified version of the Sinth compiler, provided the Runtime Code in the Output has not been modified in a way that turns the Output into a copy or substantial portion of the Sinth compiler, command-line tools, dev server or editor tooling.

## Scope

This exception does not change the license of Sinth itself. The compiler, command-line tools, dev server, browser build of the compiler, editor extensions and all other parts of Sinth remain under the AGPL when you use, modify or distribute them.

Your Input remains yours, under whatever license you choose.

If you modify Sinth, you may extend this exception to your modified version, or remove it.
