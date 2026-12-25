"use strict";
const esbuild = require("esbuild");
const fs = require("fs");
const path = require("path");

const root = path.join(__dirname, "..");
const { version } = require(path.join(root, "package.json"));
const runtime = fs.readFileSync(path.join(root, "dist/runtime/index.js"), "utf-8");
const library = name => fs.readFileSync(path.join(root, "lib", name, "index.sinth"), "utf-8");
const builtins = JSON.stringify({ "sinth:ui": library("ui"), "sinth:data": library("data") });
const { UI_LOOKS, lookStyles } = require(path.join(root, "dist/compiler/looks"));
const looks = JSON.stringify(Object.fromEntries(UI_LOOKS.map(look => [look, lookStyles(look).map(name => fs.readFileSync(path.join(root, "lib/ui/looks", name + ".css"), "utf-8")).join("\n")])));

const contents = `
import { compileFiles as compile } from "./src/browser/compile";
import { themeCss, themeProblem } from "./src/compiler/theme";
export { SinthError, formatDiagnostic } from "./src/compiler/diagnostics";
export { format } from "./src/tools/format";
export { explain } from "./src/tools/codes";
export const version = ${JSON.stringify(version)};
export const runtimeSource = ${JSON.stringify(runtime)};
const looks = ${looks};
export function compileFiles(files, options = {}) {
  const problem = options.theme && themeProblem(options.theme);
  if (problem) throw new TypeError(problem);
  const look = Object.hasOwn(looks, options.look ?? "") ? looks[options.look] : "";
  return compile(files, { uiMode: options.theme?.mode, ...options, builtinStyles: { "sinth:ui": options.theme ? [look, themeCss(options.theme)].join("\\n") : look, ...options.builtinStyles }, builtins: { ...${builtins}, ...options.builtins } });
}
`;

esbuild.buildSync({
  stdin: { contents, resolveDir: root, loader: "ts", sourcefile: "sinth-browser.ts" },
  bundle: true,
  format: "esm",
  platform: "browser",
  target: "es2020",
  minify: true,
  legalComments: "none",
  outfile: path.join(root, "dist/browser/sinth.js"),
  logLevel: "warning",
});
