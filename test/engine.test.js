"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { generate } = require("./program-generator");
const { play } = require("./program-runner");

for (let group = 0; group < 4; group++) {
  test(`random programs never show a stale value, group ${group + 1}`, async () => {
    for (let seed = group * 8; seed < group * 8 + 8; seed++) {
      const files = generate(seed);
      const { stale, problems } = await play(files, seed);
      assert.deepEqual(problems, [], `seed ${seed}`);
      assert.deepEqual(stale, [], `seed ${seed}`);
    }
  });
}
