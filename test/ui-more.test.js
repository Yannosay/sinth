"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { run } = require("./dom");

const start = async (names, state, body, before) => {
  const app = await run(`import { ${names} } from "sinth:ui"\n${state}\nMain {\n${body}\n}`, {}, before);
  const { doc, window, flush } = app;
  const all = s => [...doc.querySelectorAll(s)];
  const key = async (el, name, init = {}) => {
    const event = new window.KeyboardEvent("keydown", { key: name, bubbles: true, cancelable: true, ...init });
    el.dispatchEvent(event);
    await flush();
    await flush();
    return event;
  };
  const type = async (el, value) => {
    el.value = value;
    el.dispatchEvent(new window.Event("input", { bubbles: true }));
    await flush();
  };
  const click = async el => {
    el.click();
    await flush();
    await flush();
  };
  return { ...app, all, key, type, click, state: () => doc.querySelector("#state").textContent };
};

test("NumberField steps, stays in range and avoids rounding errors", async () => {
  const { $, all, click, state } = await start("NumberField", "var any n = 0.1", 'NumberField(label: "N", value: n, min: 0, max: 0.4, step: 0.1, hint: "h")\nButton(id: "clear", onClick: n = null) { "c" }\nParagraph(id: "state") { String(n) }');
  const [down, up] = all(".ui-number__step");
  await click(up);
  await click(up);
  assert.equal(state(), "0.3");
  await click(up);
  assert.equal(up.disabled, true);
  assert.equal(state(), "0.4");
  for (let i = 0; i < 4; i++) await click(down);
  assert.equal(state(), "0");
  assert.equal(down.disabled, true);
  await click($("#clear"));
  await click(up);
  assert.equal(state(), "0");
  assert.equal($("input").getAttribute("aria-describedby"), $(".ui-field__hint").id);
});

test("Slider and Segmented report their value", async () => {
  const { $, all, type, click, state } = await start("Slider, Segmented", 'var num v = 20\nvar str view = "day"', 'Slider(label: "Volume", value: v, min: 10, max: 50, format: (n) => n + " %")\nSegmented(label: "View", value: view, options: ["day", { value: "week", label: "Week" }])\nParagraph(id: "state") { typeof v + v + view }');
  assert.equal($(".ui-slider__input").style.getPropertyValue("--ui-fill"), "25%");
  await type($(".ui-slider__input"), "30");
  assert.equal($(".ui-slider__value").textContent, "30 %");
  assert.equal($(".ui-slider__input").getAttribute("aria-valuetext"), "30 %");
  const radios = all("[type=radio]");
  assert.equal(radios[0].name, radios[1].name);
  assert.equal(radios[0].checked, true);
  await click(radios[1]);
  assert.equal(state(), "number30week");
  assert.equal(radios[0].checked, false);
});

test("Combobox filters, moves by keyboard and picks", async () => {
  const { $, all, key, type, click, window, flush, state } = await start("Combobox", 'var str c = "de"', 'Combobox(label: "Country", value: c, name: "country", options: [{ value: "at", label: "Österreich" }, { value: "de", label: "Deutschland" }, { value: "ch", label: "Schweiz" }])\nParagraph(id: "state") { c }');
  const input = $("[role=combobox]");
  assert.equal(input.value, "Deutschland");
  await click(input);
  assert.equal(all("[role=option]").length, 3);
  assert.equal(input.getAttribute("aria-activedescendant"), all("[role=option]")[1].id);
  await type(input, "oster");
  assert.deepEqual(all("[role=option]").map(o => o.textContent), ["Österreich"]);
  const enter = await key(input, "Enter");
  assert.equal(enter.defaultPrevented, true);
  assert.equal(state(), "at");
  assert.equal(input.value, "Österreich");
  assert.equal($("[type=hidden]").value, "at");
  assert.equal($("[role=listbox]"), null);
  await key(input, "ArrowDown");
  await key(input, "ArrowUp");
  await key(input, "Enter");
  assert.equal(state(), "ch");
  await type(input, "zzz");
  assert.equal($(".ui-combobox__empty").textContent, "No matches");
  assert.equal(input.getAttribute("aria-activedescendant"), null);
  await key(input, "Enter");
  await key(input, "Escape");
  assert.equal(input.value, "Schweiz");
  await type(input, "");
  input.dispatchEvent(new window.Event("blur"));
  await flush();
  assert.equal(state(), "");
});

