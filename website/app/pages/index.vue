<template>
  <div class="home">
    <section class="hero">
      <div class="hero__inner">
        <div class="hero__text">
          <SinthLogo class="hero__logo" />
          <h1 class="hero__title">One language for the whole website</h1>
          <p class="hero__tagline">
            Markup, state, styles and server routes, checked together by one compiler. Every page is prerendered to HTML
            and ships only the JavaScript it needs.
          </p>
          <div class="hero__cta">
            <UiButton href="/docs/getting-started/introduction" :external="false" variant="accent">Get started</UiButton>
            <UiButton href="/playground" :external="false" variant="ghost">Open the playground</UiButton>
          </div>
          <button type="button" class="command" :aria-label="`Copy: ${installCommand}`" @click="copyInstall">
            <code>{{ installCommand }}</code>
            <span class="command__hint">{{ copied ? 'Copied' : 'Copy' }}</span>
          </button>
        </div>
        <div class="hero__demo">
          <ClientOnly>
            <SinthPlayground compact :initial-code="demoCode" />
            <template #fallback>
              <div class="hero__loading">Loading the compiler…</div>
            </template>
          </ClientOnly>
          <p class="hero__note">
            This is the real compiler, running in your browser. Edit the code, or
            <NuxtLink to="/docs/getting-started/tutorial">follow the tutorial</NuxtLink>.
          </p>
        </div>
      </div>
    </section>

    <section class="band band--raised" aria-labelledby="live-heading">
      <div class="live">
        <div>
          <h2 id="live-heading" class="heading">Changes reach every open page</h2>
          <p class="body">
            A server route publishes to a channel, and each visitor sees the update without reloading. It needs no
            WebSocket library and no extra service.
          </p>
          <p class="body">
            Host it where you like: Cloudflare, or your own server and Docker with
            <code>"platform": "node"</code>. That build is one server file with health checks, request logs and graceful
            shutdown.
          </p>
          <p class="live__links">
            <NuxtLink to="/docs/full-stack/live-data">Live data</NuxtLink>
            <NuxtLink to="/docs/production/self-hosting">Self-hosting</NuxtLink>
          </p>
        </div>
        <div class="live__code">
          <figure>
            <figcaption>functions/api/orders.ts</figcaption>
            <pre tabindex="0"><code>{{ liveServer }}</code></pre>
          </figure>
          <figure>
            <figcaption>pages/orders.sinth</figcaption>
            <pre tabindex="0"><code>{{ livePage }}</code></pre>
          </figure>
        </div>
      </div>
    </section>

    <section class="band" aria-labelledby="stack-heading">
      <div class="stack">
        <h2 id="stack-heading" class="heading">What comes with it</h2>
        <p class="body">
          Parts you would otherwise pick, connect and update one by one. Here they share one version and one compiler.
        </p>
        <dl class="stack__list">
          <div v-for="row in stack" :key="row.need" class="stack__row">
            <dt><NuxtLink :to="row.href">{{ row.need }}</NuxtLink></dt>
            <dd>{{ row.how }}</dd>
          </div>
        </dl>
      </div>
    </section>

    <section class="band" aria-labelledby="agents-heading">
      <div class="agents__container">
        <h2 id="agents-heading" class="heading">Built for working with AI agents</h2>
        <p class="body">
          A Sinth page is one short file with its markup, state and styles, so an agent reads less and changes less.
          The compiler checks every edit and returns machine-readable fixes, and the Sinth skill teaches the agent to
          build with <code>sinth:ui</code> instead of piling up custom code.
        </p>
        <div class="agents__install">
          <button type="button" class="command" :aria-label="`Copy: ${skillCommand}`" @click="copySkill">
            <code>{{ skillCommand }}</code>
            <span class="command__hint">{{ skillCopied ? 'Copied' : 'Copy' }}</span>
          </button>
          <p class="agents__or">in a Sinth project, or paste this into your agent:</p>
          <AgentPrompt class="agents__prompt" />
        </div>
        <AgentLogos class="agents__logos" />
        <NuxtLink to="/docs/tooling/ai-agents" class="agents__more">What the skill changes</NuxtLink>
      </div>
    </section>

    <section class="band band--raised" aria-labelledby="ide-heading">
      <div class="ide-section__container">
        <div class="ide-section__text">
          <h2 id="ide-heading" class="heading">Sinth IDE</h2>
          <p class="body">
            A desktop editor made for Sinth. Open a folder and press Run: the page appears in a built-in preview next to
            your code and updates on every save. Errors from <code>sinth check</code> appear inline, and completions know
            every element, <code>sinth:ui</code> component and attribute.
          </p>
          <ul class="ide-section__points">
            <li>Run, Build, Preview, Check and Deploy from the title bar or the command palette</li>
            <li>Quick open for every file, and phone and tablet sizes in the preview</li>
            <li>Picks up edits from git and AI agents, and never closes unsaved work</li>
            <li>Signed automatic updates for Windows, macOS and Linux</li>
          </ul>
          <div class="ide-section__cta">
            <UiButton href="https://github.com/Yannosay/sinth-ide/releases/latest" variant="filled">Download Sinth IDE</UiButton>
            <UiButton href="/docs/tooling/editors" :external="false" variant="ghost">VS Code extension</UiButton>
          </div>
          <p class="ide-section__note">Free and open source. Feedback is welcome on GitHub.</p>
        </div>
        <IdeShowcase class="ide-section__shot" />
      </div>
    </section>

    <section class="band" aria-labelledby="start-heading">
      <div class="start__container">
        <h2 id="start-heading" class="heading">Start in a minute</h2>
        <pre class="start__commands"><code>npx @yannosay/sinth create my-site
