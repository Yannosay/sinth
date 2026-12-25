import { Loc } from "./diagnostics";

const OPEN = "\uE000";
const CLOSE = "\uE001";
const DIGITS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

export interface SourceMap {
  version: 3;
  sources: string[];
  sourcesContent: string[];
  names: string[];
  mappings: string;
}

export function mark(loc: Loc): string {
  return `${OPEN}${loc.line}:${loc.col}${CLOSE}`;
}

function encode(value: number): string {
  let rest = value < 0 ? (-value << 1) | 1 : value << 1;
  let out = "";
  do {
    const digit = rest & 31;
    rest >>>= 5;
    out += DIGITS[rest ? digit | 32 : digit];
  } while (rest);
  return out;
}

export function extractMap(marked: string, file: string, source: string): { js: string; map: SourceMap } {
  const pattern = new RegExp(`${OPEN}(\\d+):(\\d+)${CLOSE}`, "g");
  let previousLine = 0;
  let previousCol = 0;
  const mappings: string[] = [];
  const js = marked.split("\n").map(line => {
    const segments: string[] = [];
    let previous = 0;
    let removed = 0;
    const clean = line.replace(pattern, (whole, row: string, col: string, at: number) => {
      const column = at - removed;
      removed += whole.length;
      const targetLine = Number(row) - 1;
      const targetCol = Number(col) - 1;
      segments.push(encode(column - previous) + encode(0) + encode(targetLine - previousLine) + encode(targetCol - previousCol));
      previous = column;
      previousLine = targetLine;
      previousCol = targetCol;
      return "";
    });
    mappings.push(segments.join(","));
    return clean;
  }).join("\n");
  return { js, map: { version: 3, sources: [file.replace(/\\/g, "/")], sourcesContent: [source], names: [], mappings: mappings.join(";") } };
}

export function withMap(js: string, map: SourceMap | undefined): string {
  return map ? `${js}\n//# sourceMappingURL=data:application/json;base64,${Buffer.from(JSON.stringify(map)).toString("base64")}\n` : js;
}
