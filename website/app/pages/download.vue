<template>
  <div class="download">
    <header class="download__intro">
      <h1 class="download__title">Download Sinth IDE</h1>
      <p class="download__lead">
        The desktop editor for Sinth. The first start walks you through the setup, then you create your first site.
      </p>
      <div class="download__cta">
        <IdeDownload @detected="onDetected" />
        <p v-if="checked && !system" class="download__hint">Sinth IDE runs on computers with Windows, macOS or Linux. Open this page there, or pick a file below.</p>
      </div>
      <p class="download__note">
        Free and open source. It keeps itself up to date.
        <a :href="`${IDE_RELEASES}/latest`" target="_blank" rel="noopener">What's new</a>
      </p>
    </header>

    <section class="download__systems" aria-label="All systems">
      <article v-for="item in ideDownloads" :key="item.id" class="system" :class="{ 'system--yours': item.id === system }">
        <div>
          <h2 class="system__name">{{ item.name }}</h2>
          <p class="system__needs">{{ item.needs }}</p>
          <p v-if="item.note" class="system__needs system__note">{{ item.note }}</p>
        </div>
        <ul class="system__files">
          <li v-for="installer in item.installers" :key="installer.file">
            <a :href="installerUrl(installer)" :aria-label="`${item.name}: ${installer.label}`">{{ installer.label }}</a>
          </li>
        </ul>
        <p class="system__start">{{ item.firstStart }}</p>
      </article>
    </section>

    <p class="download__else">
      Already have an editor? Use the <NuxtLink to="/docs/tooling/editors">VS Code extension</NuxtLink>, or
      <NuxtLink to="/docs/getting-started/installation">start from the command line</NuxtLink>.
    </p>
  </div>
</template>

<script setup lang="ts">
import { ref } from 'vue'
import IdeDownload from '~/components/IdeDownload.vue'
import { IDE_RELEASES, ideDownloads, installerUrl, type System } from '~/utils/ide-download'

const system = ref<System | null>(null)
const checked = ref(false)

function onDetected(found: System | null): void {
  system.value = found
  checked.value = true
}

useCanonical('/download')

const description = 'Download Sinth IDE for Windows, macOS or Linux. Free desktop editor for Sinth with guided setup, live preview and automatic updates.'

useHead({
  title: 'Download Sinth IDE',
  meta: [
    { name: 'description', content: description },
    { property: 'og:title', content: 'Download Sinth IDE' },
    { property: 'og:description', content: description }
  ]
})
</script>

<style lang="scss" scoped>
@use '~/assets/css/components/page' as page;

.download { @include page.page; max-width: 64rem; margin: 0 auto; }
.download a { color: var(--accent-soft); }
.download :deep(.si-btn) { color: var(--bg); }

.download__title {
  font-family: var(--font-display);
  font-size: clamp(1.8rem, 4.5vw, 2.8rem);
  font-weight: 600;
  letter-spacing: -0.02em;
  line-height: 1.15;
  color: var(--fg);
}

.download__lead { margin-top: 1rem; max-width: 38rem; font-size: 1.125rem; line-height: 1.6; }
.download__cta { margin-top: 1.75rem; min-height: 2.75rem; }
.download__hint { max-width: 38rem; color: var(--fg); }
.download__note { margin-top: 1rem; font-size: 0.95rem; color: var(--fg-muted); }
.download__systems { margin-top: 3.5rem; border-bottom: 1px solid var(--line); }
.download__else { margin-top: 2rem; }

.system {
  display: grid;
  gap: 0.9rem 2rem;
  padding: 1.6rem 0;
  border-top: 1px solid var(--line);

  @media (min-width: 768px) { grid-template-columns: 13rem 12rem minmax(0, 1fr); }
}

.system--yours { border-top-color: var(--accent); }
.system__name { font-size: 1.15rem; font-weight: 650; color: var(--fg); }
.system__needs { margin-top: 0.25rem; font-size: 0.9rem; line-height: 1.5; color: var(--fg-muted); }
.system__note { color: var(--fg); }
.system__files { list-style: none; }
.system__files a { display: inline-block; padding: 0.2rem 0; }
.system__start { font-size: 0.95rem; line-height: 1.6; }
</style>
