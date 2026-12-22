import { flattenManifest, readManifest } from '../utils/content'

export default defineEventHandler(async (event) => {
  const site = String(useRuntimeConfig().public.siteUrl).replace(/\/+$/, '')
  const paths = ['/', '/docs', '/playground', '/download', ...flattenManifest(await readManifest()).map(p => `/docs/${p.sectionSlug}/${p.slug}`)]
  setHeader(event, 'Content-Type', 'application/xml; charset=utf-8')
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    ...paths.map(p => `  <url><loc>${site}${p}</loc></url>`),
    '</urlset>',
    ''
  ].join('\n')
})
