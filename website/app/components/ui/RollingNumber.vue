<template>
  <span class="rolling" :data-direction="direction">
    <Transition name="roll"><span :key="value" class="rolling__value">{{ value }}</span></Transition>
  </span>
</template>

<script setup lang="ts">
import { ref, watch } from 'vue'

const props = defineProps<{ value: number }>()
const direction = ref<'up' | 'down'>('up')

watch(() => props.value, (next, last) => { direction.value = next > last ? 'up' : 'down' }, { flush: 'sync' })
</script>

<style scoped>
.rolling { display: inline-grid; overflow: hidden; vertical-align: bottom; text-align: center; font-variant-numeric: tabular-nums; }
.rolling__value { grid-area: 1 / 1; }
.roll-enter-active, .roll-leave-active { transition: transform 0.4s var(--ease-out), opacity 0.25s; }
.roll-enter-from, .rolling[data-direction='down'] .roll-leave-to { opacity: 0; transform: translateY(100%); }
.roll-leave-to, .rolling[data-direction='down'] .roll-enter-from { opacity: 0; transform: translateY(-100%); }
</style>
