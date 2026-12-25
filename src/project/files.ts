import * as fs from "fs";
import * as path from "path";

const SKIPPED = new Set(["node_modules", "src-tauri", "target"]);

/** The .sinth files of a project. A folder with its own sinth.config.json is a project of its own and left out. */
export function sinthFiles(folder: string, outDir?: string): string[] {
  const found: string[] = [];
  const walk = (dir: string): void => {
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    if (dir !== folder && entries.some(e => e.name === "sinth.config.json")) return;
    for (const e of entries.sort((a, b) => a.name.localeCompare(b.name))) {
      const full = path.join(dir, e.name);
      if (e.isDirectory()) {
        if (!e.name.startsWith(".") && !SKIPPED.has(e.name) && full !== outDir) walk(full);
      } else if (e.name.endsWith(".sinth")) found.push(full);
    }
  };
  walk(folder);
  return found;
}
