<template>
  <footer class="site-footer">
    <div class="site-footer__inner">
      <div class="site-footer__top">
        <NuxtLink to="/" class="site-footer__brand" aria-label="Sinth home">
          <img
            src="/assets/images/logo/sinth-logo.png"
            alt=""
            class="site-footer__brand-img"
            width="86"
            height="27"
            decoding="async"
          >
        </NuxtLink>
        <nav v-for="group in groups" :key="group.title" class="site-footer__group" :aria-label="group.title">
          <p class="site-footer__title">{{ group.title }}</p>
          <ul>
            <li v-for="link in group.links" :key="link.href">
              <NuxtLink :to="link.href" class="site-footer__link">{{ link.text }}</NuxtLink>
            </li>
          </ul>
        </nav>
      </div>
      <div class="site-footer__bottom">
        <p class="site-footer__copy">&copy; {{ currentYear }} Yannosay Productions</p>
        <p class="site-footer__credit">Sinth is released under the AGPL-3.0 license with a <a href="https://github.com/Yannosay/sinth/blob/main/RUNTIME-EXCEPTION.md" target="_blank" rel="noopener noreferrer">runtime exception</a> for the sites you build.</p>
      </div>
    </div>
  </footer>
</template>

<script setup lang="ts">
import { computed } from 'vue'

const GITHUB = 'https://github.com/Yannosay/sinth'
const groups = [
  { title: 'Product', links: [
    { text: 'Documentation', href: '/docs' },
    { text: 'Playground', href: '/playground' },
    { text: 'Sinth IDE', href: 'https://github.com/Yannosay/sinth-ide' },
    { text: 'npm', href: 'https://www.npmjs.com/package/@yannosay/sinth' }
  ] },
  { title: 'For companies', links: [
    { text: 'Company use', href: '/docs/production/company-use' },
    { text: 'Security', href: '/docs/production/security' },
    { text: 'Accessibility', href: '/docs/production/accessibility' },
    { text: 'Self-hosting', href: '/docs/production/self-hosting' }
  ] },
  { title: 'Project', links: [
    { text: 'GitHub', href: GITHUB },
    { text: 'Changelog', href: `${GITHUB}/blob/main/CHANGELOG.md` },
    { text: 'Report a vulnerability', href: `${GITHUB}/blob/main/SECURITY.md` },
    { text: 'Yannosay', href: 'https://yannosay.com' }
  ] }
]
const currentYear = computed(() => new Date().getFullYear())
</script>

<style lang="scss" scoped>
.site-footer {
  border-top: 1px solid var(--line-soft);
  padding: 3rem 0;
}

.site-footer__inner {
  max-width: 84rem;
  margin: 0 auto;
  padding: 0 1.5rem;

  @media (min-width: 768px) {
    padding: 0 2rem;
  }
}

.site-footer__top {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 2rem 1.5rem;
  padding-bottom: 2.5rem;
  border-bottom: 1px solid var(--line-soft);

  @media (min-width: 768px) { grid-template-columns: minmax(0, 1fr) repeat(3, 12rem); }
}

.site-footer__brand {
  display: flex;
  align-items: flex-start;
  grid-column: 1 / -1;

  @media (min-width: 768px) { grid-column: auto; }
  text-decoration: none;
}

.site-footer__brand-img {
  height: 1.25rem;
  width: auto;
  opacity: 0.8;
  transition: opacity 0.3s;
}

.site-footer__brand:hover .site-footer__brand-img {
  opacity: 1;
}

.site-footer__group ul { list-style: none; }
.site-footer__title { margin-bottom: 0.6rem; font-size: 0.95rem; font-weight: 650; color: var(--fg); }

.site-footer__link {
  display: inline-block;
  padding: 0.25rem 0;
  font-size: 0.92rem;
  color: var(--fg-muted);
  text-decoration: none;
  transition: color 0.15s;

  &:hover { color: var(--fg); }
  &:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
}

.site-footer__bottom {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem;
  text-align: center;
  padding-top: 1.75rem;

  @media (min-width: 768px) {
    flex-direction: row;
    align-items: center;
  }
}

.site-footer__copy,
.site-footer__credit {
  color: var(--fg-dim);
  font-size: 0.85rem;
  margin: 0;
}
</style>