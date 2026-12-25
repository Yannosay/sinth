import * as readline from "readline";
import { c } from "./ui";

export function ask(rl: readline.Interface, question: string, fallback: string): Promise<string> {
  return new Promise(resolve => rl.question(question, answer => resolve(answer.trim() || fallback)));
}

export function choose(options: { label: string; description: string }[], initial = 0): Promise<number> {
  return new Promise(resolve => {
    let selected = initial;
    const stdin = process.stdin;
    const render = (first: boolean): void => {
      if (!first) process.stdout.write(`\u001b[${options.length}A`);
      options.forEach((o, i) => {
        const active = i === selected;
        process.stdout.write(`\u001b[2K  ${active ? c.violet("›") : " "} ${active ? c.bold(o.label) : o.label} ${c.gray(o.description)}\n`);
      });
    };
    readline.emitKeypressEvents(stdin);
    if (stdin.isTTY) stdin.setRawMode(true);
    stdin.resume();
    const onKey = (_s: string, key: { name?: string; ctrl?: boolean }): void => {
      if (key.ctrl && key.name === "c") {
        if (stdin.isTTY) stdin.setRawMode(false);
        process.stdout.write("\n");
        process.exit(130);
      }
      if (key.name === "up" || key.name === "k") selected = (selected - 1 + options.length) % options.length;
      else if (key.name === "down" || key.name === "j") selected = (selected + 1) % options.length;
      else if (key.name === "return") {
        stdin.off("keypress", onKey);
        if (stdin.isTTY) stdin.setRawMode(false);
        stdin.pause();
        resolve(selected);
        return;
      } else return;
      render(false);
    };
    stdin.on("keypress", onKey);
    render(true);
  });
}
