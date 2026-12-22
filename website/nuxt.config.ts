import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import hljs from 'highlight.js'
import { registerSinthLanguage } from './server/utils/sinth-language'

registerSinthLanguage(hljs)

const siteUrl = 'https://sinth.yannosay.com'
const sinthVersion = (JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf-8')) as { version: string }).version
const skillsDir = fileURLToPath(new URL('../skills', import.meta.url))

/** Every file of the agent skill, prerendered under /skills/. */
function skillRoutes(dir: string, prefix = '/skills'): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name)
    if (statSync(full).isDirectory()) return skillRoutes(full, `${prefix}/${name}`)
    return dir === skillsDir ? [] : [`${prefix}/${name}`]
  })
}
const description = 'Sinth is a compiled, type-checked language for websites and web apps: reactive components, file-based routing, prerendered pages, API routes, live updates, and builds for your own servers, containers and the common hosts.'


/** Highlighted lines of a sample; `.line` elements can be revealed one by one. */
function highlightLines(code: string, language: string): string[] {
  return hljs.highlight(code.trimEnd(), { language }).value.split(/\r?\n/)
}

const highlightedSamples = {
  name: 'sinth-highlighted-samples',
  enforce: 'pre' as const,
  load(id: string) {
    const [file, query] = id.split('?')
    if (query !== 'highlight' || !file) return
    if (file.endsWith('checks.json')) {
      const cases = JSON.parse(readFileSync(file, 'utf-8')) as { source: string; fix: string }[]
      return `export default ${JSON.stringify(cases.map(c => ({ ...c, lines: highlightLines(c.source, 'sinth'), fixed: highlightLines(c.fix, 'sinth')[0] })))}`
    }
    const lines = highlightLines(readFileSync(file, 'utf-8'), file.split('.').at(-2) ?? 'plaintext')
    const html = lines.length === 1 ? lines[0] : lines.map((line, i) => `<span class="line" style="--line:${i}">${line}</span>`).join('')
    return `export default ${JSON.stringify(html)}`
  }
}

export default defineNuxtConfig({
  css: ['~/assets/css/main.scss'],

  alias: {
    'sinth-compiler': fileURLToPath(new URL('../dist/browser/sinth.js', import.meta.url))
  },

  experimental: { viewTransition: true },

  runtimeConfig: {
    public: { siteUrl, sinthVersion }
  },

  app: {
    buildAssetsDir: '/_assets/',
    head: {
      titleTemplate: '%s | Sinth',
      htmlAttrs: { lang: 'en' },
      meta: [
        { charset: 'utf-8' },
        { name: 'viewport', content: 'width=device-width, initial-scale=1' },
        { name: 'theme-color', content: '#181320' },
        { name: 'description', content: description },
        { property: 'og:site_name', content: 'Sinth' },
        { property: 'og:type', content: 'website' },
        { property: 'og:image', content: `${siteUrl}/og/og-default.png` },
        { property: 'og:image:width', content: '1200' },
        { property: 'og:image:height', content: '630' },
        { name: 'twitter:card', content: 'summary_large_image' },
        { name: 'twitter:image', content: `${siteUrl}/og/og-default.png` }
      ],
      link: [
        { rel: 'icon', type: 'image/png', href: '/favicon.png' },
        { rel: 'icon', type: 'image/png', sizes: '192x192', href: '/icon-192.png' },
        { rel: 'icon', type: 'image/png', sizes: '512x512', href: '/icon-512.png' },
        { rel: 'apple-touch-icon', href: '/icon-192.png' },
        { rel: 'alternate', type: 'text/plain', title: 'Sinth documentation for language models', href: '/llms.txt' },
        { rel: 'preload', as: 'font', type: 'font/woff2', href: '/fonts/Unbounded-VariableFont_wght.woff2', crossorigin: 'anonymous' }
      ]
    }
  },

  nitro: {
    preset: 'cloudflare-pages',
    cloudflare: { nodeCompat: true },
    serverAssets: [
      { baseName: 'docs', dir: fileURLToPath(new URL('../docs', import.meta.url)) },
      { baseName: 'skills', dir: skillsDir }
    ],
    routeRules: {
      '/docs/reference/migration': { redirect: { to: '/docs', statusCode: 301 } }
    },
    prerender: {
      autoSubfolderIndex: false,
      crawlLinks: true,
      routes: ['/', '/docs', '/playground', '/download', '/embed', '/sitemap.xml', '/llms.txt', '/llms-full.txt', '/agents.md', '/skills/sinth/manifest.json', ...skillRoutes(skillsDir)],
      failOnError: true
    }
  },

  vite: {
    plugins: [highlightedSamples],
    worker: { format: 'es' }
  },

  compatibilityDate: '2026-05-30',

  components: false
})
