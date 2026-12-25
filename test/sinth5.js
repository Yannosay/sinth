"use strict";
const fs = require("fs");
const path = require("path");
const esbuild = require("esbuild");
const { JSDOM } = require("jsdom");

const ROOT = path.join(__dirname, "fixtures/sinth5");
const STEPS = {
  "index.sinth": [
    ["click", ".more"], ["click", ".add"], ["click", ".card:last-of-type .add"], ["type", "#q", "l"], ["type", "#q", "zzz"], ["type", "#q", ""], ["check", "#cheapest"],
    ["click", ".plus"], ["click", ".plus"], ["click", ".minus"], ["click", ".more"], ["click", "#clear"], ["type", "#q", "chair"],
  ],
  "forms.sinth": [
    ["type", "#name", "Kim"], ["type", "#age", "41"], ["pick", "#color", "blue"], ["check", "[value=fast]"], ["check", "[value=gift]"], ["check", "[value=fast]"], ["check", "[value=s]"],
    ["press", "#name", "a"], ["press", "#name", "Enter"], ["submit", "form"], ["click", "#later"], ["submit", "form"],
  ],
};

const tidy = text => text.replace(/<!--[\s\S]*?-->/g, "").replace(/-[A-Z0-9]{8}(?=\.(?:js|css))/g, "-HASH").replace(/\bs[0-9a-f]{6,8}\b/g, "SCOPE").replace(/data-s-[\w-]+/g, "data-s-SCOPE").replace(/\bs-[a-z0-9]{7}\b/g, "s-SCOPE").replace(/--sv-[a-z0-9]{5}-/g, "--sv-SCOPE-");

function act(window, [kind, selector, value]) {
  const node = window.document.querySelector(selector);
  const send = (type, Kind = window.Event, more = {}) => node.dispatchEvent(new Kind(type, { bubbles: true, cancelable: true, ...more }));
  if (!node) throw new Error(`Nothing matches ${selector}`);
  if (kind === "click" || kind === "check") node.click();
  if (kind === "type") {
    node.value = value;
    send("input");
  }
  if (kind === "pick") {
    node.value = value;
    send("change");
  }
  if (kind === "press") send("keydown", window.KeyboardEvent, { key: value });
  if (kind === "submit") send("submit");
}

async function observe(packageRoot) {
  const load = file => require(path.join(packageRoot, "dist", file));
  const { loadConfig } = load("project/config");
  const { Project } = load("project/project");
  const { buildProject } = load("project/build");
  const { config } = loadConfig(ROOT, "production");
  config.minify = false;
  const project = new Project(ROOT, config, false);
  const out = await buildProject(project, { write: false });
  const names = [...out.files.keys()].map(tidy);
  const seen = { files: names.filter(name => !name.startsWith("_sinth/chunks/")).sort(), warnings: out.warnings.length, texts: {}, steps: {} };
  for (const [name, file] of out.files) {
    if (/\.(html|xml|txt)$|^_/.test(name) && !name.startsWith("_sinth/")) seen.texts[name] = tidy(Buffer.from(file.contents).toString("utf-8")).split(/\r?\n/);
  }
  for (const [page, steps] of Object.entries(STEPS)) seen.steps[page] = await play(project, packageRoot, page, steps);
  return seen;
}

async function play(project, packageRoot, page, steps) {
  const bundle = await esbuild.build({
    stdin: { contents: `import * as page from ${JSON.stringify(path.join(ROOT, "pages", page))}; import { boot } from "sinth-runtime"; boot({ render: page.render, state: page.state, restore: page.restore });`, resolveDir: ROOT },
    bundle: true, format: "iife", write: false, logLevel: "silent",
    plugins: [{
      name: "sinth",
      setup(build) {
        build.onResolve({ filter: /^sinth-runtime$/ }, () => ({ path: path.join(packageRoot, "dist/runtime/index.js") }));
        build.onResolve({ filter: /^sinth-css:/ }, () => ({ path: "x", namespace: "empty" }));
        build.onLoad({ filter: /.*/, namespace: "empty" }, () => ({ contents: "", loader: "js" }));
        build.onLoad({ filter: /\.sinth$/ }, a => ({ contents: project.compile(a.path).js, loader: "js", resolveDir: path.dirname(a.path) }));
      },
    }],
  });
  const { window } = new JSDOM("<!DOCTYPE html><body></body>", { url: "https://shop.example.com/", runScripts: "outside-only", pretendToBeVisual: true });
  const settle = () => new Promise(resolve => setTimeout(resolve, 5));
  const look = () => tidy(window.document.body.innerHTML);
  window.eval(bundle.outputFiles[0].text);
  await settle();
  const seen = [look()];
  for (const step of steps) {
    act(window, step);
    await settle();
    seen.push(`${step.join(" ")}: ${look()}`);
  }
  window.close();
  return seen;
}

module.exports = { observe, RECORD: path.join(ROOT, "recorded-with-5.10.1.json") };

if (require.main === module) {
  const packageRoot = process.argv[2];
  const { version } = JSON.parse(fs.readFileSync(path.join(packageRoot, "package.json"), "utf-8"));
  if (version !== "5.10.1") throw new Error(`The record belongs to Sinth 5.10.1, not ${version}`);
  observe(packageRoot).then(seen => fs.writeFileSync(module.exports.RECORD, JSON.stringify(seen, null, 1) + "\n"));
}
