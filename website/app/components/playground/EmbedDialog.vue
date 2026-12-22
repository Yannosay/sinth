<template>
  <dialog ref="dialog" class="embed" aria-labelledby="embed-title" @close="emit('close')" @click.self="dialog?.close()">
    <form method="dialog" class="embed__head">
      <h2 id="embed-title">Put this on your website</h2>
      <button class="embed__close" aria-label="Close">×</button>
    </form>
    <div class="embed__body">
      <div class="embed__options">
        <label>Show
          <select v-model="options.view">
            <option value="split">Code and result</option><option value="preview">Result only</option><option value="code">Code only</option>
          </select>
        </label>
        <label>Colors
          <select v-model="options.theme">
            <option value="dark">Dark</option><option value="light">Light</option><option value="auto">Like the visitor's system</option>
          </select>
        </label>
        <label>Look of sinth:ui
          <select v-model="options.look">
            <option value="plain">Plain</option><option value="facet">Facet</option><option value="clear">Clear</option><option value="frosted">Frosted</option>
          </select>
        </label>
        <label>Accent color <input v-model="accent" type="color"></label>
        <label>File name <input v-model="options.title" type="text" maxlength="80"></label>
        <label>Height in pixels <input v-model.number="height" type="number" min="160" max="2000" step="20"></label>
        <label class="embed__check"><input v-model="options.readonly" type="checkbox"> Read only</label>
        <label class="embed__check"><input v-model="options.bar" type="checkbox"> Show the top bar</label>
      </div>
      <iframe class="embed__preview" title="Preview of the embed" :src="url" />
      <UiSegmented v-model="kind" label="Kind of snippet" :options="KINDS" />
      <pre class="embed__snippet" tabindex="0"><code>{{ snippet }}</code></pre>
      <div class="embed__foot">
        <button type="button" class="embed__copy" @click="copy">{{ copied ? 'Copied' : 'Copy' }}</button>
        <NuxtLink to="/docs/tooling/embedding" target="_blank">All options and events</NuxtLink>
      </div>
    </div>
  </dialog>
</template>

<script setup lang="ts">
import { computed, onMounted, reactive, ref, watch } from 'vue'
import UiSegmented from '~/components/ui/Segmented.vue'
import { changedEmbedOptions, EMBED_DEFAULTS, parseEmbedOptions, type EmbedOptions } from '~/playground/embed'
import { encodeCode } from '~/playground/share'

const props = defineProps<{ code: string }>()
const emit = defineEmits<{ close: [] }>()

const KINDS = [{ id: 'element', label: 'HTML element' }, { id: 'iframe', label: 'iframe only' }]
const DEFAULT_ACCENT = '#c58bff'

const dialog = ref<HTMLDialogElement | null>(null)
const options = reactive<EmbedOptions>({ ...EMBED_DEFAULTS })
const accent = ref(DEFAULT_ACCENT)
const height = ref(420)
const kind = ref('element')
const encoded = ref('')
const copied = ref(false)

const changed = computed(() => changedEmbedOptions(parseEmbedOptions({ ...options, tabs: options.tabs.join(','), accent: accent.value === DEFAULT_ACCENT ? '' : accent.value })))
const pixels = computed(() => Math.min(2000, Math.max(160, Math.round(Number(height.value) || 420))))
const url = computed(() => {
  const query = new URLSearchParams(changed.value).toString()
  return `${location.origin}/embed${query ? `?${query}` : ''}#code=${encoded.value}`
})
const escape = (value: string): string => value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;')
const snippet = computed(() => {
  if (kind.value === 'iframe') return `<iframe src="${escape(url.value)}" title="Sinth example" loading="lazy" style="width: 100%; height: ${pixels.value}px; border: 0; border-radius: 10px"></iframe>`
  const attributes = [...changed.value, ['height', String(pixels.value)]].map(([name, value]) => ` ${name}="${escape(String(value))}"`).join('')
  return !/<\/script|<!--/i.test(props.code)
    ? `<script async src="${location.origin}/embed.js"></` + `script>\n<sinth-embed${attributes}>\n<script type="text/sinth">\n${props.code.trimEnd()}\n</` + `script>\n</sinth-embed>`
    : `<script async src="${location.origin}/embed.js"></` + `script>\n<sinth-embed${attributes} code="${escape(props.code)}"></sinth-embed>`
})

async function copy(): Promise<void> {
  try {
    await navigator.clipboard.writeText(snippet.value)
    copied.value = true
    setTimeout(() => { copied.value = false }, 1800)
  } catch {
    copied.value = false
  }
}

watch(() => props.code, async value => { encoded.value = await encodeCode(value) }, { immediate: true })
onMounted(() => dialog.value?.showModal())
</script>

<style lang="scss" scoped>
.embed {
  width: min(60rem, calc(100vw - 2rem));
  max-height: calc(100dvh - 2rem);
  margin: auto;
  padding: 0;
  overflow: auto;
  color: var(--fg);
  background: var(--bg-elevated);
  border: 1px solid var(--line-strong);
  border-radius: 14px;

  &::backdrop { background: rgb(10 7 15 / 0.7); }
  &[open] { animation: embed-in 0.35s var(--ease-out); }
}

.embed__head { display: flex; align-items: center; justify-content: space-between; padding: 1.1rem 1.4rem 0; h2 { font-size: 1.2rem; font-weight: 650; } }
.embed__close { width: 2.5rem; height: 2.5rem; font-size: 1.5rem; line-height: 1; color: var(--fg-muted); background: none; border: 0; border-radius: 7px; cursor: pointer; &:hover { color: var(--fg); background: var(--bg-active); } }
.embed__body { padding: 1rem 1.4rem 1.4rem; }
.embed__options { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(12rem, 40%), 1fr)); gap: 0.9rem 1.2rem; margin-bottom: 1.2rem; }

label { display: grid; gap: 0.35rem; font-size: 0.92rem; color: var(--fg-body); }
select, input:not([type='checkbox']) { width: 100%; height: 2.5rem; padding: 0 0.6rem; font: inherit; color: var(--fg); background: var(--bg); border: 1px solid var(--line-strong); border-radius: 7px; }
input[type='color'] { padding: 0.25rem; cursor: pointer; }
.embed__check { display: flex; align-items: center; gap: 0.55rem; min-height: 2.5rem; input { width: 1.1rem; height: 1.1rem; accent-color: var(--accent); } }

.embed__preview { display: block; width: 100%; height: 17rem; margin-bottom: 1.2rem; border: 1px solid var(--line); border-radius: 10px; background: var(--code-bg); }
.embed__snippet { max-height: 14rem; margin: 0.9rem 0; padding: 0.9rem 1rem; overflow: auto; font: 0.82rem/1.6 var(--font-mono); white-space: pre-wrap; overflow-wrap: anywhere; background: var(--code-bg); border-radius: 8px; }
.embed__foot { display: flex; flex-wrap: wrap; align-items: center; gap: 0.8rem 1.4rem; a { color: var(--accent-soft); } }
.embed__copy { min-height: 2.5rem; padding: 0 1.3rem; font: inherit; font-weight: 600; color: var(--bg); background: var(--accent); border: 0; border-radius: 7px; cursor: pointer; &:hover { background: var(--accent-soft); } }
:is(select, input, button, .embed__snippet):focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }

@keyframes embed-in { from { opacity: 0; transform: translateY(20px) scale(0.98); } }
@media (prefers-reduced-motion: reduce) { .embed[open] { animation: none; } }
</style>
