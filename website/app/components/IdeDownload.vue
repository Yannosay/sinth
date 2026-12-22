<template>
  <UiButton v-if="download" :key="download.id" :href="installerUrl(download.installers[0].file)" same-tab variant="accent">
    <DownloadIcon />Download for {{ download.name }}
  </UiButton>
  <UiButton v-else-if="fallback" :href="fallback" :external="false" variant="accent">
    <DownloadIcon />Download Sinth IDE
  </UiButton>
</template>

<script setup lang="ts">
import { computed, h, onMounted, ref } from 'vue'
import UiButton from '~/components/ui/Button.vue'
import { detectSystem, ideDownloads, installerUrl, type System } from '~/utils/ide-download'

defineProps<{ fallback?: string }>()
const emit = defineEmits<{ detected: [system: System | null] }>()

const system = ref<System | null>(null)
const download = computed(() => ideDownloads.find(d => d.id === system.value))
const DownloadIcon = () => h('svg', { 'viewBox': '0 0 24 24', 'width': 16, 'height': 16, 'fill': 'none', 'stroke': 'currentColor', 'stroke-width': 2.2, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' }, [h('path', { d: 'M12 4v11m0 0 4.5-4.5M12 15l-4.5-4.5M5 20h14' })])

onMounted(() => {
  system.value = detectSystem(navigator.userAgent, navigator.maxTouchPoints)
  emit('detected', system.value)
})
</script>
