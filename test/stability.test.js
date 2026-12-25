"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const { broken, current, recorded } = require("../scripts/surface");
const { observe, RECORD } = require("./sinth5");
const { DEFAULT_CONFIG, loadConfig, EDITIONS, PAGE_TRANSITIONS, PLATFORMS } = require("../dist/project/config");
const { makeProject } = require("./helpers");

const ROOT = path.join(__dirname, "..");
const clone = value => JSON.parse(JSON.stringify(value));

test("nothing that projects can use has changed or disappeared", () => {
  const now = clone(current());
  assert.deepEqual(broken(recorded(), now), []);
  assert.deepEqual(now, recorded(), "Something new became public. Record it with: npm run surface");
});

test("the comparison of the public interface finds every kind of break", () => {
  const breaks = change => {
    const next = clone(recorded());
    change(next);
    return broken(recorded(), next);
  };
  const { params } = recorded().libraries["sinth:ui"].components.Button;
  const [name] = Object.keys(params);
  assert.match(breaks(s => { delete s.libraries["sinth:ui"].components.Button; }).join(), /'Button' is gone/);
  assert.match(breaks(s => { delete s.libraries["sinth:ui"].components.Button.params[name]; }).join(), new RegExp(`'${name}' is gone`));
  assert.match(breaks(s => { s.libraries["sinth:ui"].components.Button.params[name] = "date"; }).join(), /is "date"/);
  assert.match(breaks(s => { s.libraries["sinth:ui"].components.Button.params.extra = "str required"; }).join(), /'extra' is new and must be given/);
  assert.match(breaks(s => { s.libraries["sinth:data"].functions.request.extra = "str required"; }).join(), /'extra' is new and must be given/);
  assert.match(breaks(s => { s.config.port.default = 5000; }).join(), /was 3000, is 5000/);
  assert.match(breaks(s => { s.commands.build = s.commands.build.filter(flag => flag !== "out"); }).join(), /'out' is gone/);
  assert.match(breaks(s => { s.language.keywords.shift(); }).join(), /is gone/);
  assert.deepEqual(breaks(s => { s.libraries["sinth:ui"].components.Button.params.extra = "str"; }), []);
  assert.deepEqual(breaks(s => { s.libraries["sinth:data"].functions.request.url = "str"; }), []);
  assert.deepEqual(breaks(s => { s.language.keywords.push("newer"); }), []);
});

test("a complete Sinth 5 project builds and behaves exactly as in 5.10.1", async () => {
  const seen = clone(await observe(ROOT));
  const expected = JSON.parse(fs.readFileSync(RECORD, "utf-8"));
  for (const part of Object.keys(expected)) assert.deepEqual(seen[part], expected[part], part);
});

test("the schema for editors knows the same options and defaults as the compiler", () => {
  const schema = JSON.parse(fs.readFileSync(path.join(ROOT, "schema/sinth.config.schema.json"), "utf-8"));
  const { properties } = schema.definitions.options;
  assert.deepEqual(Object.keys(properties).filter(name => !(name in schema.properties)), []);
  assert.deepEqual(Object.keys(DEFAULT_CONFIG).filter(name => !(name in schema.properties)), []);
  const root = makeProject({});
  const standard = loadConfig(root, "production").config;
  fs.writeFileSync(path.join(root, "sinth.config.json"), JSON.stringify(Object.fromEntries(Object.keys(properties).filter(name => properties[name].default !== undefined).map(name => [name, properties[name].default]))));
  const { config, warnings } = loadConfig(root, "production");
  assert.deepEqual(warnings, []);
  for (const name of Object.keys(DEFAULT_CONFIG)) assert.deepEqual(config[name], standard[name], name);
  assert.deepEqual(properties.edition.enum, [...EDITIONS]);
  assert.deepEqual(properties.platform.enum, PLATFORMS);
  assert.deepEqual(properties.pageTransition.enum, PAGE_TRANSITIONS);
});
