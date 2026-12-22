<template>
  <div class="home">
    <section class="hero">
      <div class="hero__inner">
        <div class="hero__text">
          <SinthLogo class="hero__logo" />
          <h1 class="hero__title">One language for the whole website</h1>
          <p class="hero__tagline">
            Its compiler catches wrong types, inaccessible pages and uninvited trackers. Before your visitors do.
          </p>
          <div class="hero__cta">
            <UiButton href="/docs/getting-started/introduction" :external="false" variant="accent">Get started</UiButton>
            <UiButton href="/playground" :external="false" variant="ghost">Open the playground</UiButton>
          </div>
          <CopyCommand :command="installCommand" :html="installHtml" />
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

    <section class="band band--raised" aria-labelledby="looks-heading">
      <div class="stack">
        <div v-reveal class="intro">
          <h2 id="looks-heading" class="heading">Clear: glass you can still read</h2>
          <p class="body">
            The new look of the built-in component library. Give it your color, and the compiler works out
            readable text, links and dark mode. Drag the map, open the menu, make it yours.
          </p>
        </div>
        <LookShowcase v-reveal="{ from: 'tilt' }" />
      </div>
    </section>

    <section class="band" aria-labelledby="checks-heading">
      <div class="stack">
        <div v-reveal class="intro">
          <h2 id="checks-heading" class="heading">The build says no before legal does</h2>
          <p class="body">
            The compiler checks more than types: whether everyone can use the page, whom it contacts, and which licenses
            come with your packages. Pick a mistake, then fix it.
          </p>
        </div>
        <CompilerChecks v-reveal />
      </div>
    </section>

    <section class="band band--raised" aria-labelledby="live-heading">
      <div class="live">
        <div v-reveal class="intro">
          <h2 id="live-heading" class="heading">Changes reach every open page</h2>
          <p class="body">
            A server route publishes to a channel, and each visitor sees the update without reloading. It needs no
            WebSocket library, and on a single server no extra service.
          </p>
          <p class="body">
            Run it on your own server or in Docker with <code>"platform": "node"</code>: one server file with health
            checks, request logs and graceful shutdown. On Cloudflare or with several servers, pages read live data from
            your database or a broker instead.
          </p>
          <p class="live__links">
            <NuxtLink to="/docs/full-stack/live-data">Live data</NuxtLink>
            <NuxtLink to="/docs/production/self-hosting">Self-hosting</NuxtLink>
          </p>
        </div>
        <LiveDemo />
        <p v-reveal class="live__note">Place an order in either window. The demo is simulated in your browser; this is the code behind it:</p>
        <div class="live__code">
          <figure v-reveal>
            <figcaption>functions/api/orders.ts</figcaption>
            <pre tabindex="0"><code v-html="ordersServer" /></pre>
          </figure>
          <figure v-reveal="{ delay: 120 }">
            <figcaption>pages/orders.sinth</figcaption>
            <pre tabindex="0"><code v-html="ordersPage" /></pre>
          </figure>
        </div>
      </div>
    </section>

    <section class="band" aria-labelledby="hosts-heading">
      <div class="stack">
        <div v-reveal class="intro">
          <h2 id="hosts-heading" class="heading">Change hosts by changing one word</h2>
          <p class="body">
            Pages and server routes stay the same. The build writes what each host needs. A page that looks different for
            every visitor gets one more file and is
            <NuxtLink to="/docs/full-stack/pages-on-request">rendered on request</NuxtLink>.
          </p>
        </div>
        <HostPicker v-reveal />
        <p v-reveal class="body stack__note">
          On your own server, Sinth brings JSON logs, metrics, health checks and restarts without dropped requests. What
          security, legal and operations need to know is in the <NuxtLink to="/docs/production/company-use">guide for
          companies</NuxtLink>.
        </p>
      </div>
    </section>

    <section class="band band--raised" aria-labelledby="agents-heading">
      <div class="agents__container intro">
        <h2 id="agents-heading" v-reveal class="heading">Built for working with AI agents</h2>
        <p v-reveal class="body">
          A Sinth page is one short file with its markup, state and styles, so an agent reads less and changes less.
          The compiler checks every edit and returns machine-readable fixes, and the Sinth skill teaches the agent to
          build with <code>sinth:ui</code> instead of piling up custom code.
        </p>
        <div v-reveal class="agents__install">
          <CopyCommand :command="skillCommand" :html="skillHtml" />
          <p class="agents__or">in a Sinth project, or paste this into your agent:</p>
          <AgentPrompt class="agents__prompt" />
        </div>
        <AgentLogos class="agents__logos" />
        <NuxtLink to="/docs/tooling/ai-agents" class="agents__more">What the skill changes</NuxtLink>
      </div>
    </section>

    <section class="band" aria-labelledby="ide-heading">
      <div class="ide-section__container">
        <div v-reveal="{ from: 'left' }" class="ide-section__text">
          <h2 id="ide-heading" class="heading">Sinth IDE</h2>
          <p class="body">
            A desktop editor made for Sinth. It sets up Sinth, creates your first site, and you press Run: the page appears in a built-in preview next to
            your code and updates on every save. Errors from <code>sinth check</code> appear inline, and completions know
            every element, <code>sinth:ui</code> component and attribute.
          </p>
          <ul class="ide-section__points">
            <li>Build, check and deploy from the title bar or the command palette</li>
            <li>Quick open for every file, and phone and tablet sizes in the preview</li>
            <li>Picks up edits from git and AI agents, and never closes unsaved work</li>
            <li>Signed automatic updates for Windows, macOS and Linux</li>
          </ul>
          <div class="ide-section__cta">
            <IdeDownload fallback="/download" />
            <UiButton href="/download" :external="false" variant="ghost">All systems</UiButton>
          </div>
          <p class="ide-section__note">Free and open source. Prefer VS Code? There is <NuxtLink to="/docs/tooling/editors">an extension</NuxtLink>.</p>
        </div>
        <IdeShowcase v-reveal="{ from: 'tilt' }" class="ide-section__shot" />
      </div>
    </section>

    <section class="band band--raised" aria-labelledby="start-heading">
      <div class="start__container intro">
        <h2 id="start-heading" v-reveal class="heading">Start in a minute</h2>
        <pre v-reveal class="start__commands"><code v-html="startHtml" /></pre>
        <p v-reveal class="body">
          Needs Node.js 18.17 or newer. Works with the <a href="https://github.com/Yannosay/sinth/releases/latest" target="_blank" rel="noopener">VS Code extension</a>
          and <NuxtLink to="/download">Sinth IDE</NuxtLink>.
        </p>
        <p v-reveal class="body">
          <NuxtLink to="/docs/getting-started/pages-and-routing">Routing</NuxtLink>,
          <NuxtLink to="/docs/full-stack/data-fetching">data loading</NuxtLink>,
          <NuxtLink to="/docs/full-stack/sessions">sign-in</NuxtLink>,
          <NuxtLink to="/docs/production/seo">search tags</NuxtLink> and
          <NuxtLink to="/docs/full-stack/desktop">desktop apps</NuxtLink> are part of it from the first day.
        </p>
      </div>
    </section>
  </div>
