"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { PassThrough } = require("node:stream");
const { spawn } = require("node:child_process");
const { makeProject } = require("./helpers");
const { listenForKeys } = require("../dist/cli/keys");

const BIN = path.join(__dirname, "../bin/sinth.js");

async function until(check, what, ms = 15000) {
  const end = Date.now() + ms;
  for (;;) {
    const value = await check();
    if (value) return value;
    if (Date.now() > end) assert.fail(`Waited too long for ${what}`);
    await new Promise(done => setTimeout(done, 40));
  }
}

test("the dev server starts again with a changed config, on the same address", async t => {
  const root = makeProject({ "pages/index.sinth": "title = \"a\"\nMain { \"first\" }", "sinth.config.json": "{ \"edition\": 6 }" });
  const child = spawn(process.execPath, [BIN, "dev", "--port", "0"], { cwd: root, env: { ...process.env, NO_COLOR: "1", SINTH_NO_UPDATE_CHECK: "1" } });
  t.after(() => child.kill());
  let out = "";
  child.stdout.on("data", d => (out += d));
  child.stderr.on("data", d => (out += d));
  const url = await until(() => /Local: +(http:\S+)/.exec(out)?.[1], "the address");
  const page = async () => (await fetch(url)).text();
  await until(async () => (await page()).includes("first"), "the first page");
  assert.doesNotMatch(await page(), /<html lang="de"/);
  assert.doesNotMatch(out, /for shortcuts/, "no shortcuts without a terminal");

  fs.writeFileSync(path.join(root, "sinth.config.json"), "{ \"edition\": 6, }");
  await until(() => /E0901/.test(out), "the mistake in the config");
  assert.match(await page(), /first/, "the old server keeps running");

  fs.writeFileSync(path.join(root, "sinth.config.json"), "{ \"edition\": 6, \"headers\": { \"/*\": { \"X-Try\": \"1\" } }, \"redirects\": { \"/old\": \"/\" } }");
  await until(() => /changed, starting again[\s\S]*Local: +http/.test(out), "the restart");
  assert.equal([...out.matchAll(/Local: +(http:\S+)/g)].at(-1)[1], url);
  assert.equal((await fetch(new URL("old", url), { redirect: "manual" })).status, 301);

  fs.writeFileSync(path.join(root, "pages/index.sinth"), "title = \"a\"\nMain { \"second\" }");
  await until(async () => (await page()).includes("second"), "the changed page after the restart");
});

test("keys control the dev server in a terminal", async () => {
  const input = Object.assign(new PassThrough(), { isTTY: true, setRawMode: () => input });
  const saved = { stdin: Object.getOwnPropertyDescriptor(process, "stdin"), tty: Object.getOwnPropertyDescriptor(process.stdout, "isTTY"), ci: process.env.CI, log: console.log };
  const lines = [];
  const calls = [];
  Object.defineProperty(process, "stdin", { value: input, configurable: true });
  Object.defineProperty(process.stdout, "isTTY", { value: true, configurable: true });
  delete process.env.CI;
  console.log = (text = "") => lines.push(text);
  try {
    listenForKeys(() => ({ url: "http://localhost:3000/", rebuild: () => calls.push("build") }), async () => void calls.push("restart"));
    for (const key of ["b", "r", "x", "u", "h"]) input.write(key);
    await new Promise(done => setTimeout(done, 30));
  } finally {
    console.log = saved.log;
    Object.defineProperty(process, "stdin", saved.stdin);
    if (saved.tty) Object.defineProperty(process.stdout, "isTTY", saved.tty);
    else delete process.stdout.isTTY;
    if (saved.ci !== undefined) process.env.CI = saved.ci;
    input.destroy();
  }
  assert.deepEqual(calls, ["build", "restart"]);
  const text = lines.join("\n");
  assert.match(text, /http:\/\/localhost:3000\//);
  for (const word of ["shortcuts", "open the site", "build everything", "restart the server", "clear the screen", "quit"]) assert.match(text, new RegExp(word));
});
