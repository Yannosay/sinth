<template>
  <nav class="docs-toc" aria-label="On this page">
    <p class="docs-toc__label">On this page</p>
    <ul ref="list" class="docs-toc__list">
      <li class="docs-toc__marker" :style="marker" aria-hidden="true" />
      <li
        v-for="heading in headings"
        :key="heading.id"
        :class="['docs-toc__item', `docs-toc__item--depth-${heading.depth}`]"
      >
        <a :href="`#${heading.id}`" class="docs-toc__link" :class="{ 'docs-toc__link--active': heading.id === activeId }" :aria-current="heading.id === activeId ? 'true' : undefined">{{ heading.text }}</a>
      </li>
    </ul>
  </nav>
</template>

<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'

interface TocHeading {
  id: string
  text: string
  depth: number
}

const props = defineProps<{ headings: TocHeading[] }>()

const OFFSET = 120
const list = ref<HTMLElement | null>(null)
const activeId = ref('')
const marker = useMarker(list, '.docs-toc__link--active', [activeId])
let frame = 0

function track(): void {
  frame = 0
  const atEnd = window.scrollY > 0 && window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 2
  const passed = props.headings.filter(h => (document.getElementById(h.id)?.getBoundingClientRect().top ?? Infinity) <= OFFSET)
  const visible = props.headings.filter(h => (document.getElementById(h.id)?.getBoundingClientRect().top ?? Infinity) < window.innerHeight)
  activeId.value = ((atEnd ? visible.at(-1) : passed.at(-1)) ?? props.headings[0])?.id ?? ''
}

function onScroll(): void {
  frame ||= requestAnimationFrame(track)
}

onMounted(() => {
  track()
  window.addEventListener('scroll', onScroll, { passive: true })
  window.addEventListener('resize', onScroll, { passive: true })
})

onBeforeUnmount(() => {
  window.removeEventListener('scroll', onScroll)
  window.removeEventListener('resize', onScroll)
  cancelAnimationFrame(frame)
})
</script>

<style scoped>
.docs-toc__label {
  font-size: 0.9rem;
  font-weight: 650;
  color: var(--fg);
  margin-bottom: 0.8rem;
}

.docs-toc__list {
  position: relative;
  list-style: none;
  padding: 0;
  margin: 0;
  display: flex;
  flex-direction: column;
  gap: 0.05rem;
}

.docs-toc__item {
  padding: 0;
  margin: 0;
}

.docs-toc__item--depth-3 {
  padding-left: 0.75rem;
}

.docs-toc__link {
  display: block;
  padding: 0.3rem 0;
  font-size: 0.8rem;
  line-height: 1.5;
  color: var(--fg-dim);
  text-decoration: none;
  transition: color 0.15s;
}

.docs-toc__marker {
  position: absolute;
  top: 0;
  left: 0;
  pointer-events: none;
  transition: transform 0.3s var(--ease-out), height 0.3s var(--ease-out), opacity 0.2s;
}

.docs-toc__marker::before {
  content: '';
  position: absolute;
  inset: 4px auto 4px -0.8rem;
  width: 2px;
  border-radius: 1px;
  background: var(--accent);
}

.docs-toc__link--active { color: var(--fg); }

.docs-toc__link:hover {
  color: var(--fg);
}

.docs-toc__link:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}
</style>