</template>

<script setup lang="ts">
import UiButton from '~/components/ui/Button.vue'
import CopyCommand from '~/components/ui/CopyCommand.vue'
import LookShowcase from '~/components/LookShowcase.vue'
import CompilerChecks from '~/components/CompilerChecks.vue'
import HostPicker from '~/components/HostPicker.vue'
import LiveDemo from '~/components/LiveDemo.vue'
import SinthLogo from '~/components/SinthLogo.vue'
import SinthPlayground from '~/components/playground/SinthPlayground.vue'
import AgentPrompt from '~/components/AgentPrompt.vue'
import AgentLogos from '~/components/AgentLogos.vue'
import IdeDownload from '~/components/IdeDownload.vue'
import IdeShowcase from '~/components/IdeShowcase.vue'
import ordersServer from '~~/samples/orders.ts.txt?highlight'
import ordersPage from '~~/samples/orders.sinth.txt?highlight'
import installHtml from '~~/samples/install.sh.txt?highlight'
import skillHtml from '~~/samples/skill.sh.txt?highlight'
import startHtml from '~~/samples/start.sh.txt?highlight'

const installCommand = 'npx @yannosay/sinth create my-site'
const skillCommand = 'npx sinth skill'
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
const description = 'Sinth is a compiled, type-checked language for websites and web apps: reactive components, file-based routing, prerendered pages, API routes, live updates, and builds for your own servers, containers and the common hosts.'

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
  overflow-x: clip;
  padding: clamp(2.5rem, 6vw, 5rem) 1.5rem clamp(3.5rem, 7vw, 6rem);
}

