<template>
  <div class="looks">
    <div class="looks__controls">
      <UiSegmented v-model="look" label="Look" :options="LOOKS" />
      <button type="button" class="looks__mode" :aria-pressed="dark" @click="dark = !dark">Dark</button>
    </div>
    <div class="looks__controls">
      <div class="looks__colors" role="group" aria-label="Your color">
        <button
          v-for="color in COLORS" :key="color.name" type="button" class="looks__color" :style="{ '--swatch': color.value || '#1756b8' }"
          :aria-label="color.name" :aria-pressed="accent === color.value" @click="accent = color.value"
        />
        <label class="looks__own" :class="{ 'looks__own--on': !COLORS.some(c => c.value === accent) }">Your color
          <input type="color" :value="accent || '#1756b8'" @input="pick">
        </label>
      </div>
      <UiSegmented v-model="radius" label="Corners" :options="CORNERS" />
    </div>
    <iframe ref="frame" class="looks__stage" src="/demo/" title="An app made with sinth:ui, to try the looks" loading="lazy" @load="send" />
    <p class="looks__line"><code>{{ config }}</code></p>
    <p class="looks__note" aria-live="polite">{{ current }} <NuxtLink to="/docs/components/sinth-ui#your-own-design">Everything you can change</NuxtLink></p>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import UiSegmented from '~/components/ui/Segmented.vue'

const LOOKS = [
  { id: 'clear', label: 'Clear', text: 'The standard look: thin, bright glass with round corners.' },
  { id: 'facet', label: 'Facet', text: 'Glass only where something floats. Tables, forms and dialogs stay solid.' },
  { id: 'frosted', label: 'Frosted', text: 'Thick, milky glass, dialogs included.' },
  { id: 'plain', label: 'Plain', text: 'Solid surfaces, for tools where nothing should shine through.' }
] as const

const COLORS = [
  { name: 'Blue, the default', value: '' },
  { name: 'Yellow', value: '#ffd400' },
  { name: 'Green', value: '#0a7d5a' },
  { name: 'Red', value: '#d62839' },
  { name: 'Black', value: '#1a1a1a' }
]
const CORNERS = [{ id: '0', label: 'Square' }, { id: '', label: 'Soft' }, { id: '14px', label: 'Round' }]

const look = ref<string>('clear')
const accent = ref('')
const radius = ref('')
const dark = ref(true)
const theme = computed(() => ({ ...(accent.value && { accent: accent.value }), ...(radius.value && { radius: radius.value }), ...(!dark.value && { mode: 'light' }) }))
const config = computed(() => {
  const own = Object.entries(theme.value).map(([key, value]) => `"${key}": "${value}"`).join(', ')
  return `"ui": { "look": "${look.value}"${own && `, "theme": { ${own} }`} }`
})
const frame = ref<HTMLIFrameElement | null>(null)
const current = computed(() => LOOKS.find(l => l.id === look.value)?.text)

function pick(event: Event): void {
  accent.value = (event.target as HTMLInputElement).value
}

function send(): void {
  frame.value?.contentWindow?.postMessage({ look: look.value, dark: dark.value, theme: { ...theme.value } }, location.origin)
}

function onMessage(event: MessageEvent<{ stage?: string }>): void {
  if (event.source === frame.value?.contentWindow && event.data?.stage === 'ready' && (!dark.value || look.value !== 'clear' || accent.value || radius.value)) send()
}

watch([look, dark, theme], send)
onMounted(() => window.addEventListener('message', onMessage))
onBeforeUnmount(() => window.removeEventListener('message', onMessage))
</script>

<style lang="scss" scoped>
.looks { margin-top: 2.25rem; text-align: center; }

.looks__controls {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 0.5rem 1.5rem;
  margin-bottom: 1.25rem;
}

.looks__mode {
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

.looks__colors { display: flex; flex-wrap: wrap; align-items: center; justify-content: center; gap: 0.35rem; }

.looks__color {
  width: 2.6rem;
  height: 2.6rem;
  padding: 0;
  border: 0.5rem solid var(--bg-elevated);
  border-radius: 50%;
  background: var(--swatch) padding-box;
  box-shadow: inset 0 0 0 1px rgb(255 255 255 / 0.35), 0 0 0 0 var(--fg);
  cursor: pointer;
  transition: border-width 0.25s var(--ease-out), box-shadow 0.25s var(--ease-out);

  &:hover { border-width: 0.35rem; }
  &[aria-pressed='true'] { border-width: 0.35rem; box-shadow: 0 0 0 2px var(--fg); }
  &:focus-visible { outline: 2px solid var(--accent); outline-offset: 4px; }
}

.looks__own {
  display: flex;
  align-items: center;
  gap: 0.6rem;
  min-height: 2.6rem;
  margin-left: 0.4rem;
  padding: 0 0.5rem 0 0.9rem;
  font-size: 0.97rem;
  font-weight: 550;
  color: var(--fg-body);
  border: 1px solid var(--line-strong);
  border-radius: 7px;
  cursor: pointer;

  &:hover, &--on { color: var(--fg); border-color: var(--fg-muted); }
  &:focus-within { outline: 2px solid var(--accent); outline-offset: 2px; }
  input { width: 2rem; height: 1.7rem; padding: 0; background: none; border: 0; cursor: pointer; }
}

.looks__stage {
  display: block;
  width: 100%;
  height: clamp(32rem, 62vh, 40rem);
  border: 0;
  border-radius: 14px;
  background: #1b2629;
  box-shadow: 0 0 0 1px var(--line-strong), 0 40px 80px -40px #000;
}

.looks__line { margin-top: 1.5rem; font-family: var(--font-mono); font-size: 1rem; color: var(--accent-bright); overflow-wrap: anywhere; }
.looks__note { margin-top: 0.5rem; a { color: var(--accent-soft); } }
</style>