cd my-site
npm install
npm run dev</code></pre>
        <p class="body">
          Needs Node.js 18.17 or newer. Works with the <a href="https://github.com/Yannosay/sinth/releases/latest" target="_blank" rel="noopener">VS Code extension</a>
          and <a href="https://github.com/Yannosay/sinth-ide/releases/latest" target="_blank" rel="noopener">Sinth IDE</a>.
        </p>
      </div>
    </section>
  </div>
</template>

<script setup lang="ts">
import { ref } from 'vue'
import UiButton from '~/components/ui/Button.vue'
import SinthLogo from '~/components/SinthLogo.vue'
import SinthPlayground from '~/components/playground/SinthPlayground.vue'
import AgentPrompt from '~/components/AgentPrompt.vue'
import AgentLogos from '~/components/AgentLogos.vue'
import IdeShowcase from '~/components/IdeShowcase.vue'

const installCommand = 'npx @yannosay/sinth create my-site'
const skillCommand = 'npx sinth skill'
const copied = ref(false)
const skillCopied = ref(false)

async function copyText(text: string, flag: typeof copied): Promise<void> {
  try {
    await navigator.clipboard.writeText(text)
    flag.value = true
    setTimeout(() => { flag.value = false }, 1800)
  } catch {
    flag.value = false
  }
}

const copyInstall = (): Promise<void> => copyText(installCommand, copied)
const copySkill = (): Promise<void> => copyText(skillCommand, skillCopied)

const liveServer = `import { channel } from "@yannosay/sinth/server";

const orders = channel("orders");

export const onRequestGet = ({ request }) =>
  orders.stream(request);

export const onRequestPost = async ({ request }) => {
  orders.publish(await request.json());
  return new Response(null, { status: 204 });
};`

const livePage = `import { live } from "sinth:data"

var obj[] orders = []

onMount {
  return live("/api/orders", (order) => {
    orders.unshift(order)
  })
}

Ul {
  for order in orders { Li { order.title } }
}`

const stack = [
  { need: 'Reactive components', how: 'Assign to a variable and only the affected parts of the page update.', href: '/docs/language/variables' },
  { need: 'Type checking', how: 'Unknown names, wrong types and missing parameters are errors that say how to fix them.', href: '/docs/reference/errors' },
  { need: 'Routing', how: 'Each file in pages/ is a prerendered page. Links load the next one without a reload.', href: '/docs/getting-started/pages-and-routing' },
  { need: 'Component library', how: '30 accessible components for forms, tables, dialogs and menus, in light and dark.', href: '/docs/components/sinth-ui' },
  { need: 'Server routes', how: 'Files in functions/ answer requests with the standard Fetch API.', href: '/docs/full-stack/functions' },
  { need: 'Data loading', how: 'Loading states, retries, timeouts and stale answers are handled for you.', href: '/docs/full-stack/data-fetching' },
  { need: 'Search and sharing', how: 'Meta tags, sitemap, structured data and llms.txt come from the page itself.', href: '/docs/production/seo' },
  { need: 'Security', how: 'Escaped output, checked URLs, a Content Security Policy and headers are on by default.', href: '/docs/production/security' },
  { need: 'Deploys', how: 'One command for Cloudflare, Vercel and Netlify, or a server you run yourself.', href: '/docs/production/deploy' },
  { need: 'Desktop apps', how: 'The same project as an installer for Windows, macOS and Linux.', href: '/docs/full-stack/desktop' }
]

