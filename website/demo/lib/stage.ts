import { themeCss, themeProblem, type UiTheme } from "../../../src/compiler/theme.ts";

export type Look = "plain" | "facet" | "clear" | "frosted";

const schemes = new WeakMap<CSSMediaRule, "dark" | "light">();

function eachMediaRule(rules: CSSRuleList, visit: (rule: CSSMediaRule) => void): void {
  for (const rule of rules) {
    if (rule instanceof CSSMediaRule) visit(rule);
    if ("cssRules" in rule) eachMediaRule((rule as CSSGroupingRule).cssRules, visit);
  }
}

function applyMode(dark: boolean): void {
  for (const sheet of document.styleSheets) {
    eachMediaRule(sheet.cssRules, rule => {
      const scheme = schemes.get(rule) ?? /^\(prefers-color-scheme:\s*(dark|light)\)$/.exec(rule.media.mediaText)?.[1] as "dark" | "light" | undefined;
      if (!scheme) return;
      schemes.set(rule, scheme);
      rule.media.mediaText = (scheme === "dark") === dark ? "all" : "not all";
    });
  }
  document.documentElement.style.colorScheme = dark ? "dark" : "light";
}

/** Applies the look the surrounding page asks for with `postMessage({ look, dark, theme })`. */
export function stage(css: Record<Look, string>, initial: Look): () => void {
  const style = document.head.appendChild(document.createElement("style"));
  const apply = (look: Look, dark: boolean, theme: UiTheme): void => {
    style.textContent = `${css[look]}\n${themeCss(theme)}`;
    applyMode(dark);
  };
  const onMessage = (event: MessageEvent<{ look?: Look; dark?: boolean; theme?: UiTheme }>): void => {
    const { look, dark, theme = {} } = event.data ?? {};
    if (event.origin !== location.origin || event.source !== parent || !look || !Object.hasOwn(css, look) || themeProblem(theme)) return;
    const change = (): void => apply(look, !!dark, theme);
    if (document.startViewTransition && !matchMedia("(prefers-reduced-motion: reduce)").matches) document.startViewTransition(change);
    else change();
  };
  apply(initial, false, {});
  addEventListener("message", onMessage);
  if (parent !== window) parent.postMessage({ stage: "ready" }, location.origin);
  return () => removeEventListener("message", onMessage);
}

/** Lets the visitor move the map with a mouse or finger. */
export function draggable(area: HTMLElement, move: (dx: number, dy: number) => void): () => void {
  let from: { x: number; y: number } | null = null;
  const down = (e: PointerEvent): void => { from = { x: e.clientX, y: e.clientY }; area.setPointerCapture(e.pointerId); };
  const drag = (e: PointerEvent): void => { if (from) { move(e.clientX - from.x, e.clientY - from.y); from = { x: e.clientX, y: e.clientY }; } };
  const up = (): void => { from = null; };
  const events: [string, (e: PointerEvent) => void][] = [["pointerdown", down], ["pointermove", drag], ["pointerup", up], ["pointercancel", up]];
  for (const [name, fn] of events) area.addEventListener(name, fn as EventListener);
  return () => { for (const [name, fn] of events) area.removeEventListener(name, fn as EventListener); };
}
