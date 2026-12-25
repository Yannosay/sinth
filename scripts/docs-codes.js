"use strict";
const fs = require("fs");
const path = require("path");
const { ACCESSIBILITY, CODES, guideOf } = require("../dist/tools/codes");

const PAGE = path.join(__dirname, "../docs/reference/errors.md");
const GROUPS = [
  ["Reading a file", /^E0[01]/], ["Names, types and markup", /^E0[2345]/], ["Imports and data", /^E06/], ["Pages", /^E07/], ["Building", /^E08/],
  ["Configuration", /^E09/], ["Publishing", /^E1[01]/], ["Command line", /^E1[23]/], ["Desktop", /^E14/], ["Warnings", /^W0/],
];

const cell = text => text.replace(/[\\|]/g, "\\$&");
const row = (code, info) => {
  const guide = guideOf(code);
  const more = guide === "reference/errors" ? "" : ` [More](../${guide}.md)`;
  return `| ${code} | ${cell(info.meaning)} | ${cell(info.fix ?? "")}${more} |`;
};
const table = rows => `| Code | What it means | What to do |\n|---|---|---|\n${rows.join("\n")}\n`;

function page() {
  const all = Object.entries(CODES);
  const sections = GROUPS.map(([title, codes]) => `## ${title}\n\n${table(all.filter(([code]) => codes.test(code)).map(([code, info]) => row(code, info)))}`);
  const accessibility = Object.entries(ACCESSIBILITY).map(([code, info]) => row(`W${code}`, info).replace(/ \[More\]\([^)]*\)/, ""));
  return `---
title: Error reference
description: Every error and warning code, what it means and what to do.
---

# Error reference

Codes with an \`E\` stop a build, codes with a \`W\` are warnings. The terminal explains each of them, often with an example:

\`\`\`bash
sinth explain E0302
\`\`\`

A comment turns a warning off for the next line: \`-- sinth-ignore W0301: the text comes from our own editors\`.

${sections.join("\n")}
## Accessibility

With \`"accessibility": "error"\` in the [configuration](../tooling/configuration.md), these are errors with an \`E\`. [What Sinth checks](../production/accessibility.md)

${table(accessibility)}`;
}

if (require.main === module) {
  const eol = fs.readFileSync(PAGE, "utf-8").includes("\r\n") ? "\r\n" : "\n";
  fs.writeFileSync(PAGE, page().replace(/\n/g, eol));
}

module.exports = { page, PAGE };
