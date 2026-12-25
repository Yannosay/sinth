/** Options of an embedded playground. public/embed.js passes the same names. */
export interface EmbedOptions {
  view: 'split' | 'code' | 'preview'
  theme: 'dark' | 'light' | 'auto'
  look: 'plain' | 'facet' | 'clear' | 'frosted'
  accent: string
  title: string
  tabs: string[]
  size: number
  bar: boolean
  readonly: boolean
}

export const EMBED_TABS = ['preview', 'html', 'js', 'css', 'console'] as const

export const EMBED_DEFAULTS: EmbedOptions = {
  view: 'split', theme: 'dark', look: 'plain', accent: '', title: 'index.sinth', tabs: [...EMBED_TABS], size: 13.5, bar: true, readonly: false
}

const VIEWS = ['split', 'code', 'preview'] as const
const THEMES = ['dark', 'light', 'auto'] as const
const LOOKS = ['plain', 'facet', 'clear', 'frosted'] as const

function oneOf<T extends string>(value: unknown, allowed: readonly T[], fallback: T): T {
  return allowed.includes(value as T) ? value as T : fallback
}

function flag(value: unknown, fallback: boolean): boolean {
  if (value === '' || value === 'true' || value === '1' || value === true) return true
  if (value === 'false' || value === '0' || value === false) return false
  return fallback
}

/** Reads options from a query or a message. Unknown and invalid values fall back to the defaults. */
export function parseEmbedOptions(raw: Record<string, unknown>): EmbedOptions {
  const accent = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(String(raw.accent ?? ''))?.[1]
  const wanted = String(raw.tabs ?? '').split(',').map(tab => tab.trim())
  const tabs = EMBED_TABS.filter(tab => wanted.includes(tab))
  const size = Number(raw.size)
  return {
    view: oneOf(raw.view, VIEWS, EMBED_DEFAULTS.view),
    theme: oneOf(raw.theme, THEMES, EMBED_DEFAULTS.theme),
    look: oneOf(raw.look, LOOKS, EMBED_DEFAULTS.look),
    accent: accent ? `#${accent}` : '',
    title: typeof raw.title === 'string' && raw.title ? raw.title.slice(0, 80) : EMBED_DEFAULTS.title,
    tabs: tabs.length ? tabs : EMBED_DEFAULTS.tabs,
    size: size >= 10 && size <= 24 ? size : EMBED_DEFAULTS.size,
    bar: flag(raw.bar, EMBED_DEFAULTS.bar),
    readonly: flag(raw.readonly, EMBED_DEFAULTS.readonly)
  }
}

/** The options that differ from the defaults, as name and value. */
export function changedEmbedOptions(options: EmbedOptions): [string, string][] {
  return (Object.keys(EMBED_DEFAULTS) as (keyof EmbedOptions)[])
    .filter(key => String(options[key]) !== String(EMBED_DEFAULTS[key]))
    .map(key => [key, String(options[key])])
}
