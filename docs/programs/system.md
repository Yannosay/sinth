---
title: The sinth:system library
description: Files, folders, other programs, input and environment variables for Sinth programs.
---

# The sinth:system library

`sinth:system` is for [programs](running.md) and [tests](testing.md). Pages run in the browser and cannot import it (E0615).

```sinth
-- backup.sinth
import { copy, exists, list, writeJson } from "sinth:system"

const target = "backup/" + new Date().toISOString().slice(0, 10)

if exists(target) { throw new Error("There is already a backup of today") }
copy("content", target)
writeJson(target + "/files.json", list("content", true))
print("Saved " + target)
```

## Files

| Function | |
|---|---|
| `readText(path)` | The text of a file |
| `writeText(path, text)` | Writes a file and creates missing folders |
| `appendText(path, text)` | Adds text at the end |
| `readJson(path)`, `writeJson(path, value)` | The same for JSON. Broken JSON is an error that names the file |
| `readLines(path)` | The lines as a list |
| `exists(path)` | Whether a file or folder is there |
| `list(folder = ".", deep = false)` | The names in a folder, sorted. With `deep`, all files below it with their paths |
| `makeFolder(path)` | Creates a folder and the ones above it |
| `copy(from, to)`, `move(from, to)` | A file or a whole folder |
| `remove(path)` | Deletes a file, or a folder with everything in it |

Paths are relative to the folder where the program was started.

## Other programs

```sinth
-- release.sinth
import { run } from "sinth:system"

const result = run("git", ["status", "--short"])
if result.code != 0 { throw new Error(result.err) }
print(result.out == "" ? "Nothing changed" : result.out)

run("npm", ["test"], { show: true })
```

`run(command, args, options)` waits for the program and returns `code`, `out` and `err`. Arguments are passed on as they are, without a shell, so a file name can never turn into a command. Options: `cwd` (folder), `env` (extra variables), `input` (text for its standard input) and `show: true`, which prints the output directly.

## Input and environment

| Function | |
|---|---|
| `await ask(question, fallback = "")` | Asks in the terminal. An empty answer gives `fallback` |
| `await readInput()` | Everything from standard input, for `cat data.txt \| sinth run tool.sinth` |
| `env(name, fallback)` | An environment variable, or `fallback` |
| `await sleep(ms)` | Waits |
| `exit(code = 0)` | Ends the program |
