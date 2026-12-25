import * as fs from "fs";
import * as path from "path";

const SKIPPED = new Set(["node_modules", "src-tauri", "target"]);

export function sinthFiles(folder: string, outDir?: string): string[] {
  const found: string[] = [];
  const walk = (dir: string): void => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const full = path.join(dir, e.name);
      if (e.isDirectory()) {
        if (!e.name.startsWith(".") && !SKIPPED.has(e.name) && full !== outDir) walk(full);
      } else if (e.name.endsWith(".sinth")) found.push(full);
    }
  };
  walk(folder);
  return found;
}
