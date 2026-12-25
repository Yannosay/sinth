import { readFile } from "node:fs/promises";
import { renderDocsMarkdown, type DocsHeading } from "./markdown";

export interface Link { title: string; href: string }
export interface Page extends Link { section: string; sectionTitle: string; slug: string; description: string }
export interface DocsPage extends Page { html: string; markdown: string; headings: DocsHeading[]; prev: Link | null; next: Link | null; editUrl: string }
interface Section { slug: string; title: string; order: number; pages: { slug: string; title: string; order: number; description?: string }[] }

const root = new URL("../../docs/", import.meta.url);
const byOrder = (a: { order: number }, b: { order: number }): number => a.order - b.order;

export async function sections(): Promise<{ title: string; pages: Page[] }[]> {
  const manifest = JSON.parse(await readFile(new URL("manifest.json", root), "utf-8")) as { sections: Section[] };
  return manifest.sections.sort(byOrder).map(s => ({
    title: s.title,
    pages: s.pages.sort(byOrder).map(p => ({ section: s.slug, sectionTitle: s.title, slug: p.slug, title: p.title, description: p.description ?? "", href: `/docs/${s.slug}/${p.slug}` })),
  }));
}

export async function markdownOf(page: Page): Promise<string> {
  const source = (await readFile(new URL(`${page.section}/${page.slug}.md`, root), "utf-8")).replace(/\r\n/g, "\n");
  return source.replace(/^---\n[\s\S]*?\n---\n/, "").replace(/^\s*# [^\n]+\n+/, "");
}

export async function loadPages(): Promise<DocsPage[]> {
  const pages = (await sections()).flatMap(s => s.pages);
  const link = (p?: Page): Link | null => (p ? { title: p.title, href: p.href } : null);
  return Promise.all(pages.map(async (page, i) => {
    const markdown = await markdownOf(page);
    return {
      ...page, markdown, ...renderDocsMarkdown(markdown, page.section), prev: link(pages[i - 1]), next: link(pages[i + 1]),
      editUrl: `https://github.com/Yannosay/sinth/edit/main/docs/${page.section}/${page.slug}.md`,
    };
  }));
}
