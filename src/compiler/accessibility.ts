import { suggest } from "./diagnostics";
import { VOID_TAGS } from "./elements";

/**
 * Accessibility checks on prerendered markup. The prerenderer marks each element with the index of
 * its source location, the attributes it could not evaluate and its event handlers; content that is
 * only known in the browser is marked with UNKNOWN_CONTENT. The marks are removed before output.
 */
export const LOC_MARK = "data-sinth-loc";
export const DYNAMIC_MARK = "data-sinth-dyn";
export const HANDLER_MARK = "data-sinth-on";
export const UNKNOWN_CONTENT = "\uE0FF";

export interface AccessibilityFinding {
  rule: number;
  location: number;
  message: string;
  hint: string;
}

interface Element {
  tag: string;
  attrs: Map<string, string>;
  children: (Element | string)[];
  parent: Element | null;
}

const TOKEN = /<!--[\s\S]*?-->|<(\/?)([a-zA-Z][\w-]*)((?:\s+[^\s=>"'/]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'>]+))?)*)\s*\/?>|[^<]+|</g;
const ATTRIBUTE = /([^\s=>"'/]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g;
const MARKS = new RegExp(`\\s(?:${LOC_MARK}|${DYNAMIC_MARK}|${HANDLER_MARK})="[^"]*"|${UNKNOWN_CONTENT}`, "g");
const RAW_TEXT = new Set(["script", "style"]);
const FOCUSABLE = new Set(["button", "input", "select", "textarea", "summary", "iframe", "video", "audio"]);
const CLICKABLE = new Set([...FOCUSABLE, "a", "area", "label", "option", "details", "dialog", "form"]);
const UNLABELED_INPUTS = new Set(["hidden", "submit", "reset", "button", "image"]);
const CLICKS = new Set(["click", "dblclick", "mousedown", "mouseup", "pointerdown", "pointerup"]);
const ARIA = new Set((
  "activedescendant atomic autocomplete braillelabel brailleroledescription busy checked colcount colindex colindextext colspan controls current " +
  "describedby description details disabled dropeffect errormessage expanded flowto grabbed haspopup hidden invalid keyshortcuts label labelledby " +
  "level live modal multiline multiselectable orientation owns placeholder posinset pressed readonly relevant required roledescription rowcount " +
  "rowindex rowindextext rowspan selected setsize sort valuemax valuemin valuenow valuetext"
).split(" ").map(n => "aria-" + n));

export function removeMarks(html: string): string {
  return html.replace(MARKS, "");
}

function parse(html: string): Element {
  const root: Element = { tag: "", attrs: new Map(), children: [], parent: null };
  let open = root;
  let raw = "";
  for (const m of html.matchAll(TOKEN)) {
    const tag = m[2]?.toLowerCase();
    if (raw && !(m[1] && tag === raw)) continue;
    raw = "";
    if (!tag) {
      if (!m[0].startsWith("<!--")) open.children.push(m[0]);
      continue;
    }
    if (m[1]) {
      let at: Element | null = open;
      while (at && at.tag !== tag) at = at.parent;
      if (at?.parent) open = at.parent;
      continue;
    }
    const attrs = new Map<string, string>();
    for (const a of m[3].matchAll(ATTRIBUTE)) if (!attrs.has(a[1].toLowerCase())) attrs.set(a[1].toLowerCase(), a[2] ?? a[3] ?? a[4] ?? "");
    const el: Element = { tag, attrs, children: [], parent: open };
    open.children.push(el);
    if (VOID_TAGS.has(tag)) continue;
    open = el;
    if (RAW_TEXT.has(tag)) raw = tag;
  }
  return root;
}

function walk(el: Element, visit: (el: Element) => void): void {
  for (const child of el.children) {
    if (typeof child === "string") continue;
    visit(child);
    walk(child, visit);
  }
}

const isDynamic = (el: Element, ...names: string[]): boolean => {
  const dynamic = el.attrs.get(DYNAMIC_MARK)?.split(" ");
  return !!dynamic && (dynamic.includes("*") || names.some(n => dynamic.includes(n)));
};
const hasText = (el: Element, name: string): boolean => !!el.attrs.get(name)?.trim();
const isNamed = (el: Element): boolean => ["aria-label", "aria-labelledby", "title"].some(n => hasText(el, n)) || isDynamic(el, "aria-label", "aria-labelledby", "title");

function hasNamedContent(el: Element): boolean {
  return el.children.some(child => {
    if (typeof child === "string") return !!child.replace(/&nbsp;/g, " ").trim();
    if (child.attrs.get("aria-hidden") === "true" || RAW_TEXT.has(child.tag)) return false;
    return isNamed(child) || hasText(child, "alt") || isDynamic(child, "alt") || hasNamedContent(child);
  });
}

function isFocusable(el: Element): boolean {
  return FOCUSABLE.has(el.tag) || (el.tag === "a" && (el.attrs.has("href") || isDynamic(el, "href"))) || el.attrs.has("tabindex") || isDynamic(el, "tabindex");
}

export function checkAccessibility(html: string, isLibrary: (location: number) => boolean): AccessibilityFinding[] {
  const root = parse(html);
  const findings: AccessibilityFinding[] = [];
  const labels = new Set<string>();
  const ids = new Set<string>();
  let dynamicLabel = false;
  let level = 0;
  walk(root, el => {
    if (el.tag !== "label") return;
    if (hasText(el, "for")) labels.add(el.attrs.get("for") as string);
    if (isDynamic(el, "for")) dynamicLabel = true;
  });
  walk(root, el => {
    const mark = el.attrs.get(LOC_MARK);
    const id = el.attrs.get("id");
    const duplicate = !!id && ids.has(id);
    if (id) ids.add(id);
    if (mark === undefined) return;
    const location = Number(mark);
    const own = !isLibrary(location);
    const report = (rule: number, message: string, hint: string): void => void findings.push({ rule, location, message, hint });
    const type = (el.attrs.get("type") ?? "text").toLowerCase();

    if ((el.tag === "img" || (el.tag === "input" && type === "image")) && !el.attrs.has("alt") && !isNamed(el) && !isDynamic(el, "alt")) {
      report(1501, "Image without a text alternative", 'Describe it with alt: "...", or use alt: "" when it is only decoration');
    }
    if ((el.tag === "button" || el.tag === "summary" || (el.tag === "a" && el.attrs.has("href"))) && !isNamed(el) && !hasNamedContent(el)) {
      report(1502, `${el.tag === "a" ? "Link" : "Button"} without a name`, 'Screen readers announce nothing here. Add text, or ariaLabel: "..." when it only shows an icon');
    }
    if (((el.tag === "input" && !UNLABELED_INPUTS.has(type)) || el.tag === "select" || el.tag === "textarea") && !isNamed(el) && !(id && labels.has(id)) && !(isDynamic(el, "id") || (id && dynamicLabel))) {
      let parent = el.parent;
      while (parent && parent.tag !== "label") parent = parent.parent;
      if (!parent) report(1503, "Form field without a label", 'Put it inside a Label, connect one with for: and id:, or add ariaLabel: "...". A placeholder is not a label');
    }
    if (el.tag === "iframe" && !isNamed(el)) report(1504, "IFrame without a title", 'Say what it contains: title: "Map of our office"');
    if (duplicate) report(1505, `The id '${id}' is used more than once on this page`, "Labels, links and scripts only find the first one. Give each element its own id");
    if (Number(el.attrs.get("tabindex")) > 0) report(1506, "Positive tabIndex changes the keyboard order of the whole page", "Use tabIndex: 0 and put the elements in the right order");
    const events = el.attrs.get(HANDLER_MARK)?.split(" ") ?? [];
    if (own && events.some(e => CLICKS.has(e)) && !CLICKABLE.has(el.tag) && !el.tag.includes("-") && !(el.attrs.has("role") && isFocusable(el)) && !isDynamic(el, "role", "tabindex")) {
      let reachable = false;
      walk(el, child => {
        if (isFocusable(child)) reachable = true;
      });
      if (!reachable) report(1507, `Click handler on a <${el.tag}>, which the keyboard cannot reach`, "Use Button or Link, or add role:, tabIndex: 0 and an onKeyDown handler");
    }
    const heading = own ? /^h([1-6])$/.exec(el.tag) : null;
    if (heading) {
      const next = Number(heading[1]);
      if (level && next > level + 1) report(1508, `Heading level ${next} follows level ${level}`, `Screen reader users navigate by headings. Use level: ${level + 1} and change the size with a style`);
      level = next;
    }
    for (const name of el.attrs.keys()) {
      if (!name.startsWith("aria-") || ARIA.has(name)) continue;
      const near = suggest(name, [...ARIA]);
      report(1509, `Unknown attribute '${name}'`, near ? `Did you mean '${near}'?` : "Browsers ignore aria- attributes that are not in the WAI-ARIA standard");
    }
  });
  return findings;
}
