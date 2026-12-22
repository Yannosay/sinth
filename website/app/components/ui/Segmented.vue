<template>
  <div ref="list" class="segmented" role="group" :aria-label="label">
    <span class="segmented__marker" :style="marker" aria-hidden="true" />
    <button
      v-for="option in options" :key="option.id" type="button" class="segmented__option"
      :aria-pressed="option.id === modelValue" @click="emit('update:modelValue', option.id)"
    >{{ option.label }}</button>
  </div>
</template>

<script setup lang="ts">
import { ref, toRef } from 'vue'

const props = defineProps<{ modelValue: string; label: string; options: readonly { id: string; label: string }[] }>()
const emit = defineEmits<{ 'update:modelValue': [value: string] }>()

const list = ref<HTMLElement | null>(null)
const marker = useMarker(list, '[aria-pressed="true"]', [toRef(props, 'modelValue')])
</script>

<style lang="scss" scoped>
.segmented {
  position: relative;
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 0.25rem;
}

.segmented__marker {
  position: absolute;
  top: 0;
  left: 0;
  border-radius: 7px;
  background: var(--fg);
  transition: transform 0.45s var(--ease-out), width 0.45s var(--ease-out), height 0.3s var(--ease-out);
}

.segmented__option {
  position: relative;
  min-height: 2.6rem;
  padding: 0 1rem;
  font-size: 0.97rem;
  font-weight: 550;
  color: var(--fg-body);
  background: none;
  border: 0;
  border-radius: 7px;
  cursor: pointer;
  transition: color 0.25s, background-color 0.15s;

  &:hover:not([aria-pressed='true']) { color: var(--fg); background: var(--bg-active); }
  &[aria-pressed='true'] { color: var(--bg); }
  &:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
}
</style>
