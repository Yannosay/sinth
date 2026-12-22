import { nextTick, onMounted, ref, watch, type Ref, type WatchSource } from 'vue'

export function useMarker(container: Ref<HTMLElement | null>, active: string, sources: WatchSource[]): Ref<Record<string, string>> {
  const style = ref<Record<string, string>>({ opacity: '0' })

  function update(): void {
    const target = container.value?.querySelector<HTMLElement>(active)
    style.value = target
      ? { transform: `translate(${target.offsetLeft}px, ${target.offsetTop}px)`, width: `${target.offsetWidth}px`, height: `${target.offsetHeight}px` }
      : { ...style.value, opacity: '0' }
  }

  onMounted(() => {
    void nextTick(update)
    void document.fonts?.ready.then(update)
  })
  watch(sources, update, { flush: 'post' })
  return style
}
