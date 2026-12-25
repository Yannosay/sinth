const { test } = require("node:test");
const assert = require("node:assert/strict");
const { run } = require("./dom");

const animated = played => w => {
  w.matchMedia = () => ({ matches: false });
  w.Element.prototype.animate = function (frames, options) {
    played.push({ text: this.textContent, frames, options });
    return { cancel() {}, finished: Promise.resolve() };
  };
};
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

test("built-in transitions animate what appears and what leaves", async () => {
  const played = [];
  const { doc } = await run(`
var bool open = false
Main {
  Button(onClick: open = not open) { "toggle" }
  if open transition(move, 30) { Paragraph { "panel" } }
}`, {}, animated(played));
  const button = doc.querySelector("button");
  assert.equal(played.length, 0);
  button.click();
  assert.equal(played.length, 1);
  assert.equal(played[0].options.duration, 30);
  assert.match(played[0].frames[0].filter, /blur/);
  button.click();
  assert.equal(doc.querySelector("p").getAttribute("aria-hidden"), "true");
  await wait(80);
  assert.equal(doc.querySelector("p"), null);
});

test("rows leave a list one by one and the rest keep their order", async () => {
  const played = [];
  const { doc } = await run(`
var num[] rows = [1, 2, 3, 4]
Main {
  Button(onClick: rows = rows.filter((r) => r != 2)) { "drop" }
  Button(onClick: rows = [5, ...rows].toReversed()) { "turn" }
  for r in rows key r transition(fade, 40) { Paragraph { r } }
}`, {}, animated(played));
  const [drop, turn] = doc.querySelectorAll("button");
  drop.click();
  turn.click();
  await wait(100);
  assert.deepEqual([...doc.querySelectorAll("p")].map(p => p.textContent), ["4", "3", "1", "5"]);
});

test("without animation support a transition changes the page at once", async () => {
  const { doc } = await run(`
var bool open = true
Main { Button(onClick: open = false) { "x" } if open transition(slide) { Paragraph { "p" } } }`);
  doc.querySelector("button").click();
  assert.equal(doc.querySelector("p"), null);
});

test("an unknown transition name suggests the right one", async () => {
  await assert.rejects(run('var bool a = true\nMain { if a transition(mov) { P { "x" } } }'), /Did you mean 'move'|takes move/);
});

test("the configured page transition reaches every page and is validated", async () => {
  const { project } = require("./helpers");
  const { buildProject } = require("../dist/project/build");
  const pages = { "pages/index.sinth": 'Main { A(href: "/two") { "two" } }', "pages/two.sinth": 'Main { "two" }' };
  const text = async config => [...(await buildProject(project({ ...pages, "sinth.config.json": JSON.stringify(config) }), { write: false })).files.values()].map(f => Buffer.from(f.contents).toString()).join("\n");
  assert.match(await text({ pageTransition: "move" }), /\(["'`]move["'`]\)/);
  assert.doesNotMatch(await text({}), /\(["'`]move["'`]\)/);
  await assert.rejects(text({ pageTransition: "spin" }), /pageTransition/);
});
