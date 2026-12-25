"use strict";
const { spawnSync } = require("child_process");
const fs = require("fs");
const path = require("path");

const dir = path.join(__dirname, "..", "test");
const wanted = process.argv.slice(2).map(name => path.basename(name).replace(/\.test\.js$/, ""));
const files = fs.readdirSync(dir).filter(f => f.endsWith(".test.js") && (!wanted.length || wanted.includes(f.slice(0, -8)))).map(f => path.join(dir, f));
if (!files.length) {
  console.error(`No test file named ${wanted.join(", ")}`);
  process.exit(1);
}
const result = spawnSync(process.execPath, ["--test", ...files], { stdio: "inherit" });
process.exit(result.status ?? 1);
