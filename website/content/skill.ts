import { readdir, readFile } from "node:fs/promises";

const root = new URL("../../skills/", import.meta.url);

export const skillFile = (path: string): Promise<string> => readFile(new URL(path, root), "utf-8");

export async function skillFiles(): Promise<string[]> {
  const files = await readdir(new URL("sinth/", root), { recursive: true, withFileTypes: true });
  const folder = (f: (typeof files)[number]): string => f.parentPath.replace(/\\/g, "/").split("/skills/sinth")[1].replace(/^\/|\/$/g, "");
  return files.filter(f => f.isFile()).map(f => [folder(f), f.name].filter(Boolean).join("/"))
    .sort((a, b) => Number(b === "SKILL.md") - Number(a === "SKILL.md") || a.localeCompare(b));
}
