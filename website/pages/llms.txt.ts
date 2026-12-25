import { sections } from "../content/docs";

const SITE = "https://sinth.yannosay.com";

export default async () => {
  const lines = [
    "# Sinth",
    "",
    "> Sinth is a compiled, type-checked language for websites, web apps, servers and command-line tools. A file combines markup, reactive state, functions and scoped styles. The compiler (npm package @yannosay/sinth) prerenders every page to HTML or renders it on request, sends only the parts of the runtime a page needs (a counter is 2.4 kB of gzipped JavaScript), checks types, accessibility, licenses and contacted hosts, and includes a component library of 45 components, client-side navigation, server routes with input checks and OpenAPI, sessions, live updates, a test runner, a formatter and a language server. It builds for your own Node.js server or container, Cloudflare Pages and Workers, Vercel, Netlify and static hosts.",
    "",
    "Sinth 6 keeps a public promise of stability: code that passes the check keeps working in every 6.x version, and new defaults arrive only with an edition the project chooses. It needs Node.js 20.19 or newer.",
    "",
    `Install: \`npx @yannosay/sinth create my-site\`. Source: https://github.com/Yannosay/sinth. The full documentation as one file: ${SITE}/llms-full.txt`,
    "",
    `Coding agents: install the Sinth skill by following ${SITE}/agents.md (skill files: ${SITE}/skills/sinth/manifest.json).`,
    "",
  ];
  for (const section of await sections()) {
    lines.push(`## ${section.title}`, "", ...section.pages.map(page => `- [${page.title}](${SITE}${page.href}): ${page.description}`), "");
  }
  return lines.join("\n");
};
