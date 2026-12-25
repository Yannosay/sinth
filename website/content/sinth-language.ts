import type { HLJSApi, LanguageFn } from 'highlight.js'
import * as words from '@yannosay/sinth/dist/tools/words.js'

const KEYWORDS = [...Object.keys(words.KEYWORDS), 'new', 'typeof', 'as', 'private', 'global']
const TYPES = Object.keys(words.TYPES)

const LITERALS = ['true', 'false', 'null', 'undefined']

/** highlight.js grammar for Sinth. */
export const sinthLanguage: LanguageFn = (hljs: HLJSApi) => {
  const interpolation = { scope: 'subst', begin: /\{/, end: /\}/, keywords: { keyword: KEYWORDS, literal: LITERALS } }
  return {
    name: 'Sinth',
    aliases: ['sinth-live'],
    keywords: { keyword: KEYWORDS, type: TYPES, literal: LITERALS },
    contains: [
      hljs.COMMENT(/--\[/, /\]--/, { contains: ['self'] }),
      hljs.COMMENT(/--(?![\w-]*\s*:)/, /$/),
      hljs.COMMENT(/\/\//, /$/),
      hljs.C_BLOCK_COMMENT_MODE,
      { scope: 'string', begin: /f"/, end: /"/, contains: [hljs.BACKSLASH_ESCAPE, interpolation] },
      { scope: 'string', begin: /`/, end: /`/, contains: [hljs.BACKSLASH_ESCAPE, { scope: 'subst', begin: /\$\{/, end: /\}/ }] },
      hljs.QUOTE_STRING_MODE,
      hljs.APOS_STRING_MODE,
      { scope: 'built_in', begin: /\$slot\b|\$[a-z]\w*(?=\()/ },
      { scope: 'meta', begin: /<[a-z][\w-]*-[\w-]*>/ },
      { scope: 'attr', begin: /\b[a-zA-Z_][\w-]*(?:\.[a-z]+)*(?=\s*:(?!:))/, relevance: 0 },
      { scope: 'title.function', begin: /(?<=\.)[a-z_]\w*(?=\()/, relevance: 0 },
      { begin: /(?<=\.)[a-z_]\w*/, relevance: 0 },
      { scope: 'title', begin: /\b[A-Z][a-zA-Z0-9]*\b/, relevance: 0 },
      { scope: 'title.function', begin: new RegExp(`\\b(?!(?:${[...KEYWORDS, ...TYPES].join('|')})\\b)[a-z_]\\w*(?=\\()`), relevance: 0 },
      hljs.C_NUMBER_MODE
    ]
  }
}

const shellLanguage: LanguageFn = (hljs: HLJSApi) => ({
  name: 'Shell',
  aliases: ['sh', 'shell', 'powershell'],
  contains: [
    hljs.HASH_COMMENT_MODE,
    hljs.QUOTE_STRING_MODE,
    hljs.APOS_STRING_MODE,
    { scope: 'title', begin: /^\s*[a-z][\w.-]*(?=\s|$)|(?<=(?:&&|\|)\s*)[a-z][\w.-]*/, relevance: 0 },
    { scope: 'string', begin: /@[\w-]+\/[\w.@-]+/ },
    { scope: 'attr', begin: /(?<=\s)--?[a-zA-Z][\w-]*/ },
    { scope: 'variable', begin: /\$\w+/ }
  ]
})

export function registerSinthLanguage(hljs: HLJSApi): void {
  hljs.registerLanguage('bash', shellLanguage)
  if (!hljs.getLanguage('sinth')) hljs.registerLanguage('sinth', sinthLanguage)
}