test("TagInput adds, splits, limits and removes", async () => {
  const { $, all, key, type, click, state, window, flush } = await start("TagInput", 'var str[] tags = ["a"]', 'TagInput(label: "Tags", value: tags, max: 4, name: "tag")\nParagraph(id: "state") { tags.join("|") }');
  const input = $(".ui-tags__input");
  await type(input, " b ");
  await key(input, "Enter");
  assert.equal(state(), "a|b");
  assert.equal(input.value, "");
  await type(input, "a");
  await key(input, ",");
  assert.equal(state(), "a|b");
  const paste = new window.Event("paste", { bubbles: true, cancelable: true });
  paste.clipboardData = { getData: () => "c, d; e" };
  input.dispatchEvent(paste);
  await flush();
  assert.equal(state(), "a|b|c|d");
  assert.equal(input.disabled, true);
  assert.equal(all("[type=hidden]").length, 4);
  await click(all(".ui-tag__remove")[0]);
  assert.equal(state(), "b|c|d");
  await key(input, "Backspace");
  assert.equal(state(), "b|c");
});

test("FileUpload checks type and size and lists files", async () => {
  const { $, all, click, state, window, flush } = await start("FileUpload", "var obj[] files = []", 'FileUpload(label: "Files", files: files, multiple: true, accept: ".pdf, image/*", maxSize: 1)\nParagraph(id: "state") { files.map((f) => f.name).join("|") }');
  const give = async files => {
    const event = new window.Event("drop", { bubbles: true, cancelable: true });
    event.dataTransfer = { files };
    $(".ui-upload").dispatchEvent(event);
    await flush();
  };
  const file = (name, type, size) => ({ name, type, size, lastModified: 1 });
  await give([file("a.PDF", "", 2500), file("b.png", "image/png", 10), file("c.exe", "x/y", 10)]);
  assert.equal(state(), "a.PDF|b.png");
  assert.match($("[role=alert]").textContent, /c\.exe/);
  await give([file("a.PDF", "", 2500)]);
  assert.equal(state(), "a.PDF|b.png");
  assert.equal($("[role=alert]"), null);
  await give([file("big.pdf", "", 2e6)]);
  assert.match($("[role=alert]").textContent, /larger than 1 MB/);
  assert.equal(all(".ui-files__size")[0].textContent, "3 kB");
  await click($(".ui-files__item button"));
  assert.equal(state(), "b.png");
});

test("DatePicker picks by keyboard, within limits and across months", async () => {
  const { $, all, key, click, doc, state } = await start("DatePicker", 'var str d = "2024-01-31"', 'DatePicker(label: "Date", value: d, min: "2023-12-30", max: "2024-03-05", locale: "en-GB", name: "date")\nParagraph(id: "state") { d }');
  const trigger = $(".ui-date__trigger");
  assert.match(trigger.textContent, /31 Jan 2024/);
  await click(trigger);
  assert.equal(all(".ui-date__day").length, 42);
  assert.equal(doc.activeElement.getAttribute("aria-pressed"), "true");
  await key(doc.activeElement, "PageDown");
  assert.match(doc.activeElement.getAttribute("aria-label"), /29 February 2024/);
  await key(doc.activeElement, "ArrowRight");
  assert.match($(".ui-date__head strong").textContent, /March 2024/);
  await key(doc.activeElement, "PageDown", { shiftKey: true });
  assert.match(doc.activeElement.getAttribute("aria-label"), /5 March 2024/);
  assert.equal($("[aria-label='Next month']").disabled, true);
  await click(all(".ui-date__day").find(b => b.getAttribute("aria-label").includes("6 March")));
  assert.equal(state(), "2024-01-31");
  await click(doc.activeElement);
  assert.equal(state(), "2024-03-05");
  assert.equal($("[role=dialog]"), null);
  assert.equal(doc.activeElement, trigger);
  await click(trigger);
  await key(doc.activeElement, "Escape");
  assert.equal($("[role=dialog]"), null);
  assert.equal($("[type=hidden]").value, "2024-03-05");
});

test("Popover opens, closes from inside and with Escape", async () => {
  const { $, click, key, doc } = await start("Popover, Button", "", 'Popover(label: "Filter") with close { Button(id: "done", onClick: close()) { "Done" } }');
  const trigger = $(".ui-popover__trigger");
  await click(trigger);
  assert.equal(trigger.getAttribute("aria-controls"), $("[role=dialog]").id);
  assert.equal(doc.activeElement, $("[role=dialog]"));
  await click($("#done"));
  assert.equal($("[role=dialog]"), null);
  assert.equal(doc.activeElement, trigger);
  await click(trigger);
  await key($("[role=dialog]"), "Escape");
  assert.equal($("[role=dialog]"), null);
});

