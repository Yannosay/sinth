import { EditorView } from '@codemirror/view'
import { HighlightStyle, syntaxHighlighting } from '@codemirror/language'
import { tags as t } from '@lezer/highlight'

/** Editor theme matching the site's colors. */
export const editorTheme = [
  EditorView.theme({
    '&': { color: 'var(--fg)', backgroundColor: 'var(--code-bg)', height: '100%', fontSize: 'var(--editor-size, 13.5px)' },
    '.cm-content': { fontFamily: 'var(--font-mono)', caretColor: 'var(--accent)', padding: '12px 0' },
    '.cm-scroller': { fontFamily: 'var(--font-mono)', lineHeight: '1.6' },
    '.cm-gutters': { backgroundColor: 'var(--code-bg)', color: 'var(--fg-dim)', border: 'none' },
    '.cm-activeLine': { backgroundColor: 'color-mix(in srgb, var(--accent) 6%, transparent)' },
    '.cm-activeLineGutter': { backgroundColor: 'transparent', color: 'var(--fg-muted)' },
    '&.cm-focused .cm-selectionBackground, .cm-selectionBackground, ::selection': { backgroundColor: 'color-mix(in srgb, var(--accent) 28%, transparent) !important' },
    '.cm-cursor': { borderLeftColor: 'var(--accent)' },
    '&.cm-focused': { outline: 'none' },
    '.cm-error-line': { backgroundColor: 'rgba(248, 113, 113, 0.12)' }
  }, { dark: true }),
  syntaxHighlighting(HighlightStyle.define([
    { tag: t.comment, color: 'var(--syntax-comment, #9488a6)', fontStyle: 'italic' },
    { tag: t.keyword, color: 'var(--syntax-keyword, #c792ff)' },
    { tag: [t.typeName, t.className], color: 'var(--syntax-type, #7dd3fc)' },
    { tag: t.propertyName, color: 'var(--syntax-attribute, #fbbf24)' },
    { tag: [t.string, t.special(t.string)], color: 'var(--syntax-string, #86efac)' },
    { tag: t.number, color: 'var(--syntax-literal, #fca5a5)' },
    { tag: [t.atom, t.bool, t.null], color: 'var(--syntax-literal, #fca5a5)' },
    { tag: [t.macroName, t.meta], color: 'var(--syntax-meta, #f0abfc)' },
    { tag: t.variableName, color: 'var(--fg)' },
    { tag: [t.tagName], color: 'var(--syntax-type, #7dd3fc)' },
    { tag: [t.attributeName], color: 'var(--syntax-attribute, #fbbf24)' },
    { tag: [t.operator, t.punctuation], color: 'var(--fg-muted)' }
  ]))
]