const demoCode = `var str name = "world"
var num count = 0

Main {
  Heading(level: 1) { "Hello, " + name + "!" }
  Input(model: name, placeholder: "Your name")
  Button(onClick: count += 1) { "Clicked " + count + " times" }
}

style {
  main { fontFamily: "system-ui, sans-serif"; padding: "1.25rem" }
  h1 { color: "#7a2fc4" }
  input, button { font: "inherit"; padding: "0.4rem 0.7rem"; marginRight: "0.5rem" }
}
`

const siteUrl = String(useRuntimeConfig().public.siteUrl)
const description = 'Sinth is a compiled, type-checked language for websites and web apps: reactive components, file-based routing, prerendered pages, API routes, live updates and one-command deploys or self-hosting.'

useCanonical('/')

useHead({
  title: 'Sinth: the compiled language for fast, reactive websites',
  titleTemplate: null,
  meta: [
    { name: 'description', content: description },
    { property: 'og:title', content: 'Sinth: the compiled language for fast, reactive websites' },
    { property: 'og:description', content: description }
  ],
  script: [{
    type: 'application/ld+json',
    innerHTML: JSON.stringify({
      '@context': 'https://schema.org',
      '@graph': [
        {
          '@type': 'ComputerLanguage',
          name: 'Sinth',
          url: siteUrl,
          description
        },
        {
          '@type': 'SoftwareApplication',
          name: 'Sinth',
          applicationCategory: 'DeveloperApplication',
          operatingSystem: 'Windows, macOS, Linux',
          url: siteUrl,
          downloadUrl: 'https://www.npmjs.com/package/@yannosay/sinth',
          softwareHelp: `${siteUrl}/docs`,
          license: 'https://www.gnu.org/licenses/agpl-3.0.html',
          offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
          author: { '@type': 'Organization', name: 'Yannosay Productions', url: 'https://yannosay.com' },
          sameAs: ['https://github.com/Yannosay/sinth', 'https://www.npmjs.com/package/@yannosay/sinth']
        },
        { '@type': 'WebSite', name: 'Sinth', url: siteUrl }
      ]
    })
  }]
})
</script>

<style lang="scss" scoped>
@use '~/assets/css/components/page' as page;

.hero {
  padding: clamp(2.5rem, 6vw, 5rem) 1.5rem clamp(3.5rem, 7vw, 6rem);
}

.hero__inner {
  @include page.container;
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 3rem;
  align-items: center;

  @media (min-width: 1100px) {
    grid-template-columns: minmax(0, 27rem) minmax(0, 1fr);
    gap: 4rem;
  }
}

.hero__logo { width: min(100%, 23rem); }

.hero__title {
  margin-top: 2rem;
  font-family: var(--font-display);
  font-size: clamp(1.6rem, 3vw, 2.15rem);
  font-weight: 600;
  letter-spacing: -0.02em;
  line-height: 1.2;
  text-wrap: balance;
  color: var(--fg);
}

.hero__tagline {
  margin-top: 1.1rem;
  max-width: 34rem;
  font-size: 1.125rem;
  line-height: 1.6;
}

.hero__cta {
  margin-top: 1.75rem;
  display: flex;
  flex-wrap: wrap;
  gap: 0.6rem;
}

.hero__demo { min-width: 0; }
.hero__demo :deep(.playground) { height: 29rem; }

@media (max-width: 899px) {
  .hero__demo :deep(.playground) { height: 38rem; }
}

.hero__loading {
  height: 29rem;
  display: grid;
  place-items: center;
  border: 1px solid var(--line);
  border-radius: 10px;
  background: var(--code-bg);
  color: var(--fg-muted);

  @media (max-width: 899px) { height: 38rem; }
}