.hero__inner { @include page.container; }

.hero__text {
  display: flex;
  flex-direction: column;
  align-items: center;
  text-align: center;
}

.hero__title, .hero__tagline, .hero__cta, .hero__text > .command, .hero__demo { animation: hero-in 0.8s var(--ease-out) backwards; }
.hero__title { animation-name: hero-title; }
.hero__tagline { animation-delay: 0.08s; }
.hero__cta { animation-delay: 0.16s; }
.hero__text > .command { animation-delay: 0.24s; }
.hero__demo { animation-duration: 1.1s; animation-delay: 0.3s; }

@keyframes hero-title { from { transform: translateY(28px); } }
@keyframes hero-in { from { opacity: 0; transform: translateY(36px); } }

.hero__logo { width: min(100%, 25rem); }

.hero__title {
  margin-top: 1.75rem;
  font-family: var(--font-display);
  font-size: clamp(1.6rem, 3.4vw, 2.5rem);
  font-weight: 600;
  letter-spacing: -0.02em;
  line-height: 1.2;
  text-wrap: balance;
  color: var(--fg);
}

.hero__tagline {
  margin-top: 1rem;
  max-width: 41rem;
  font-size: 1.125rem;
  line-height: 1.6;
  text-wrap: balance;
}

.hero__cta {
  margin-top: 1.75rem;
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 0.6rem;
}

.hero__demo { margin-top: 3rem; }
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
  text-align: center;
  color: var(--fg-muted);

  a { color: var(--accent-soft); }
}

.band { padding: clamp(3.5rem, 7vw, 6rem) 1.5rem; }
.band--raised { background: var(--bg-elevated); }

.intro {
  text-align: center;

  .body { margin-inline: auto; text-wrap: balance; }
}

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
  code { font-family: var(--font-mono); font-size: 0.88em; color: var(--accent-bright); white-space: nowrap; }
}

.live { @include page.container; }

.live__links {
  margin-top: 1.5rem;
  display: flex;
  justify-content: center;
  gap: 1.5rem;

  a { color: var(--accent-soft); }
}

.live__note { margin-top: 1.25rem; text-align: center; font-size: 0.95rem; color: var(--fg-muted); }

.live__code {
  margin-top: 2rem;
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 1.5rem;

  @media (min-width: 900px) { grid-template-columns: repeat(2, minmax(0, 1fr)); }

  figure { display: flex; flex-direction: column; min-width: 0; }

  figcaption { margin-bottom: 0.4rem; font-size: 0.9rem; color: var(--fg-muted); }

  pre {
    flex: 1;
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
.stack__note { margin: 2.5rem auto 0; text-align: center; text-wrap: balance; }

.agents__container, .start__container {
  @include page.container;
}

.agents__prompt { max-width: 44rem; margin: 1rem auto 0.25rem; text-align: left; }
.agents__logos { margin-top: 2.5rem; }
.agents__install { margin-top: 0.75rem; }
.agents__or { margin-top: 1rem; }
.agents__more { display: inline-block; margin-top: 1.5rem; color: var(--accent-soft); }

.start__commands {
  width: fit-content;
  max-width: 100%;
  margin: 0.5rem auto 1.5rem;
  padding: 1rem 1.4rem;
  font-family: var(--font-mono);
  font-size: 0.92rem;
  line-height: 1.7;
  text-align: left;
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
