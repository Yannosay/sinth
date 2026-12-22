<template>
  <header class="site-header" :class="{ 'site-header--home': route.path === '/' }">
    <nav class="site-nav" aria-label="Primary">
      <NuxtLink to="/" class="site-logo" aria-label="Sinth home">
        <img
          src="/assets/images/logo/sinth-logo.png"
          alt="Sinth"
          class="site-logo__img"
          width="114"
          height="36"
          decoding="async"
        >
      </NuxtLink>

      <div class="site-nav__links">
        <NuxtLink to="/docs" class="site-nav__link" active-class="site-nav__link--active">
          Docs
        </NuxtLink>
        <NuxtLink to="/playground" class="site-nav__link" active-class="site-nav__link--active">
          Playground
        </NuxtLink>
        <NuxtLink to="/download" class="site-nav__link" active-class="site-nav__link--active">Download</NuxtLink>
        <NuxtLink to="/docs/production/company-use" class="site-nav__link site-nav__link--wide">For companies</NuxtLink>
        <a
          href="https://github.com/Yannosay/sinth"
          target="_blank"
          rel="noopener noreferrer"
          class="site-nav__link site-nav__link--github"
        >
          GitHub
        </a>
      </div>
    </nav>
  </header>
</template>

<script setup lang="ts">
const route = useRoute()
</script>

<style lang="scss" scoped>
.site-header {
  position: sticky;
  top: 0;
  width: 100%;
  z-index: 50;
  border-bottom: 1px solid var(--line-soft);
  background-color: var(--bg);
  view-transition-name: site-header;
}

.site-header:not(.site-header--home) .site-logo__img { view-transition-name: site-logo; }

.site-nav {
  display: flex;
  align-items: center;
  justify-content: space-between;
  max-width: 84rem;
  margin: 0 auto;
  padding: 0 1.5rem;
  height: 3.75rem;

  @media (min-width: 768px) {
    padding: 0 2rem;
  }
}

.site-nav__links {
  display: flex;
  align-items: center;
  gap: 1.1rem;
  font-size: 0.95rem;
  font-weight: 400;

  @media (min-width: 768px) {
    gap: 2rem;
  }
}

.site-nav__link--wide { @media (max-width: 639px) { display: none; } }
.site-nav__link--github { @media (max-width: 479px) { display: none; } }

.site-nav__link {
  position: relative;
  padding: 0.3rem 0;
  color: var(--fg-muted);
  text-decoration: none;
  transition: color 0.15s;

  &:hover {
    color: var(--fg);
  }

  &::after {
    content: '';
    position: absolute;
    inset: auto 0 0;
    height: 2px;
    border-radius: 1px;
    background: var(--accent);
    transform: scaleX(0);
    transition: transform 0.25s var(--ease-out);
  }

  &:active::after { transform: scaleX(1); }

  &.site-nav__link--active::after {
    transform: none;
    view-transition-name: site-nav-active;
  }

  &.site-nav__link--active {
    color: var(--fg);
  }
}

.site-logo {
  display: flex;
  align-items: center;
  text-decoration: none;
}

.site-logo__img {
  height: 1.5rem;
  width: auto;
  display: block;
}
</style>