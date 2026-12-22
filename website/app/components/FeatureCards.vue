<template>
  <ul class="cards" @pointermove="track">
    <li v-reveal class="card card--wide">
      <h3 class="card__title"><NuxtLink to="/docs/language/variables">Reactive components</NuxtLink></h3>
      <p class="card__text">Assign to a variable and only the affected parts of the page update. Change the quantity:</p>
      <div class="cart">
        <span class="cart__label">Desk lamp, 24 € each</span>
        <span class="cart__stepper">
          <button type="button" aria-label="One less" :disabled="quantity === 1" @click="step(-1)">−</button>
          <RollingNumber :value="quantity" />
          <button type="button" aria-label="One more" :disabled="quantity === 9" @click="step(1)">+</button>
        </span>
        <span class="cart__total" aria-live="polite">Total <RollingNumber :value="quantity * 24" /> €</span>
      </div>
      <code class="card__code" v-html="codes[0]" />
    </li>
    <li v-reveal="{ delay: 90 }" class="card card--wide">
      <h3 class="card__title"><NuxtLink to="/docs/components/sinth-ui">Component library</NuxtLink></h3>
      <p class="card__text">30 accessible components for forms, tables, dialogs and menus, in light and dark. Flip the switch:</p>
      <div class="kit" :class="{ 'kit--dark': dark }">
        <button type="button" role="switch" class="kit__switch" :aria-checked="dark" @click="dark = !dark"><span class="kit__track"><span class="kit__thumb" /></span>Dark mode</button>
        <span class="kit__badge">Paid</span>
        <span class="kit__button">Export</span>
      </div>
      <code class="card__code" v-html="codes[1]" />
    </li>
    <li v-for="(card, i) in cards" :key="card.title" v-reveal="{ delay: (i % 4) * 80 }" class="card card--link">
      <h3 class="card__title"><NuxtLink :to="card.href">{{ card.title }}</NuxtLink></h3>
      <p class="card__text">{{ card.text }}</p>
      <code class="card__code" v-html="codes[i + 2]" />
    </li>
  </ul>
</template>

<script setup lang="ts">
import { ref } from 'vue'
import RollingNumber from '~/components/ui/RollingNumber.vue'
import cardCode from '~~/samples/cards.sinth.txt?highlight'

const codes = cardCode.split('<span class="line"').slice(1).map(line => `<span${line.replace(/^[^>]*/, '')}`)
const quantity = ref(2)
const dark = ref(false)

const cards = [
  { title: 'Type checking', text: 'Unknown names, wrong types and missing parameters are errors that say how to fix them.', href: '/docs/reference/errors' },
  { title: 'Routing', text: 'Each file in pages/ is a prerendered page. Links load the next one without a reload.', href: '/docs/getting-started/pages-and-routing' },
  { title: 'Server routes', text: 'Files in functions/ answer requests with the standard Fetch API.', href: '/docs/full-stack/functions' },
  { title: 'Data loading', text: 'Loading states, retries, timeouts and stale answers are handled for you.', href: '/docs/full-stack/data-fetching' },
  { title: 'Search and sharing', text: 'Meta tags, sitemap, structured data and llms.txt come from the page itself.', href: '/docs/production/seo' },
  { title: 'Security', text: 'Escaped output, checked URLs, a Content Security Policy and headers are on by default.', href: '/docs/production/security' },
  { title: 'Deploys', text: 'One command for Cloudflare, Vercel and Netlify, or a server you run yourself.', href: '/docs/production/deploy' },
  { title: 'Desktop apps', text: 'The same project as an installer for Windows, macOS and Linux.', href: '/docs/full-stack/desktop' }
]

function step(by: number): void {
  quantity.value = Math.min(9, Math.max(1, quantity.value + by))
}

function track(event: PointerEvent): void {
  if (event.pointerType !== 'mouse') return
  for (const card of (event.currentTarget as HTMLElement).children as HTMLCollectionOf<HTMLElement>) {
    const box = card.getBoundingClientRect()
    card.style.setProperty('--x', `${event.clientX - box.left}px`)
    card.style.setProperty('--y', `${event.clientY - box.top}px`)
  }
}
</script>

<style lang="scss" scoped>
.cards {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 17rem), 1fr));
  gap: 1rem;
  margin-top: 2.5rem;
  list-style: none;

  @media (min-width: 1100px) { grid-template-columns: repeat(4, minmax(0, 1fr)); }
}

