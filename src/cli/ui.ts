import { Diagnostic, formatDiagnostic } from "../compiler/diagnostics";

function colorful(): boolean {
  if (process.env.NO_COLOR) return false;
  if (process.env.FORCE_COLOR) return process.env.FORCE_COLOR !== "0";
  return !!process.stdout.isTTY && process.env.TERM !== "dumb";
}

const enabled = colorful();

const wrap = (open: string, close: string) => (s: string): string => (enabled ? `\u001b[${open}m${s}\u001b[${close}m` : s);

export const c = {
  bold: wrap("1", "22"),
  dim: wrap("2", "22"),
  red: wrap("31", "39"),
  green: wrap("32", "39"),
  yellow: wrap("33", "39"),
  blue: wrap("34", "39"),
  magenta: wrap("35", "39"),
  cyan: wrap("36", "39"),
  gray: wrap("90", "39"),
  violet: (s: string): string => (enabled ? `\u001b[38;2;192;132;252m${s}\u001b[39m` : s),
  underline: wrap("4", "24"),
};

export function brand(label: string, version: string): string {
  return [c.violet("◆"), c.bold("Sinth"), c.gray(version), label && `${c.gray("·")} ${c.violet(label)}`].filter(Boolean).join(" ");
}

export function header(label: string, version: string): void {
  console.log(`\n  ${brand(label, version)}\n`);
}

export function count(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}

export function bar(share: number, width = 12): string {
  const eighths = Math.round(Math.min(1, Math.max(0, share)) * width * 8);
  return "█".repeat(Math.floor(eighths / 8)) + (eighths % 8 ? String.fromCharCode(0x2590 - (eighths % 8)) : "");
}

export function plural(list: readonly Diagnostic[]): string {
  const of = (severity: Diagnostic["severity"]): number => list.filter(d => d.severity === severity).length;
  return [
    of("error") && c.red(count(of("error"), "error")),
    of("warning") && c.yellow(count(of("warning"), "warning")),
    of("hint") && c.cyan(count(of("hint"), "hint")),
  ].filter(Boolean).join(c.gray(", "));
}

export const log = {
  info: (msg: string): void => console.log(`${c.cyan("•")} ${msg}`),
  success: (msg: string): void => console.log(`${c.green("✓")} ${msg}`),
  warn: (msg: string): void => console.log(`${c.yellow("!")} ${msg}`),
  error: (msg: string): void => console.error(`${c.red("✗")} ${msg}`),
  step: (msg: string): void => console.log(`  ${c.gray("›")} ${msg}`),
  blank: (): void => console.log(),
};

export function printDiagnostic(d: Diagnostic): void {
  const text = formatDiagnostic(d, enabled);
  if (d.severity === "error") console.error("\n" + text + "\n");
  else console.log("\n" + text + "\n");
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} kB`;
  return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
}

export function formatMs(ms: number): string {
  return ms < 1000 ? `${ms}ms` : `${(ms / 1000).toFixed(2)}s`;
}

export function width(text: string): number {
  return text.replace(new RegExp(String.fromCharCode(27) + "\\[[0-9;]*m", "g"), "").length;
}

export function table(rows: string[][], options: { gap?: number; right?: number[] } = {}): string {
  const gap = " ".repeat(options.gap ?? 2);
  const widths: number[] = [];
  for (const r of rows) r.forEach((cell, i) => (widths[i] = Math.max(widths[i] ?? 0, width(cell))));
  return rows.map(r => r.map((cell, i) => {
    const pad = " ".repeat(widths[i] - width(cell));
    if (options.right?.includes(i)) return pad + cell;
    return i === r.length - 1 ? cell : cell + pad;
  }).join(gap).trimEnd()).join("\n");
}
