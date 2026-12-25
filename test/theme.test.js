"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { build } = require("./helpers");
const { contrast, themeCss, themeProblem, UI_COLORS, UI_TOKENS } = require("../dist/compiler/theme");

const LIB = fs.readFileSync(path.join(__dirname, "../lib/ui/index.sinth"), "utf-8").replace(/\r/g, "");
const LOOKS = path.join(__dirname, "../lib/ui/looks");
const tokens = text => Object.fromEntries([...text.matchAll(/(--ui-[\w-]+): ?"?([^;"\n]+)/g)].map(m => [m[1], m[2]]));
const modes = css => { const [light, dark = ""] = css.split("@media (prefers-color-scheme: dark)"); return { light: tokens(light), dark: tokens(dark) }; };
const PAGE = 'import * as UI from "sinth:ui"\nMain { UI.Button { "x" } UI.Card(title: "c") { "y" } }';
const css = async ui => {
  const { out } = await build({ "sinth.config.json": JSON.stringify({ ui }), "pages/index.sinth": PAGE });
  return [...out.files].filter(([k]) => k.includes("lib")).map(([, f]) => Buffer.from(f.contents).toString()).join("\n");
};

test("the token list and default colors match the library", () => {
  const used = new Set([LIB, ...fs.readdirSync(LOOKS).map(f => fs.readFileSync(path.join(LOOKS, f), "utf-8"))].join("\n").match(/--ui-[\w-]+/g));
  for (const own of ["--ui-tone", "--ui-fill"]) used.delete(own);
  assert.deepEqual([...used].sort(), [...UI_TOKENS].sort());
  const [light, dark] = LIB.slice(LIB.indexOf("style global {")).split("\n  dark {");
  for (const [text, colors] of [[light, UI_COLORS.light], [dark.slice(0, dark.indexOf("\n  }")), UI_COLORS.dark]]) for (const [name, value] of Object.entries(colors)) assert.equal(tokens(text)[name], value, name);
  for (const page of ["../docs/components/sinth-ui.md", "../skills/sinth/references/ui.md"]) {
    const text = fs.readFileSync(path.join(__dirname, page), "utf-8");
    for (const name of UI_TOKENS.filter(t => !t.startsWith("--ui-glass"))) assert.ok(text.includes(name), `${name} in ${page}`);
  }
});

test("any brand color gives readable text, links and hover states in both modes", () => {
  const steps = ["00", "55", "aa", "ff"];
  for (const r of steps) for (const g of steps) for (const b of steps) for (const neutral of [undefined, "#ff0000", "#0040ff"]) {
    const accent = `#${r}${g}${b}`;
    const theme = modes(themeCss({ accent, neutral }));
    for (const mode of ["light", "dark"]) {
      const t = { ...UI_COLORS[mode], ...theme[mode] };
      const label = `${accent} ${neutral} ${mode}`;
      assert.ok(contrast(t["--ui-accent"], t["--ui-accent-text"]) >= 4.5, label);
      assert.ok(contrast(t["--ui-accent-hover"], t["--ui-accent-text"]) >= 4.5, label + " hover");
      for (const bg of ["--ui-bg", "--ui-surface", "--ui-elevated"]) {
        assert.ok(contrast(t["--ui-accent-strong"], t[bg]) >= 4.5, `${label} link on ${bg}`);
        assert.ok(contrast(t["--ui-text"], t[bg]) >= 10, `${label} text`);
        assert.ok(contrast(t["--ui-muted"], t[bg]) >= 4.5, `${label} muted`);
      }
      assert.ok(contrast(t["--ui-border-strong"], t["--ui-elevated"]) >= 3, label + " border");
    }
    assert.equal(theme.light["--ui-accent"], accent);
  }
});

