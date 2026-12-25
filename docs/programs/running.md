---
title: Programs
description: Run Sinth on its own, for scripts, tools and automation, without a website.
---

# Programs

Sinth is not only for pages. A file with statements instead of markup is a program:

```sinth
-- hello.sinth
const str name = args[0] ?? "world"

function greet(str who) -> str {
  return f"Hello, {who}!"
}

print(greet(name))
```

```bash
sinth run hello.sinth Ada
```

You get the same types, checks and error messages as in pages, `await` at the top level, and everything Node.js offers.

- `print(a, b, ...)` writes a line. `args` is the list of arguments after the file name.
- Import other `.sinth` files, TypeScript, JSON and npm packages as usual. Functions and types can be shared between a site and its programs.
- [`sinth:system`](system.md) reads and writes files, starts other programs and asks questions.
- When a program fails, the message names the Sinth file and line, and the command ends with exit code 1. `exit(2)` from `sinth:system` sets another one.

## Ways to run

```bash
sinth run report.sinth --month 12     # a file, with arguments
sinth run --watch report.sinth        # again after every change
sinth run --eval "print(2 ** 10)"     # a line
sinth run - < script.sinth            # from standard input
```

Options for Sinth, such as `--watch`, go before the file. Everything after it belongs to the program.

`sinth repl` is a prompt for trying things out. Variables, functions, types and imports stay until you leave.

## Pass a program on

```bash
sinth compile report.sinth --out report.mjs
node report.mjs
```

`compile` writes one JavaScript file that runs with Node.js alone. npm packages you import are not included; they have to be installed where it runs.

## An example

Which pages of a site are the largest?

```sinth
-- tools/sizes.sinth
import { list, readText } from "sinth:system"

type Page { str name  num size }

const folder = args[0] ?? "dist"
const Page[] pages = list(folder, true)
  .filter((file) => file.endsWith(".html"))
  .map((file) => ({ name: file, size: readText(folder + "/" + file).length }))

for page in pages.toSorted((a, b) => b.size - a.size).slice(0, 5) {
  print(page.name.padEnd(40), page.size)
}
```

`sinth check` also checks the programs of a project, and `sinth fmt` formats them.
