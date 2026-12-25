import { loadPages } from "../content/docs";
import { slugifyHeading } from "../content/markdown";

const plain = (markdown: string): string => [...new Set(markdown.toLowerCase().match(/[\p{L}\p{N}][\p{L}\p{N}:._-]*[\p{L}\p{N}]|[\p{L}\p{N}]/gu) ?? [])].join(" ");
const label = (heading: string): string => heading.replace(/\[([^\]]+)\]\([^)]+\)/g, "$1").replace(/[`*]/g, "");

export default async () => (await loadPages()).flatMap(page => {
  const parts = page.markdown.replace(/```[\s\S]*?```/g, code => code.replace(/^#/gm, " #")).split(/^(?=#{2,3} )/m);
  return parts.map((part, i) => {
    const heading = /^#{2,3} (.+)/.exec(part)?.[1];
    if (!heading) return i === 0 ? { label: page.title, hint: page.sectionTitle, keywords: plain(page.description + " " + part), href: page.href } : null;
    return { label: label(heading), hint: page.title, keywords: plain(part), href: `${page.href}#${slugifyHeading(heading)}` };
  }).filter(Boolean);
});