test("a theme reaches the stylesheet, and no theme adds nothing", async () => {
  const plain = await css({});
  assert.doesNotMatch(plain, /--ui-accent-strong:/);
  const themed = await css({ look: "clear", theme: { accent: { light: "#0b5a7a", dark: "#7cc7e2" }, radius: "0", density: "compact", font: "Inter, sans-serif", headingFont: "Georgia", tokens: { "--ui-bg": { light: "#fffdf8" }, "--ui-card-shadow": "0 1px 2px #000" } } });
  for (const part of [/--ui-accent: ?#0b5a7a/, /--ui-accent: ?#7cc7e2/, /--ui-space: ?0?\.8/, /--ui-font: ?Inter/, /--ui-heading-font: ?Georgia/, /--ui-bg: ?#fffdf8/, /--ui-card-shadow: ?0 1px 2px #000/]) assert.match(themed, part);
  assert.ok(themed.lastIndexOf("--ui-button-radius: var(--ui-radius)") > themed.indexOf("--ui-button-radius: 99px"));
});

test("the mode can be fixed or switched on the page", async () => {
  const dark = "#141414";
  assert.equal(await css({}), await css({ theme: { mode: "dark" } }));
  assert.match(await css({ theme: { mode: "auto" } }), /prefers-color-scheme/);
  assert.doesNotMatch(await css({ look: "facet", theme: { mode: "light" } }), /prefers-color-scheme/);
  assert.doesNotMatch(await css({ look: "facet", theme: { mode: "light" } }), new RegExp(dark));
  const fixed = await css({ look: "facet", theme: { mode: "dark" } });
  assert.doesNotMatch(fixed, /prefers-color-scheme/);
  assert.match(fixed, new RegExp(dark));
  const switched = await css({ look: "facet", theme: { mode: "switch", accent: "#ffd400" } });
  assert.match(switched, /:root:not\(\[data-theme="?light"?\]\)/);
  assert.equal(switched.match(/--ui-glass-opacity: ?74%/g).length, 2);
  assert.doesNotMatch(switched, /@media \(prefers-color-scheme: dark\) \{\s*:root \{/);
});

test("dark and light blocks of a page follow a fixed mode", async () => {
  const styles = "style { dark { main { color: \"#010203\" } } light { main { color: \"#040506\" } } }";
  const page = async (ui, source) => {
    const { out } = await build({ "sinth.config.json": JSON.stringify({ ui }), "pages/index.sinth": `${source}\n${styles}` });
    return [...out.files].filter(([k]) => k.endsWith(".css") && !k.includes("lib")).map(([, f]) => Buffer.from(f.contents).toString()).join("\n");
  };
  const library = 'import { Button } from "sinth:ui"\nMain { Button { "x" } }';
  const dark = await page({}, library);
  assert.doesNotMatch(dark, /prefers-color-scheme/);
  assert.match(dark, /min-width: ?0(px)?\)[^}]*#010203/);
  assert.match(await page({ theme: { mode: "light" } }, library), /min-width: ?0(px)?\)[^}]*#040506/);
  for (const mode of ["auto", "switch"]) assert.match(await page({ theme: { mode } }, library), /prefers-color-scheme: ?dark/);
  assert.match(await page({}, 'Main { "x" }'), /prefers-color-scheme: ?dark/, "projects without sinth:ui");
});

test("mistakes in a theme are explained", async () => {
  for (const [theme, text] of [
    [{ acent: "#fff" }, /ui\.theme\.acent.*accent/], [{ accent: "red" }, /hex color/], [{ accent: {} }, /hex color/], [{ accent: { night: "#000" } }, /hex color/],
    [{ radius: "8" }, /length/], [{ density: "toString" }, /compact/], [{ mode: "night" }, /switch/], [{ font: "a; } body { x" }, /font list/],
    [{ tokens: { "--ui-colour": "#000" } }, /--ui-colour.*--ui-bg/], [{ tokens: { "--ui-bg": "red}*{" } }, /CSS value/], [[], /object/], [null, /object/],
  ]) assert.match(themeProblem(theme), text);
  await assert.rejects(css({ theme: { accent: "red" } }), err => err.code === "E0900" && /hex color/.test(err.message));
  assert.equal(themeProblem({}), undefined);
});
