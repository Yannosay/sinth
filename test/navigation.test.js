"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("path");
const esbuild = require("esbuild");
const { JSDOM } = require("jsdom");
const { build } = require("./helpers");

const page = (title, css = "") => `<!DOCTYPE html><html><head><meta name="generator" content="Sinth"><title>${title}</title>${css && `<link rel="stylesheet" href="${css}">`}</head><body><main>${title}</main><a id="b" href="/b">b</a><a id="c" href="/c">c</a></body></html>`;
const PAGES = { "/": page("a", "/a.css"), "/b": page("b", "/b.css"), "/c": page("c", "/c.css") };
const bundle = esbuild.buildSync({ entryPoints: [path.join(__dirname, "..", "dist", "runtime", "router.js")], bundle: true, format: "iife", write: false, logLevel: "silent" }).outputFiles[0].text;
const tick = (ms = 5) => new Promise(done => setTimeout(done, ms));

async function open() {
  const { window } = new JSDOM(PAGES["/"], { url: "http://localhost/", runScripts: "outside-only", pretendToBeVisual: true });
  const scrolls = [];
  window.scrollTo = to => scrolls.push(to);
  window.fetch = async url => ({ ok: true, headers: new Map([["content-type", "text/html"]]), clone() { return this; }, text: async () => PAGES[new URL(url).pathname] });
  window.eval(bundle);
  const { document } = window;
  const sheets = () => [...document.querySelectorAll("link[rel=stylesheet]")].map(l => l.getAttribute("href") + (l.media ? " " + l.media : ""));
  return { window, document, scrolls, sheets, text: () => document.querySelector("main").textContent, loaded: href => document.querySelector(`link[href="${href}"]`).dispatchEvent(new window.Event("load")) };
}

test("the shown page keeps its styles, title and address until the next one is loaded", async () => {
  const app = await open();
  app.document.getElementById("b").click();
  await tick();
  assert.deepEqual(app.sheets(), ["/a.css", "/b.css not all"]);
  assert.deepEqual([app.text(), app.document.title, app.window.location.pathname], ["a", "a", "/"]);
  app.loaded("/b.css");
  await tick();
  assert.deepEqual(app.sheets(), ["/b.css"]);
  assert.deepEqual([app.text(), app.document.title, app.window.location.pathname], ["b", "b", "/b"]);
  assert.deepEqual({ ...app.scrolls.at(-1) }, { left: 0, top: 0, behavior: "instant" });
});

test("a newer click replaces a page that is still loading and leaves nothing of it behind", async () => {
  const app = await open();
  app.document.getElementById("b").click();
  await tick();
  app.document.getElementById("c").click();
  await tick();
  app.loaded("/b.css");
  await tick();
  assert.deepEqual([app.text(), ...app.sheets()], ["a", "/a.css", "/c.css not all"]);
  app.loaded("/c.css");
  await tick();
  assert.deepEqual([app.text(), app.window.location.pathname, ...app.sheets()], ["c", "/c", "/c.css"]);
});

test("returning to the shown page while another one loads stays on it", async () => {
  const app = await open();
  app.document.getElementById("b").click();
  await tick();
  app.window.dispatchEvent(new app.window.PopStateEvent("popstate", { state: null }));
  app.loaded("/b.css");
  await tick();
  assert.deepEqual([app.text(), app.window.location.pathname, ...app.sheets()], ["a", "/", "/a.css"]);
});

test("only pages with images or animations load the part that carries them over", async () => {
  const scripts = async source => {
    const { out } = await build({ "pages/index.sinth": source });
    return [...out.files].filter(([name]) => name.endsWith(".js")).map(([, file]) => Buffer.from(file.contents).toString()).join("\n");
  };
  const counter = "var num n = 0\nMain { Button(onClick: n += 1) { n } }";
  assert.doesNotMatch(await scripts(counter), /getAnimations/);
  assert.match(await scripts(counter + "\nstyle { button { animation: \"turn 1s\" } }"), /getAnimations/);
});
