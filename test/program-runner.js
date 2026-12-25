"use strict";
const fs = require("fs");
const os = require("os");
const path = require("path");
const esbuild = require("esbuild");
const { JSDOM, VirtualConsole } = require("jsdom");
const { random } = require("./program-generator");

const settle = () => new Promise(resolve => setTimeout(resolve, 3));

async function bundle(files, dist) {
  const { loadConfig } = require(path.join(dist, "project/config"));
  const { Project } = require(path.join(dist, "project/project"));
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "sinth-program-"));
  try {
    for (const [rel, contents] of Object.entries(files)) {
      const full = path.join(root, rel);
      fs.mkdirSync(path.dirname(full), { recursive: true });
      fs.writeFileSync(full, contents);
    }
    const p = new Project(root, loadConfig(root, "production").config, false);
    const page = path.join(root, "pages/index.sinth");
    const result = await esbuild.build({
      stdin: { contents: `import * as page from ${JSON.stringify(page)}; import { boot } from "sinth-runtime"; boot({ render: page.render });`, resolveDir: root },
      bundle: true, format: "iife", write: false, logLevel: "silent",
      plugins: [{
        name: "sinth",
        setup(b) {
          b.onResolve({ filter: /^sinth-runtime$/ }, () => ({ path: path.join(dist, "runtime", "index.js") }));
          b.onResolve({ filter: /^sinth-css:/ }, () => ({ path: "x", namespace: "empty" }));
          b.onLoad({ filter: /.*/, namespace: "empty" }, () => ({ contents: "", loader: "js" }));
          b.onLoad({ filter: /\.sinth$/ }, a => ({ contents: p.compile(a.path).js.replace(/s-[0-9a-z]{7}(?=[" ])/g, "scoped"), loader: "js", resolveDir: path.dirname(a.path) }));
        },
      }],
    });
    return result.outputFiles[0].text;
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
}

function snapshot(document) {
  const values = [...document.querySelectorAll("input")].map(i => i.value);
  return document.body.innerHTML.replace(/ class=""/g, "") + "\n" + JSON.stringify(values);
}

async function play(files, seed, { dist = path.join(__dirname, "..", "dist"), steps = 12, refresh = false, first = false } = {}) {
  const code = await bundle(files, dist);
  const problems = [];
  const virtualConsole = new VirtualConsole();
  virtualConsole.on("warn", m => problems.push(String(m)));
  const dom = new JSDOM("<!DOCTYPE html><body></body>", { url: "http://localhost/", runScripts: "outside-only", virtualConsole });
  const { window } = dom;
  const next = random(seed ^ 0x5f3759df);
  const trace = [];
  const stale = [];
  const check = label => {
    const before = snapshot(window.document);
    trace.push(before);
    window.sinth.update();
    const after = snapshot(window.document);
    if (before !== after) stale.push({ label, before, after });
    if (refresh) trace[trace.length - 1] = after;
  };
  try {
    window.eval(code);
    await settle();
    check("start");
    for (let i = 0; i < steps; i++) {
      const buttons = [...window.document.querySelectorAll("button")];
      if (!buttons.length) break;
      const index = first ? 0 : Math.floor(next() * buttons.length);
      buttons[index].click();
      await settle();
      check(`step ${i + 1}, button ${index}`);
    }
  } finally {
    window.close();
  }
  return { trace, stale, problems };
}

module.exports = { play };
