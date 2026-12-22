<template>
  <button type="button" class="command" :aria-label="`Copy: ${command}`" @click="copy">
    <code v-html="html" />
    <CopyLabel class="command__hint" :copied="copied" />
  </button>
</template>

<script setup lang="ts">
import CopyLabel from '~/components/ui/CopyLabel.vue'

const props = defineProps<{ command: string; html: string }>()
const { copied, copy } = useCopy(props.command)
</script>

<style scoped>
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
  transition: border-color 0.15s, transform 0.2s var(--ease-out);
}

.command:hover { border-color: var(--line-strong); }
.command:active { transform: scale(0.98); transition-duration: 0.15s, 0.05s; }
.command:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.command code { font-family: var(--font-mono); font-size: 0.88rem; overflow-x: auto; white-space: nowrap; }
.command__hint { flex-shrink: 0; font-size: 0.85rem; color: var(--fg-muted); }
</style>