.hero__note {
  margin-top: 0.9rem;
  font-size: 0.95rem;
  color: var(--fg-muted);

  a { color: var(--accent-soft); }
}

.command {
  margin-top: 1.25rem;
  display: inline-flex;
  align-items: center;
  gap: 1rem;
  max-width: 100%;
  padding: 0.65rem 0.9rem;
  color: var(--fg);
  background: var(--code-bg);
  border: 1px solid var(--line);
  border-radius: 7px;
  cursor: pointer;

  code { font-family: var(--font-mono); font-size: 0.88rem; overflow-x: auto; white-space: nowrap; }
  &:hover { border-color: var(--line-strong); }
  &:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
}

.command__hint { font-size: 0.85rem; color: var(--fg-muted); }

.band { padding: clamp(3.5rem, 7vw, 6rem) 1.5rem; }
.band--raised { background: var(--bg-elevated); }

.heading {
  margin-bottom: 1rem;
  font-family: var(--font-display);
  font-size: clamp(1.3rem, 2.3vw, 1.7rem);
  font-weight: 600;
  letter-spacing: -0.015em;
  line-height: 1.25;
  text-wrap: balance;
  color: var(--fg);
}

.body {
  max-width: 40rem;
  font-size: 1.05rem;
  line-height: 1.65;

  & + & { margin-top: 1rem; }
  a { color: var(--accent-soft); }
  code { font-family: var(--font-mono); font-size: 0.88em; color: var(--accent-bright); }
}

.live {
  @include page.container;
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 2.5rem;

  @media (min-width: 1000px) {
    grid-template-columns: minmax(0, 24rem) minmax(0, 1fr);
    gap: 4rem;
  }
}

.live__links {
  margin-top: 1.5rem;
  display: flex;
  gap: 1.5rem;

  a { color: var(--accent-soft); }
}

.live__code {
  min-width: 0;
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 1.25rem;

  figcaption { margin-bottom: 0.4rem; font-size: 0.9rem; color: var(--fg-muted); }

  pre {
    padding: 1rem 1.15rem;
    overflow-x: auto;
    background: var(--code-bg);
    border-radius: 8px;
    font-family: var(--font-mono);
    font-size: 0.85rem;
    line-height: 1.6;
    color: var(--fg-body);
  }

  pre:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
}

.stack { @include page.container; }

.stack__list {
  margin-top: 2rem;
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 28rem), 1fr));
  gap: 0 4rem;
}

.stack__row {
  display: grid;
  gap: 0.15rem 1.5rem;
  padding: 1rem 0;
  border-top: 1px solid var(--line);

  @media (min-width: 560px) { grid-template-columns: 11.5rem 1fr; }

  dt { font-weight: 600; }
  dt a { color: var(--accent-soft); text-underline-offset: 0.2em; }
}

.agents__container, .start__container {
  @include page.container-narrow;
  max-width: 76rem;
}

.agents__prompt { max-width: 44rem; margin: 1rem 0 0.25rem; }
.agents__logos { margin-top: 2.5rem; }
.agents__install { margin-top: 0.75rem; }
.agents__or { margin-top: 1rem; }
.agents__more { display: inline-block; margin-top: 1.5rem; color: var(--accent-soft); }

.start__commands {
  width: fit-content;
  max-width: 100%;
  margin: 0.5rem 0 1.5rem;
  padding: 1rem 1.4rem;
  font-family: var(--font-mono);
  font-size: 0.92rem;
  line-height: 1.7;
  color: var(--fg);
  background: var(--code-bg);
  border: 1px solid var(--line);
  border-radius: 8px;
  overflow-x: auto;
}

.ide-section__container {
  @include page.container;
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 3rem;
  align-items: center;

  @media (min-width: 1100px) { grid-template-columns: minmax(0, 24rem) minmax(0, 1fr); }
}

.ide-section__points { margin: 1.25rem 0 0; padding-left: 1.1rem; line-height: 1.6; li + li { margin-top: 0.4rem; } }
.ide-section__cta { margin-top: 1.75rem; display: flex; gap: 0.6rem; flex-wrap: wrap; }
.ide-section__note { margin-top: 1rem; font-size: 0.9rem; color: var(--fg-muted); }
.ide-section__shot { min-width: 0; }
</style>
