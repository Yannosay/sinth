"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { build } = require("./helpers");
const { templateFiles } = require("../dist/cli/templates");

const PAGE = 'import * as UI from "sinth:ui"\nvar bool open = false\nMain { UI.Navbar(brand: "b") { UI.Dropdown(label: "m") { UI.Button { "x" } } } UI.Panel(title: "p") { "y" } UI.Modal(title: "t", open: open) { "z" } UI.Toaster() }';
const css = async (ui, page = PAGE, extra = {}) => {
  const { out } = await build({ "sinth.config.json": JSON.stringify({ ...(ui === undefined ? {} : { ui }), ...extra }), "pages/index.sinth": page });
  return [...out.files].filter(([k]) => k.includes("lib")).map(([, f]) => Buffer.from(f.contents).toString()).join("\n");
};
const rgb = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
const mix = (a, b, share) => a.map((v, i) => v * share + b[i] * (1 - share));
const luminance = c => c.map(v => (v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4).reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0);
const contrast = (a, b) => { const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

test("plain is the default and contains no glass", async () => {
  for (const ui of [undefined, {}, { look: "plain" }]) assert.doesNotMatch(await css(ui), /backdrop-filter|ui-glass/);
});

test("each look makes its surfaces translucent, with solid fallbacks", async () => {
  for (const look of ["facet", "clear", "frosted"]) {
    const text = await css({ look, theme: { mode: "auto" } });
    assert.match(text, /\.ui-navbar:{1,2}before/, look);
    assert.match(text, /-webkit-backdrop-filter:/, look);
    assert.match(text, /[^-]backdrop-filter:/, look);
    assert.match(text, /prefers-reduced-transparency/, look);
    assert.match(text, /@supports not/, look);
    assert.match(text, /@media \(prefers-color-scheme: ?dark\)/, look);
    assert.equal(/\.ui-modal__dialog\s*\{[^}]*backdrop-filter: ?blur/.test(text), look !== "facet", look);
  }
});

test("text on glass keeps a contrast of 4.5:1 over black and over white", async () => {
  for (const look of ["facet", "clear", "frosted"]) {
    const text = await css({ look }, PAGE, { minify: false });
    const [light, dark] = [...text.matchAll(/--ui-glass-opacity: ?(\d+)%/g)].map(m => Number(m[1]) / 100);
    const last = name => { const all = [...text.matchAll(new RegExp(`${name}: ?(#[0-9a-f]{6})`, "g"))].map(m => rgb(m[1])); return [all[0], all[1]]; };
    const [lightText, darkText] = last("--ui-text"), [lightBase, darkBase] = last("--ui-elevated");
    for (const behind of [[0, 0, 0], [255, 255, 255]]) {
      assert.ok(contrast(lightText, mix(lightBase, behind, light)) >= 4.5, `${look} light`);
      assert.ok(contrast(darkText, mix(mix(darkBase, [255, 255, 255], 0.92), behind, dark)) >= 4.5, `${look} dark`);
    }
  }
});

test("glass styles of unused components are left out", async () => {
  const text = await css({ look: "facet" }, 'import { Button } from "sinth:ui"\nMain { Button { "x" } }');
  assert.doesNotMatch(text, /ui-navbar|ui-panel|ui-toast|backdrop-filter: ?blur/);
});

test("an unknown look is a config error, and every new project starts with clear", async () => {
  await assert.rejects(css({ look: "shiny" }), err => err.code === "E0900" && /"facet"/.test(err.message));
  const config = template => JSON.parse(templateFiles(template, "a", "1.0.0")["sinth.config.json"]);
  for (const template of ["starter", "minimal", "blank"]) assert.deepEqual(config(template).ui, { look: "clear" }, template);
});

test("buttons are flat and the corners setting reaches every part of the clear look", async () => {
  const text = await css({ look: "clear", theme: { radius: "0" } }, 'import { Button, Navbar } from "sinth:ui"\nNavbar(brand: "x")\nMain { Button { "x" } }');
  assert.doesNotMatch(text, /\.ui-btn--(primary|secondary|danger)[^{}]*\{[^}]*inset 0 -\d/);
  assert.match(text, /\.ui-navbar::before\s*\{[^}]*border-radius: ?var\(--ui-glass-radius\)/);
});