.card {
  --x: -20rem;
  --y: -20rem;
  position: relative;
  display: flex;
  flex-direction: column;
  padding: 1.3rem 1.35rem 1.2rem;
  background: var(--bg-elevated);
  border: 1px solid var(--line);
  border-radius: 10px;

  &::before {
    content: '';
    position: absolute;
    inset: -1px;
    padding: 1px;
    border-radius: inherit;
    background: radial-gradient(16rem circle at var(--x) var(--y), var(--accent), transparent 70%);
    mask: linear-gradient(#000 0 0) content-box exclude, linear-gradient(#000 0 0);
    opacity: 0;
    pointer-events: none;
    transition: opacity 0.3s;
  }
}

@media (hover: hover) {
  .cards:hover .card::before { opacity: 1; }
}

.card--wide { @media (min-width: 1100px) { grid-column: span 2; } }

.card--link {
  transition: transform 0.35s var(--spring), background-color 0.2s;

  &:hover { transform: translateY(-5px); background: #281f35; }
  &:active { transform: translateY(-1px) scale(0.985); transition-duration: 0.08s; }
  .card__title a::after { content: ''; position: absolute; inset: 0; border-radius: 10px; }
  .card__title a:focus-visible { outline: none; }
  .card__title a:focus-visible::after { outline: 2px solid var(--accent); outline-offset: 2px; }
}

.card__title {
  font-size: 1.1rem;
  font-weight: 650;
  line-height: 1.35;

  a { color: var(--fg); text-decoration: none; }
}

.card--wide .card__title a:hover { color: var(--accent-soft); }
.card__text { margin: 0.4rem 0 1.1rem; font-size: 0.97rem; line-height: 1.55; }

.card__code {
  margin-top: auto;
  padding-top: 0.8rem;
  border-top: 1px solid var(--line);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-family: var(--font-mono);
  font-size: 0.8rem;
}

.cart, .kit {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.75rem 1.25rem;
  margin-bottom: 1.1rem;
  padding: 0.85rem 1rem;
  border-radius: 8px;
  background: var(--code-bg);
}

.cart { color: var(--fg); }
.cart__label { flex: 1 1 10rem; }
.cart__total { min-width: 6.5rem; text-align: right; font-weight: 650; }

.cart__stepper {
  display: inline-flex;
  align-items: center;
  gap: 0.7rem;

  button {
    width: 1.9rem;
    height: 1.9rem;
    font-size: 1.05rem;
    line-height: 1;
    color: var(--fg);
    background: #35294a;
    border: 0;
    border-radius: 6px;
    box-shadow: 0 2px 0 #1b1427;
    cursor: pointer;
    transition: transform 0.15s var(--ease-out), box-shadow 0.15s var(--ease-out), background-color 0.15s;

    &:hover:not(:disabled) { background: #433459; }
    &:active:not(:disabled) { transform: translateY(2px); box-shadow: 0 0 0 #1b1427; }
    &:disabled { opacity: 0.45; cursor: default; }
    &:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
  }
}

.kit {
  position: relative;
  isolation: isolate;
  overflow: hidden;
  justify-content: space-between;
  background: #f7f8f9;
  color: #15202b;

  > * { position: relative; }

  &::before {
    content: '';
    position: absolute;
    top: 50%;
    left: 2.1rem;
    width: 220%;
    aspect-ratio: 1;
    border-radius: 50%;
    background: #10181e;
    transform: translate(-50%, -50%) scale(0);
    transition: transform 0.6s var(--ease-out);
    will-change: transform;
  }
}

.kit--dark::before { transform: translate(-50%, -50%) scale(1); }

.kit__switch {
  display: inline-flex;
  align-items: center;
  gap: 0.6rem;
  font-size: 0.95rem;
  color: inherit;
  background: none;
  border: 0;
  cursor: pointer;
  transition: color 0.1s 0.2s;

  &:focus-visible { outline: 2px solid #0b5a7a; outline-offset: 4px; border-radius: 6px; }
}

.kit--dark .kit__switch { color: #e8eef2; transition-delay: 0.02s; }
.kit--dark .kit__switch:focus-visible { outline-color: #7cc7e2; }
.kit__track { width: 2.4rem; height: 1.4rem; padding: 0.2rem; border-radius: 1rem; background: #8b98a3; transition: background-color 0.3s; }
.kit__thumb { display: block; width: 1rem; height: 1rem; border-radius: 50%; background: #fff; transition: transform 0.45s var(--spring), background-color 0.3s; }
.kit--dark .kit__track { background: #7cc7e2; }
.kit--dark .kit__thumb { transform: translateX(1rem); background: #10181e; }

.kit__badge {
  display: inline-flex;
  align-items: center;
  gap: 0.45rem;
  font-size: 0.9rem;
  transition: color 0.1s 0.1s;

  &::before { content: ''; width: 0.55rem; height: 0.55rem; border-radius: 2px; background: #1d8a4f; }
}

.kit--dark .kit__badge { color: #e8eef2; transition-delay: 0.08s; }
.kit__button { padding: 0.4rem 0.9rem; font-size: 0.9rem; font-weight: 600; color: #fff; background: #0b5a7a; border-radius: 6px; transition: background-color 0.15s, color 0.15s; }
.kit--dark .kit__button { color: #10181e; background: #7cc7e2; transition-delay: 0.14s; }
</style>
