<template>
  <div class="checks">
    <UiSegmented v-model="id" label="Mistake" :options="cases" />
    <div class="checks__panes">
      <figure class="checks__code">
        <figcaption>pages/index.sinth</figcaption>
        <pre tabindex="0"><code :key="id"><span
          v-for="(line, i) in current.lines" :key="i" class="checks__line"
          :class="{ 'checks__line--bad': i + 1 === current.line && !fixed, 'checks__line--good': i + 1 === current.line && fixed }" :style="{ '--line': i }"
          v-html="(i + 1 === current.line && fixed ? current.fixed : line) || ' '" /></code></pre>
      </figure>
      <figure class="checks__terminal">
        <figcaption>{{ current.command }}</figcaption>
        <Transition name="result" mode="out-in">
          <div :key="`${id}-${fixed}`" class="checks__result" role="status">
            <template v-if="fixed">
              <p class="checks__ok">✓ {{ current.command === 'sinth check' ? '1 page(s) checked, no errors' : 'Built 1 page(s) into dist' }}</p>
              <button type="button" class="checks__button checks__button--quiet" @click="fixed = false">Undo</button>
            </template>
            <template v-else>
              <p><span class="checks__error">error[{{ current.code }}]</span>: {{ current.message }}</p>
              <p class="checks__hint">hint: {{ current.hint }}</p>
              <button type="button" class="checks__button" @click="fixed = true">Fix it</button>
            </template>
          </div>
        </Transition>
      </figure>
    </div>
    <p v-if="rule" class="checks__rule">The rule: <code>{{ rule }}</code></p>
    <p v-else class="checks__rule">This check is always on.</p>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import UiSegmented from '~/components/ui/Segmented.vue'
import samples from '~~/samples/checks.json?highlight'

interface Case { id: string; label: string; command: string; config: Record<string, unknown>; line: number; code: string; message: string; hint: string; lines: string[]; fixed: string }

const cases = samples as unknown as Case[]
const id = ref(cases[0]!.id)
const fixed = ref(false)
const current = computed(() => cases.find(c => c.id === id.value) ?? cases[0]!)
const rule = computed(() => Object.keys(current.value.config).length ? JSON.stringify(current.value.config).replace(/([:,{])(?=\S)/g, '$1 ').replace(/(?<=[^\s{])}/g, ' }') : '')

watch(id, () => { fixed.value = false })
</script>

<style lang="scss" scoped>
.checks { margin-top: 2.25rem; }

.checks__panes {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  margin-top: 1.25rem;
  overflow: hidden;
  border: 1px solid var(--line);
  border-radius: 12px;
  background: var(--code-bg);

  @media (min-width: 900px) { grid-template-columns: minmax(0, 1.15fr) minmax(0, 1fr); }
}

figure { min-width: 0; padding: 1.1rem 0 1.4rem; }
figcaption { padding: 0 1.4rem 0.7rem; font-size: 0.9rem; color: var(--fg-muted); }

.checks__terminal {
  min-height: 15.5rem;
  background: #0d0a13;
  border-top: 1px solid var(--line);

  @media (min-width: 900px) { border-top: 0; border-left: 1px solid var(--line); }
}

pre { overflow-x: auto; font-family: var(--font-mono); font-size: 0.88rem; line-height: 1.75; color: var(--fg-body); }
pre code { display: block; width: max-content; min-width: 100%; }
pre:focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; }

.checks__line {
  display: block;
  padding: 0 1.4rem;
  min-height: 1lh;
  white-space: pre;
  animation: line-in 0.4s var(--ease-out) calc(var(--line) * 28ms) backwards;
  transition: background-color 0.35s;
}

.checks__line--bad { background: rgba(248, 113, 113, 0.17); box-shadow: inset 3px 0 0 #f87171; }
.checks__line--good { background: rgba(110, 231, 183, 0.14); box-shadow: inset 3px 0 0 #6ee7b7; }

.checks__result { padding: 0 1.4rem; font-family: var(--font-mono); font-size: 0.9rem; line-height: 1.65; overflow-wrap: anywhere; color: var(--fg); }
.checks__error { color: #ff9b9b; font-weight: 650; }
.checks__hint { margin-top: 0.7rem; color: var(--fg-muted); }
.checks__ok { color: #6ee7b7; }

.checks__button {
  margin-top: 1.4rem;
  min-height: 2.5rem;
  padding: 0 1.2rem;
  font-family: var(--font-sans);
  font-size: 0.97rem;
  font-weight: 600;
  color: var(--bg);
  background: var(--accent);
  border: 1px solid transparent;
  border-radius: 7px;
  cursor: pointer;
  transition: background-color 0.15s, transform 0.15s var(--ease-out);

  &:hover { background: var(--accent-soft); }
  &:active { transform: scale(0.96); }
  &:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
}

.checks__button--quiet { color: var(--fg); background: none; border-color: var(--line-strong); &:hover { background: var(--bg-active); } }

.checks__rule {
  margin-top: 1rem;
  text-align: center;
  font-size: 0.95rem;
  color: var(--fg-muted);

  code { font-family: var(--font-mono); font-size: 0.92em; color: var(--accent-bright); overflow-wrap: anywhere; }
}

.result-enter-active { transition: opacity 0.25s, transform 0.35s var(--ease-out); }
.result-leave-active { transition: opacity 0.12s; }
.result-enter-from { opacity: 0; transform: translateY(10px); }
.result-leave-to { opacity: 0; }

@keyframes line-in { from { opacity: 0; transform: translateX(-10px); } }
</style>
