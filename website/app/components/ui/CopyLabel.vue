<template>
  <span class="copy-label" :class="{ 'copy-label--done': copied }">
    <span class="copy-label__text" :aria-hidden="copied">{{ label }}</span>
    <span class="copy-label__text copy-label__text--done" :aria-hidden="!copied">
      <svg viewBox="0 0 12 12" width="12" height="12" aria-hidden="true"><path d="M2 6.5 4.8 9.2 10 3.2" /></svg>Copied
    </span>
  </span>
</template>

<script setup lang="ts">
withDefaults(defineProps<{ copied: boolean; label?: string }>(), { label: 'Copy' })
</script>

<style scoped>
.copy-label {
  display: inline-grid;
  overflow: hidden;
  text-align: center;
}

.copy-label__text {
  grid-area: 1 / 1;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 0.35rem;
  white-space: nowrap;
  transition: transform 0.28s var(--ease-out), opacity 0.18s;
}

.copy-label__text--done {
  color: #86efac;
  opacity: 0;
  transform: translateY(100%);
}

.copy-label--done .copy-label__text { opacity: 0; transform: translateY(-100%); }
.copy-label--done .copy-label__text--done { opacity: 1; transform: none; }

path {
  fill: none;
  stroke: currentColor;
  stroke-width: 1.8;
  stroke-linecap: round;
  stroke-linejoin: round;
  stroke-dasharray: 12;
  stroke-dashoffset: 12;
}

.copy-label--done path { stroke-dashoffset: 0; transition: stroke-dashoffset 0.3s ease-out 0.14s; }
</style>
