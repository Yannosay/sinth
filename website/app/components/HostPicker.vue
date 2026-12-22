<template>
  <div class="hosts">
    <UiSegmented v-model="id" label="Host" :options="HOSTS" />
    <div class="hosts__stage">
      <p class="hosts__config"><code>"platform": "<span :key="host.platform" class="hosts__swap">{{ host.platform }}</span>"</code></p>
      <TransitionGroup tag="ul" name="file" class="hosts__files" :aria-label="`Files for ${host.label}`">
        <li v-for="file in host.files" :key="file.path" class="hosts__file">
          <code>{{ file.path }}</code><span>{{ file.text }}</span>
        </li>
      </TransitionGroup>
    </div>
    <p class="hosts__next" aria-live="polite">{{ host.next }} <NuxtLink :to="host.href">How it works</NuxtLink></p>
  </div>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue'
import UiSegmented from '~/components/ui/Segmented.vue'

const pages = { path: 'dist/', text: 'your pages' }
const deploy = '/docs/production/deploy'
const HOSTS = [
  { id: 'server', label: 'Your server', platform: 'node', href: '/docs/production/self-hosting', next: 'Copy the folder to any machine with Node.js and start it.', files: [{ path: '.sinth/deploy/server.mjs', text: 'server and routes in one file' }, { path: '.sinth/deploy/site/', text: 'your pages' }] },
  { id: 'container', label: 'Containers', platform: 'node', href: '/docs/production/self-hosting', next: 'For Kubernetes, AWS, Azure, Google Cloud and every other place that runs containers.', files: [{ path: '.sinth/deploy/Dockerfile', text: 'health check, no root user' }, { path: '.sinth/deploy/server.mjs', text: 'server and routes in one file' }, { path: '.sinth/deploy/site/', text: 'your pages' }] },
  { id: 'cloudflare', label: 'Cloudflare', platform: 'cloudflare-workers', href: deploy, next: 'sinth deploy uploads both and connects your domain.', files: [pages, { path: '.sinth/deploy/worker.js', text: 'server routes' }] },
  { id: 'vercel', label: 'Vercel', platform: 'vercel', href: deploy, next: 'sinth deploy uploads it, or Vercel builds it from Git.', files: [{ path: '.vercel/output/static/', text: 'your pages' }, { path: '.vercel/output/functions/', text: 'server routes' }] },
  { id: 'netlify', label: 'Netlify', platform: 'netlify', href: deploy, next: 'sinth deploy uploads both, or Netlify builds it from Git.', files: [pages, { path: '.netlify/v1/functions/', text: 'server routes' }] },
  { id: 'static', label: 'Static host', platform: 'static', href: deploy, next: 'Plain files for S3, nginx or any web space. Server routes need one of the other hosts.', files: [pages] }
]

const id = ref('server')
const host = computed(() => HOSTS.find(h => h.id === id.value) ?? HOSTS[0]!)
</script>

<style lang="scss" scoped>
.hosts { margin-top: 2.25rem; }

.hosts__stage {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 1.5rem 3rem;
  align-items: center;
  min-height: 15rem;
  margin-top: 1.25rem;
  padding: 1.75rem clamp(1.25rem, 4vw, 3rem);
  border: 1px solid var(--line);
  border-radius: 12px;
  background: var(--code-bg);

  @media (min-width: 900px) { grid-template-columns: minmax(0, 1fr) minmax(0, 1.25fr); }
}

.hosts__config { font-family: var(--font-mono); font-size: clamp(0.95rem, 2vw, 1.2rem); color: var(--fg-muted); overflow-wrap: anywhere; }
.hosts__swap { display: inline-block; color: var(--accent-bright); animation: swap 0.45s var(--ease-out); }

.hosts__files { position: relative; list-style: none; min-height: 11rem; display: flex; flex-direction: column; justify-content: center; }

.hosts__file {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 0 1.5rem;
  width: 100%;
  padding: 0.85rem 0;

  & + & { border-top: 1px solid var(--line); }
  code { font-family: var(--font-mono); font-size: 0.95rem; color: var(--fg); overflow-wrap: anywhere; }
  span { color: var(--fg-muted); }
}

.hosts__next { margin-top: 1rem; text-align: center; a { color: var(--accent-soft); } }

.file-move, .file-enter-active { transition: transform 0.45s var(--ease-out), opacity 0.3s; }
.file-leave-active { position: absolute; transition: opacity 0.12s; }
.file-enter-from { opacity: 0; transform: translateX(28px); }
.file-leave-to { opacity: 0; }

@keyframes swap { from { opacity: 0; transform: translateY(0.7em); } }
</style>
