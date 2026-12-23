type Rgb = [number, number, number];
type ByMode<T> = T | { light?: T; dark?: T };

/** The `ui.theme` option: how sinth:ui looks in a project. */
export interface UiTheme {
  /** Brand color. Hover, text and link colors for light and dark mode are derived from it. */
  accent?: ByMode<string>;
  /** Color that tints the grays. */
  neutral?: string;
  /** Corner radius of controls; cards, dialogs and glass follow. */
  radius?: string;
  density?: "compact" | "normal" | "spacious";
  font?: string;
  headingFont?: string;
  monoFont?: string;
  /** "dark" unless set. "auto" follows the visitor's system, "switch" also obeys `data-theme` on `<html>`. */
  mode?: "auto" | "light" | "dark" | "switch";
  /** Single tokens, e.g. { "--ui-button-radius": "99px" }, as one value or per mode. */
  tokens?: Record<string, ByMode<string>>;
}

/** Colors of the default theme. lib/ui/index.sinth sets the same values. */
export const UI_COLORS = {
  light: { "--ui-bg": "#ffffff", "--ui-surface": "#f5f5f5", "--ui-surface-2": "#e9e9e9", "--ui-elevated": "#ffffff", "--ui-text": "#1a1a1a", "--ui-muted": "#5c5c5c", "--ui-border": "#dcdcdc", "--ui-border-strong": "#7d7d7d" },
  dark: { "--ui-bg": "#141414", "--ui-surface": "#1e1e1e", "--ui-surface-2": "#2c2c2c", "--ui-elevated": "#1e1e1e", "--ui-text": "#ededed", "--ui-muted": "#ababab", "--ui-border": "#363636", "--ui-border-strong": "#7d7d7d" },
} as const;

/** Every custom property a project may set. */
export const UI_TOKENS = [
  ...Object.keys(UI_COLORS.light),
  "--ui-accent", "--ui-accent-hover", "--ui-accent-text", "--ui-accent-strong", "--ui-success", "--ui-warning", "--ui-danger", "--ui-info", "--ui-overlay",
  "--ui-radius", "--ui-radius-lg", "--ui-button-radius", "--ui-field-radius", "--ui-card-radius", "--ui-toggle-radius", "--ui-border-width",
  "--ui-control", "--ui-space", "--ui-width", "--ui-ring", "--ui-shadow", "--ui-shadow-lg", "--ui-card-shadow",
  "--ui-font", "--ui-heading-font", "--ui-mono", "--ui-text-size", "--ui-weight", "--ui-heading-weight", "--ui-ease",
  "--ui-glass", "--ui-glass-line", "--ui-glass-rim", "--ui-glass-fill", "--ui-glass-opacity", "--ui-glass-blur", "--ui-glass-saturate", "--ui-glass-radius", "--ui-glass-radius-sm",
];

const HEX = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i;
const LENGTH = /^(0|\d*\.?\d+(px|rem|em))$/;
const DENSITY = { compact: ["0.8", "2rem"], normal: ["1", "2.375rem"], spacious: ["1.25", "2.875rem"] } as const;
const MODES = ["auto", "light", "dark", "switch"];
const BLACK: Rgb = [0, 0, 0];
const WHITE: Rgb = [255, 255, 255];

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const isHex = (v: unknown): v is string => typeof v === "string" && HEX.test(v);
const isValue = (v: unknown): v is string => typeof v === "string" && v.trim() !== "" && !/[;{}<>\\]|\/\*|\n/.test(v);
const byMode = (v: unknown, ok: (x: unknown) => boolean): boolean => ok(v) || (isObject(v) && Object.keys(v).length > 0 && Object.entries(v).every(([k, x]) => (k === "light" || k === "dark") && ok(x)));

function parse(hex: string): Rgb {
  const h = hex.length === 4 ? hex.replace(/[0-9a-f]/gi, "$&$&") : hex;
  return [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16)) as Rgb;
}

