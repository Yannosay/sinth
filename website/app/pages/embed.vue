<template>
  <div class="embed-page" :data-theme="options.theme" :style="style">
    <ClientOnly>
      <SinthPlayground v-if="ready" ref="playground" compact :options="options" :initial-code="code" @status="onStatus" @change="onChange" />
    </ClientOnly>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue'
import SinthPlayground from '~/components/playground/SinthPlayground.vue'
import { parseEmbedOptions } from '~/playground/embed'

definePageMeta({ layout: false })

useHead({
  title: 'Playground embed',
  meta: [{ name: 'robots', content: 'noindex' }]
})

interface HostMessage { type?: string; code?: unknown; options?: unknown }

const route = useRoute()
const options = ref(parseEmbedOptions({}))
const code = ref('')
const ready = ref(false)
const playground = ref<InstanceType<typeof SinthPlayground> | null>(null)
const style = computed(() => ({
  '--editor-size': `${options.value.size}px`,
  ...(options.value.accent ? { '--accent': options.value.accent, '--accent-dim': `color-mix(in srgb, ${options.value.accent} 14%, transparent)` } : {})
}))

function send(type: string, data: Record<string, unknown> = {}): void {
  if (window.parent !== window) window.parent.postMessage({ source: 'sinth-embed', type, ...data }, '*')
}

function onStatus(ok: boolean, error: string): void { send('compile', { ok, error }) }
function onChange(value: string): void { if (value !== code.value) send('change', { code: code.value = value }) }

function onMessage(event: MessageEvent<HostMessage>): void {
  if (window.parent === window || event.source !== window.parent || event.data?.type !== 'sinth-embed') return
  const { options: next, code: source } = event.data
  if (next && typeof next === 'object') options.value = parseEmbedOptions(next as Record<string, unknown>)
  if (typeof source === 'string') {
    code.value = source
    playground.value?.setCode(source)
  }
  ready.value = true
}

onNuxtReady(() => {
  options.value = parseEmbedOptions(route.query)
  window.addEventListener('message', onMessage)
  if (route.hash !== '#host') ready.value = true
  send('ready')
})
onBeforeUnmount(() => window.removeEventListener('message', onMessage))
</script>

<style lang="scss">
@mixin light {
  color-scheme: light;
  --bg: #f4f1f8;
  --fg: #1c1526;
  --fg-body: #3a3147;
  --fg-muted: #5f546e;
  --line: #d9d2e3;
  --line-soft: #e6e1ed;
  --line-strong: #a99dba;
  --accent: #7a35c9;
  --code-bg: #ffffff;
  --control: rgb(28 21 38 / 0.04);
  --control-hover: rgb(28 21 38 / 0.08);
  --status-ok: #15703a;
  --status-error: #b42318;
  --log-warn: #8a5a00;
  --syntax-comment: #6b5f7b;
  --syntax-keyword: #7a24c4;
  --syntax-type: #03608f;
  --syntax-attribute: #8a5200;
  --syntax-string: #15703a;
  --syntax-literal: #b3261e;
  --syntax-meta: #a01a9c;
}

.embed-page { height: 100vh; background: var(--code-bg); }
.embed-page[data-theme='light'] { @include light; }
@media (prefers-color-scheme: light) { .embed-page[data-theme='auto'] { @include light; } }
.embed-page > .playground { height: 100%; border: 0; border-radius: 0; }
</style>