test("CommandMenu opens with its shortcut, searches and runs", async () => {
  const { $, all, key, type, doc, state } = await start("CommandMenu", 'var bool open = false\nvar str ran = ""', 'CommandMenu(open: open, items: [{ label: "New page", group: "Pages", keywords: "create", action: () => { ran = "new" } }, { label: "Settings", group: "App", action: () => { ran = "settings" } }])\nParagraph(id: "state") { ran + open }');
  await key(doc.body, "k", { ctrlKey: true });
  assert.equal(all("[role=option]").length, 2);
  assert.equal(all(".ui-command__group").length, 2);
  assert.equal($("[role=dialog]").getAttribute("aria-label"), "Search");
  const input = $(".ui-command__input");
  await type(input, "create page");
  assert.deepEqual(all("[role=option] span:first-child").map(s => s.textContent), ["New page"]);
  await type(input, "nothing here");
  assert.equal($(".ui-command__empty").textContent, "Nothing found");
  await key(input, "Enter");
  await type(input, "");
  await key(input, "ArrowUp");
  await key(input, "Enter");
  assert.equal(state(), "settingsfalse");
  await key(doc.body, "k", { metaKey: true });
  assert.equal($(".ui-command__input").value, "");
});

test("CommandMenu puts matching titles before matching keywords and keeps groups together", async () => {
  const { all, type, $ } = await start("CommandMenu", "var bool open = true", 'CommandMenu(open: open, items: [{ label: "Types", keywords: "loops" }, { label: "Endless loops" }, { label: "Loops" }, { label: "Loops in rows" }, { label: "Report", group: "B", keywords: "loops" }, { label: "Loops list", group: "A" }, { label: "Export", group: "A", keywords: "loops" }])');
  const labels = () => all("[role=option] span:first-child").map(s => s.textContent);
  assert.equal(labels()[0], "Types");
  await type($(".ui-command__input"), "loops ");
  assert.deepEqual(labels(), ["Loops", "Loops in rows", "Endless loops", "Types", "Loops list", "Export", "Report"]);
  assert.deepEqual(all(".ui-command__group").map(g => g.textContent), ["A", "B"]);
});

test("ask() answers questions one after the other", async () => {
  const { $, all, click, key, state } = await start("ask, Dialogs, Button", 'var str log = ""\nasync function go() { const one = ask("First?", { confirm: "Yes" }) const two = ask("Second?") log += await one log += await two }', 'Button(id: "go", onClick: go()) { "go" }\nDialogs()\nParagraph(id: "state") { log }');
  const settle = () => new Promise(r => setTimeout(r, 260));
  await click($("#go"));
  assert.match($("[role=dialog]").textContent, /First\?/);
  await click(all(".ui-modal__footer button")[1]);
  await settle();
  assert.match($("[role=dialog]").textContent, /Second\?/);
  await key($("[role=dialog]"), "Escape");
  await settle();
  assert.equal(state(), "truefalse");
  assert.equal($("[role=dialog]"), null);
});

test("Steps, Timeline and Stat describe their state", async () => {
  const { $, all, click } = await start("Steps, Timeline, Stat, Button", "var num at = 1", 'Steps(steps: ["A", { title: "B", description: "b" }, "C"], current: at)\nTimeline(items: [{ title: "Sent", time: "9:00", datetime: "2024-01-01T09:00", tone: "success" }]) with item { Em { item.title + "!" } }\nStat(label: "Sales", value: 12, change: "4%", trend: "down")\nButton(id: "n", onClick: at += 1) { "n" }');
  assert.equal($("[aria-current=step] .ui-steps__title").textContent, "B");
  await click($("#n"));
  assert.equal(all(".ui-steps__item--done").length, 2);
  assert.equal($("time").getAttribute("datetime"), "2024-01-01T09:00");
  assert.equal($("em").textContent, "Sent!");
  assert.equal($(".ui-stat__change--down").textContent, "▼ 4%");
});

test("VirtualList renders only the visible rows", async () => {
  const { $, all, window, flush, click } = await start("VirtualList, Button", "var num[] items = range(0, 10000)", 'VirtualList(items: items, rowHeight: 30, label: "Rows") with item, index { Em { index + ":" + item } }\nButton(id: "less", onClick: items = [7]) { "l" }\nButton(id: "none", onClick: items = []) { "n" }');
  assert.ok(all("em").length < 40);
  const box = $(".ui-virtual");
  box.scrollTop = 150000;
  box.dispatchEvent(new window.Event("scroll"));
  await flush();
  const row = all("[role=listitem]").find(r => r.textContent === "5000:5000");
  assert.equal(row.getAttribute("aria-posinset"), "5001");
  assert.equal(row.style.transform, "translateY(150000px)");
  await click($("#less"));
  assert.deepEqual(all("em").map(e => e.textContent), ["0:7"]);
  await click($("#none"));
  assert.equal(all("em").length, 0);
});
