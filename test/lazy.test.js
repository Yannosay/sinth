const { test } = require("node:test");
const assert = require("node:assert/strict");
const { run } = require("./dom");
const { project } = require("./helpers");
const { buildProject } = require("../dist/project/build");

const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const chart = `component Chart(num n = 0) { onMount { window.connected = document.querySelector("figure") != null } onDestroy { window.gone = (window.gone ?? 0) + 1 } Figure { "chart " + n $slot } style { figure { color: "rgb(1, 2, 3)" } } }\nfunction help() { return 1 }`;

test("a lazy component appears when it is needed and stays live", async () => {
  const { doc, window, flush } = await run(`
import lazy { Chart } from "../components/Chart.sinth"
component Card(num gap = 4) {
  Chart(n: 9, class: "in")
  style { figure { marginTop: gap + "px" } }
}
var bool open = false
var num n = 1
Main { Button(onClick: open = not open) { "o" } Button(onClick: n += 1) { "n" } if open { Chart(n: n, class: "big") { Em { n } } } Section { if open { Card(class: "outer") } } }`, { "components/Chart.sinth": chart });
  const [open, more] = doc.querySelectorAll("button");
  open.click();
  assert.equal(doc.querySelector("figure"), null);
  await flush();
  assert.equal(doc.querySelector("figure").textContent, "chart 11");
  assert.ok(doc.querySelector("figure").classList.contains("big"));
  more.click();
  assert.equal(doc.querySelector("figure").textContent, "chart 22");
  open.click();
  assert.equal(doc.querySelector("figure"), null);
  open.click();
  assert.equal(doc.querySelector("figure").textContent, "chart 22");
  assert.equal(window.gone, 2);
  const inner = doc.querySelector("section figure");
  assert.ok(inner.classList.contains("in") && inner.classList.contains("outer"), inner.className);
  assert.match(inner.getAttribute("style") ?? "", /--sv-/);
});

test("the prerendered page stays until lazy parts of the first view are here", async () => {
  const seen = [];
  const { doc, window } = await run('import lazy Chart from "../components/Chart.sinth"\nMain { Input Chart(n: 3) }', { "components/Chart.sinth": chart }, w => {
    w.document.body.innerHTML = "<main><input><figure>prerendered</figure></main>";
    w.document.querySelector("input").value = "typed";
    new w.MutationObserver(() => seen.push(w.document.body.textContent)).observe(w.document.body, { childList: true, subtree: true });
  });
  await wait(20);
  assert.equal(doc.querySelector("figure").textContent, "chart 3");
  assert.deepEqual([...new Set(seen)], ["chart 3"]);
  assert.equal(doc.querySelector("input").value, "typed");
  assert.equal(window.connected, true);
  assert.equal(window.gone, undefined);
});

test("lazy components get a script of their own while their styles load with the page", async () => {
  const pages = { "components/Chart.sinth": chart + '\ncomponent Unused { "MARKER_TEXT" }', "pages/index.sinth": 'import lazy { Chart } from "../components/Chart.sinth"\nvar bool open = false\nMain { Button(onClick: open = true) { "o" } if open { Chart } }' };
  const out = await buildProject(project(pages), { write: false });
  const text = name => Buffer.from(out.files.get(name).contents).toString();
  const html = text("index.html");
  const names = [...out.files.keys()];
  const entry = names.find(n => html.includes(n) && n.endsWith(".js") && !n.includes("chunks/"));
  assert.doesNotMatch(text(entry), /chart /);
  assert.ok(names.some(n => n.includes("chunks/") && /chart /.test(text(n)) && !html.includes(n)));
  const styles = names.filter(n => n.endsWith(".css"));
  assert.ok(styles.length >= 1 && styles.every(n => html.includes(n)));
  assert.match(styles.map(text).join(""), /1, ?2, ?3|#010203/);
});

test("lazy imports of anything but components are explained", async () => {
  const says = (line, message) => assert.rejects(run(`${line}\nMain { "x" }`, { "components/Chart.sinth": chart, "lib.ts": "export const a = 1" }), message);
  await says('import lazy { help } from "../components/Chart.sinth"', /not a component/);
  await says('import lazy { Chrat } from "../components/Chart.sinth"', /no component named 'Chrat'/);
  await says('import lazy { a } from "../lib.ts"', /loads Sinth components/);
});
