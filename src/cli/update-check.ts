import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { fetchLatest, isNewer } from "../tools/versions";
import { c } from "./ui";

const DAY = 24 * 60 * 60 * 1000;

function cacheFile(): string {
  const base = process.env.XDG_CACHE_HOME || (process.platform === "win32" ? process.env.LOCALAPPDATA || os.homedir() : path.join(os.homedir(), ".cache"));
  return path.join(base, "sinth", "update-check.json");
}

export function startUpdateCheck(current: string): () => string | null {
  let message: string | null = null;
  if (process.env.CI || process.env.SINTH_NO_UPDATE_CHECK || !process.stdout.isTTY) return () => null;
  const file = cacheFile();
  let cached: { checkedAt: number; latest: string | null } | null;
  try {
    cached = JSON.parse(fs.readFileSync(file, "utf-8")) as { checkedAt: number; latest: string | null };
  } catch {
    cached = null;
  }
  const announce = (latest: string | null): void => {
    if (latest && isNewer(latest, current)) {
      message = `${c.yellow("Update available")} ${c.gray(current)} → ${c.green(latest)}  ${c.gray("Run")} ${c.cyan("sinth upgrade")}`;
    }
  };
  if (cached && Date.now() - cached.checkedAt < DAY) {
    announce(cached.latest);
    return () => message;
  }
  fetchLatest(1500, { background: true }).then(latest => {
    announce(latest);
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, JSON.stringify({ checkedAt: Date.now(), latest }));
    } catch {
      return;
    }
  }, () => undefined);
  return () => message;
}
