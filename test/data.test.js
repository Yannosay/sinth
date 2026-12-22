"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { build } = require("./helpers");
const { run } = require("./dom");

const PAGE = `import { query, request, live } from "sinth:data"
var obj users = query("/api/users", { retries: 0 })
var str result = ""
var num n = 0
var str status = ""
var bool on = true
component Feed() {
  onMount { return live("/api/live", (v) => { n = v }, (s) => { status = s }) }
  P { "feed" }
}
async function save() {
  try {
    const r = await request("/api/save", { method: "POST", body: { a: 1 } })
    result = r.ok
  } catch (e) {
    result = e.status + " " + e.message + " " + e.data.field
  }
}
Main {
  Div(id: "u") {
    if users.loading and not users.data { "loading" } elif users.error { users.error.message } else { for u in users.data { u } }
  }
  Div(id: "r") { result }
  Div(id: "n") { n + status }
  if on { Feed() }
  Button(id: "reload", onClick: users.reload()) { "r" }
  Button(id: "other", onClick: users.load("/api/other")) { "o" }
  Button(id: "save", onClick: save()) { "s" }
  Button(id: "off", onClick: on = false) { "x" }
}`;

const wait = ms => new Promise(r => setTimeout(r, ms));

function setup(answers) {
  const calls = [];
  const sources = [];
  return {
    calls, sources,
    before(window) {
      Object.assign(window, { Headers, Response });
      window.fetch = async (url, init) => {
        calls.push({ url, init });
        const answer = answers(url, calls.length);
        const { status = 200, body = null, delay = 0, type = "application/json" } = answer;
        await new Promise((resolve, reject) => {
          setTimeout(resolve, delay);
          init.signal.addEventListener("abort", () => reject(Object.assign(new Error("aborted"), { name: "AbortError" })));
        });
        return new Response(status === 204 ? null : typeof body === "string" ? body : JSON.stringify(body), { status, headers: { "content-type": type } });
      };
      window.EventSource = class {
        constructor(url) { this.url = url; this.readyState = 0; sources.push(this); }
        close() { this.closed = true; this.readyState = 2; }
      };
    },
  };
}

test("query() shows loading, data and errors, and a newer load wins", async () => {
  const env = setup((url, n) => url === "/api/other" ? { body: ["fast"] } : n === 2 ? { body: ["slow"], delay: 60 } : { body: ["Ada", "Linus"], delay: 10 });
  const app = await run(PAGE, {}, env.before);
  assert.equal(app.text("#u"), "loading");
  await wait(40);
  assert.equal(app.text("#u"), "AdaLinus");
  app.$("#reload").click();
  app.$("#other").click();
  await wait(100);
  assert.equal(app.text("#u"), "fast");
});

test("request() sends JSON and turns failures into readable errors", async () => {
  const env = setup(url => url === "/api/save" ? { status: 422, body: { message: "Name is required", field: "name" } } : { status: 500, body: "<h1>oops</h1>", type: "text/html" });
  const app = await run(PAGE, {}, env.before);
  await wait(20);
  assert.equal(app.text("#u"), "The server answered with status 500");
  app.$("#save").click();
  await wait(20);
  assert.equal(app.text("#r"), "422 Name is required name");
  const save = env.calls.filter(c => c.url === "/api/save");
  assert.equal(save.length, 1, "a POST is not retried");
  assert.equal(save[0].init.body, '{"a":1}');
  assert.equal(save[0].init.headers.get("content-type"), "application/json");
});

test("live() updates the page, reconnects after a fatal error and closes with the component", async () => {
  const env = setup(() => ({ body: [] }));
  const app = await run(PAGE, {}, env.before);
  const [source] = env.sources;
  source.readyState = 1;
  source.onopen();
  source.onmessage({ data: "7" });
  await wait(5);
  assert.equal(app.text("#n"), "7open");
  source.readyState = 2;
  source.onerror();
  await wait(5);
  assert.equal(app.text("#n"), "7closed");
  app.window.dispatchEvent(new app.window.Event("online"));
  assert.equal(env.sources.length, 2);
  app.$("#off").click();
  assert.equal(env.sources[1].closed, true);
  app.window.dispatchEvent(new app.window.Event("online"));
  assert.equal(env.sources.length, 2);
});

test("pages that load data prerender their loading state", async () => {
  const { text } = await build({ "pages/index.sinth": 'import { query } from "sinth:data"\nvar obj q = query("/api/x")\nMain { H1 { "Title" } if q.data { P { "data" } } else { P { "Loading" } } }' });
  assert.match(text("index.html"), /<h1>Title<\/h1>/);
  assert.match(text("index.html"), /Loading/);
});
