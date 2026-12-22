import { ref, type Ref } from 'vue'

export function useCopy(text: string): { copied: Ref<boolean>; copy: () => Promise<void> } {
  const copied = ref(false)
  let timer: ReturnType<typeof setTimeout> | undefined

  async function copy(): Promise<void> {
    clearTimeout(timer)
    try {
      await navigator.clipboard.writeText(text)
      copied.value = true
      timer = setTimeout(() => { copied.value = false }, 1800)
    } catch {
      copied.value = false
    }
  }

  return { copied, copy }
}
