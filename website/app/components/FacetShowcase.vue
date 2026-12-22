<template>
  <div class="facet">
    <div class="facet__controls">
      <UiSegmented v-model="look" label="Look" :options="LOOKS" />
      <button type="button" class="facet__mode" :aria-pressed="dark" @click="dark = !dark">Dark</button>
    </div>
    <iframe ref="frame" class="facet__stage" src="/demo/" title="An app made with sinth:ui, to try the looks" loading="lazy" @load="send" />
    <p class="facet__line"><code>{ "ui": { "look": "<span :key="look" class="facet__value">{{ look }}</span>" } }</code></p>
    <p class="facet__note" aria-live="polite">{{ current }} <NuxtLink to="/docs/components/sinth-ui#looks">About the looks</NuxtLink></p>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import UiSegmented from '~/components/ui/Segmented.vue'

const LOOKS = [
  { id: 'facet', label: 'Facet', text: 'Glass only where something floats. Tables, forms and dialogs stay solid.' },
  { id: 'clear', label: 'Clear', text: 'Thin glass with large round corners, dialogs included.' },
  { id: 'frosted', label: 'Frosted', text: 'Thick, milky glass, dialogs included.' },
  { id: 'plain', label: 'Plain', text: 'Solid surfaces, for tools where nothing should shine through.' }
] as const

const look = ref<string>('facet')
const dark = ref(false)
const frame = ref<HTMLIFrameElement | null>(null)
const current = computed(() => LOOKS.find(l => l.id === look.value)?.text)

function send(): void {
  frame.value?.contentWindow?.postMessage({ look: look.value, dark: dark.value }, location.origin)
}

function onMessage(event: MessageEvent<{ stage?: string }>): void {
  if (event.source === frame.value?.contentWindow && event.data?.stage === 'ready' && (dark.value || look.value !== 'facet')) send()
}

watch([look, dark], send)
onMounted(() => window.addEventListener('message', onMessage))
onBeforeUnmount(() => window.removeEventListener('message', onMessage))
</script>

<style lang="scss" scoped>
.facet { margin-top: 2.25rem; text-align: center; }

.facet__controls {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 0.5rem 1.5rem;
  margin-bottom: 1.25rem;
}

.facet__mode {
  min-height: 2.6rem;
  padding: 0 1rem;
  font-size: 0.97rem;
  font-weight: 550;
  color: var(--fg-body);
  background: none;
  border: 1px solid var(--line-strong);
  border-radius: 7px;
  cursor: pointer;
  transition: color 0.2s, background-color 0.2s, border-color 0.2s;

  &:hover { color: var(--fg); border-color: var(--fg-muted); }
  &[aria-pressed='true'] { color: var(--bg); background: var(--fg); border-color: var(--fg); }
  &:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
}

.facet__stage {
  display: block;
  width: 100%;
  height: clamp(32rem, 62vh, 40rem);
  border: 0;
  border-radius: 14px;
  background: #e9ece4;
  box-shadow: 0 0 0 1px var(--line-strong), 0 40px 80px -40px #000;
}

.facet__line { margin-top: 1.5rem; font-family: var(--font-mono); font-size: 1rem; color: var(--fg-muted); }
.facet__value { display: inline-block; color: var(--accent-bright); animation: value-in 0.4s var(--ease-out); }
.facet__note { margin-top: 0.5rem; a { color: var(--accent-soft); } }

@keyframes value-in { from { opacity: 0; transform: translateY(0.6em); } }
</style>