const format = (c: Rgb): string => "#" + c.map(v => Math.round(v).toString(16).padStart(2, "0")).join("");
const mix = (a: Rgb, b: Rgb, share: number): Rgb => a.map((v, i) => v + (b[i] - v) * share) as Rgb;

function luminance(c: Rgb): number {
  const [r, g, b] = c.map(v => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG contrast ratio of two hex colors, from 1 to 21. */
export function contrast(a: string, b: string): number {
  const [x, y] = [luminance(parse(a)), luminance(parse(b))].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}

/** Moves a color towards `goal` in small steps until it reaches the contrast on all backgrounds. */
function readable(color: string, goal: Rgb, backgrounds: string[], ratio: number): string {
  for (let share = 0; share < 1; share += 0.02) {
    const c = format(mix(parse(color), goal, share));
    if (backgrounds.every(b => contrast(c, b) >= ratio)) return c;
  }
  return format(goal);
}

/** Describes what is wrong with a `ui.theme` value, or returns undefined. */
export function themeProblem(theme: unknown): string | undefined {
  if (!isObject(theme)) return "'ui.theme' must be an object";
  const rules: Record<keyof UiTheme, [(v: unknown) => boolean, string]> = {
    accent: [v => byMode(v, isHex), 'a hex color like "#0a7d5a", or { "light": "...", "dark": "..." }'],
    neutral: [isHex, 'a hex color like "#6b7f99"'],
    radius: [v => typeof v === "string" && LENGTH.test(v), 'a length like "0", "8px" or "0.5rem"'],
    density: [v => typeof v === "string" && Object.hasOwn(DENSITY, v), '"compact", "normal" or "spacious"'],
    font: [isValue, "a font list like \"Inter, sans-serif\""],
    headingFont: [isValue, "a font list like \"Inter, sans-serif\""],
    monoFont: [isValue, "a font list like \"'Fira Code', monospace\""],
    mode: [v => MODES.includes(v as string), '"auto", "light", "dark" or "switch"'],
    tokens: [isObject, 'an object like { "--ui-button-radius": "99px" }'],
  };
  for (const [key, value] of Object.entries(theme)) {
    const rule = Object.hasOwn(rules, key) ? rules[key as keyof UiTheme] : undefined;
    if (!rule) return `Unknown option 'ui.theme.${key}'. Available: ${Object.keys(rules).join(", ")}`;
    if (!rule[0](value)) return `'ui.theme.${key}' must be ${rule[1]}`;
  }
  for (const [name, value] of Object.entries((theme.tokens as object | undefined) ?? {})) {
    if (!UI_TOKENS.includes(name)) return `Unknown token '${name}' in 'ui.theme.tokens'. Available: ${UI_TOKENS.join(", ")}`;
    if (!byMode(value, isValue)) return `'${name}' in 'ui.theme.tokens' must be a CSS value, or { "light": "...", "dark": "..." }`;
  }
  return undefined;
}

function modeTokens(theme: UiTheme, mode: "light" | "dark"): Record<string, string> {
  const pick = (v: ByMode<string> | undefined): string | undefined => (typeof v === "string" ? v : v?.[mode]);
  const out: Record<string, string> = {};
  const colors: Record<string, string> = { ...UI_COLORS[mode] };
  const away = mode === "light" ? BLACK : WHITE;
  if (theme.neutral) {
    const color = parse(theme.neutral);
    const gray = (color[0] + color[1] + color[2]) / 3;
    for (const [name, value] of Object.entries(colors)) out[name] = colors[name] = value === "#ffffff" ? value : format(parse(value).map((v, i) => Math.min(255, Math.max(0, v + (color[i] - gray) * 0.09))) as Rgb);
  }
  const own = Object.fromEntries(Object.entries(theme.tokens ?? {}).flatMap(([name, v]) => { const value = pick(v); return value ? [[name, value]] : []; }));
  for (const name of Object.keys(colors)) if (isHex(own[name])) colors[name] = own[name];
  if (theme.neutral && !own["--ui-muted"]) out["--ui-muted"] = readable(colors["--ui-muted"], away, [colors["--ui-bg"], colors["--ui-surface"]], 4.5);
  if (theme.neutral && !own["--ui-border-strong"]) out["--ui-border-strong"] = readable(colors["--ui-border-strong"], away, [colors["--ui-bg"], colors["--ui-elevated"]], 3);
  const accent = pick(theme.accent);
  if (accent) {
    const backgrounds = [colors["--ui-bg"], colors["--ui-surface"], colors["--ui-elevated"]];
    const fill = mode === "dark" && typeof theme.accent === "string" ? readable(accent, WHITE, [colors["--ui-bg"]], 3) : accent;
    const text = contrast(fill, "#ffffff") >= 4.5 ? "#ffffff" : "#000000";
    out["--ui-accent"] = fill;
    out["--ui-accent-hover"] = format(mix(parse(fill), text === "#ffffff" ? BLACK : WHITE, 0.14));
    out["--ui-accent-text"] = text;
    out["--ui-accent-strong"] = readable(fill, away, backgrounds, 4.5);
  }
  return { ...out, ...own };
}

const block = (selector: string, tokens: Record<string, string>): string => {
  const lines = Object.entries(tokens).map(([k, v]) => `  ${k}: ${v};`);
  return lines.length ? `${selector} {\n${lines.join("\n")}\n}` : "";
};

/** CSS that applies a theme when it is placed after the styles of sinth:ui. */
export function themeCss(theme: UiTheme): string {
  const shared: Record<string, string> = {};
  if (theme.radius) {
    Object.assign(shared, { "--ui-radius": theme.radius === "0" ? "0px" : theme.radius, "--ui-radius-lg": "calc(var(--ui-radius) * 1.6)" });
    Object.assign(shared, { "--ui-glass-radius": "var(--ui-radius-lg)", "--ui-glass-radius-sm": "calc(var(--ui-radius) * 1.3)", "--ui-button-radius": "var(--ui-radius)" });
  }
  if (theme.density) [shared["--ui-space"], shared["--ui-control"]] = DENSITY[theme.density];
  if (theme.font) shared["--ui-font"] = theme.font;
  if (theme.headingFont) shared["--ui-heading-font"] = theme.headingFont;
  if (theme.monoFont) shared["--ui-mono"] = theme.monoFont;
  const dark = block(":root", modeTokens(theme, "dark"));
  return [block(":root", { ...shared, ...modeTokens(theme, "light") }), dark && `@media (prefers-color-scheme: dark) {\n${dark}\n}`].filter(Boolean).join("\n");
}

const DARK = /@media\s*\(prefers-color-scheme:\s*dark\)\s*\{\s*:root\s*\{([^{}]*)\}\s*\}/g;

/** Rewrites the dark values of the library for a fixed mode, or for a switch on the page. */
export function applyMode(css: string, mode: UiTheme["mode"] = "dark"): string {
  switch (mode) {
    case "light": return css.replace(DARK, "") + "\n:root { color-scheme: light; }";
    case "dark": return css.replace(DARK, ":root {$1}") + "\n:root { color-scheme: dark; }";
    case "switch": return css.replace(DARK, (_, body: string) => `@media (prefers-color-scheme: dark) { :root:not([data-theme="light"]) {${body}} }\n:root[data-theme="dark"] {${body}}`)
      + '\n:root[data-theme="light"] { color-scheme: light; }\n:root[data-theme="dark"] { color-scheme: dark; }';
    default: return css;
  }
}

/** Makes `dark { }` and `light { }` in the styles of a page follow the fixed mode of sinth:ui. */
export function pageMode(css: string, mode: UiTheme["mode"] = "dark"): string {
  if (mode === "auto" || mode === "switch") return css;
  return css.replace(/\(prefers-color-scheme:\s*(dark|light)\)/g, (_, scheme) => (scheme === mode ? "(min-width: 0px)" : "(max-width: 0px)"));
}

/** The styles of sinth:ui with a look and a theme. */
export function themedCss(css: string, look: string, theme: UiTheme): string {
  return applyMode([css, look, themeCss(theme)].filter(Boolean).join("\n"), theme.mode);
}
