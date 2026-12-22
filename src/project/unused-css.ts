import { CssNode, parseCss, serializeNested, splitTopLevel } from "../compiler/style";

const UI_CLASS = /ui-[a-z0-9]+(?:-[a-z0-9]+)*/g;

/**
 * Whether a selector can match markup that only uses the class names in `used`. Classes inside
 * functional pseudo-classes such as :where(), :not() and :has() are not required to match, so a
 * selector is only ruled out by the classes outside of them.
 */
function canMatch(selector: string, used: ReadonlySet<string>): boolean {
  let outside = "";
  let depth = 0;
  for (const c of selector) {
    if (c === "(" || c === "[") depth++;
    else if (c === ")" || c === "]") depth--;
    else if (depth === 0) outside += c;
  }
  for (const [, name] of outside.matchAll(/\.(ui-[a-z0-9]+(?:-[a-z0-9]+)*)/g)) {
    const parts = name.split("-");
    if (!parts.some((_, i) => i > 0 && used.has(parts.slice(0, i + 1).join("-")))) return false;
  }
  return true;
}

function prune(nodes: CssNode[], used: ReadonlySet<string>): CssNode[] {
  const out: CssNode[] = [];
  for (const n of nodes) {
    if (n.k === "rule") {
      const selector = splitTopLevel(n.selector, ",").map(s => s.trim()).filter(s => canMatch(s, used)).join(", ");
      if (selector) out.push({ ...n, selector });
    } else if (n.k === "at" && n.children && !/keyframes$|^(font-face|property|page|counter-style)$/.test(n.name)) {
      const children = prune(n.children, used);
      if (children.length) out.push({ ...n, children });
    } else out.push(n);
  }
  return out;
}

function dropUnusedKeyframes(nodes: CssNode[]): CssNode[] {
  const isKeyframes = (n: CssNode): boolean => n.k === "at" && n.name.endsWith("keyframes");
  const rest = serializeNested(nodes.filter(n => !isKeyframes(n)));
  const words = new Set(rest.match(/[\w-]+/g) ?? []);
  return nodes.filter(n => !isKeyframes(n) || (n.k === "at" && words.has(n.params.trim())));
}

/**
 * Removes the rules of sinth:ui components that no built page contains. `texts` are the scripts
 * and prerendered markup of the site: whatever is left in them after tree shaking is what can end
 * up on a page. Modifiers built at runtime ("ui-btn--" + variant) count as uses of their block.
 */
export function removeUnusedUiCss(css: string, texts: Iterable<string>): string {
  const used = new Set<string>();
  for (const text of texts) for (const [name] of text.matchAll(UI_CLASS)) used.add(name);
  const nodes = parseCss(css, false, { file: "sinth:ui", line: 1, col: 1 });
  return serializeNested(dropUnusedKeyframes(prune(nodes, used)));
}
