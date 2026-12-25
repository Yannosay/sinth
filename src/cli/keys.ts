import * as readline from "readline";
import { DevServer, openBrowser } from "../server/dev";
import { c, log, table } from "./ui";

export function listenForKeys(server: () => DevServer, restart: () => Promise<void>): void {
  const input = process.stdin;
  if (!input.isTTY || !process.stdout.isTTY || process.env.CI) return;
  const quit = (): void => {
    input.setRawMode(false);
    void server().stop().then(() => process.exit(0));
  };
  const shortcuts: Record<string, [string, () => void]> = {
    o: ["open the site in your browser", () => openBrowser(server().url)],
    b: ["build everything again", () => server().rebuild()],
    r: ["restart the server", () => void restart()],
    u: ["show the address", () => log.info(c.cyan(server().url))],
    c: ["clear the screen", () => process.stdout.write("\u001b[2J\u001b[3J\u001b[H")],
    q: ["quit", quit],
  };
  readline.emitKeypressEvents(input);
  input.setRawMode(true);
  input.resume();
  input.on("keypress", (_text: string | undefined, key: { name?: string; ctrl?: boolean; meta?: boolean }) => {
    if (key.ctrl && key.name === "c") quit();
    else if (key.ctrl || key.meta) return;
    else if (key.name === "h") console.log("\n" + table(Object.entries(shortcuts).map(([name, [text]]) => ["  " + c.bold(name), c.gray(text)])) + "\n");
    else if (key.name === "return") console.log();
    else shortcuts[key.name ?? ""]?.[1]();
  });
  console.log(`  ${c.gray("Press")} ${c.bold("h")} ${c.gray("for shortcuts")}\n`);
}
