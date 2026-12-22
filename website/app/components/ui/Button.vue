<template>
  <component
    :is="href ? (external ? 'a' : NuxtLink) : 'button'"
    v-bind="href ? (external ? { href } : { to: href }) : {}"
    :target="href && external ? '_blank' : undefined"
    :rel="href && external ? 'noopener noreferrer' : undefined"
    :type="href ? undefined : 'button'"
    :class="['si-btn', `si-btn--${variant}`]"
  >
    <slot />
  </component>
</template>

<script setup lang="ts">
import { NuxtLink } from '#components'

defineProps({
  href: { type: String, default: '' },
  variant: { type: String, default: 'ghost' },
  external: { type: Boolean, default: true }
})
</script>

<style scoped>
.si-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 0.5rem;
  padding: 0.7rem 1.15rem;
  border-radius: 7px;
  font-family: var(--font-sans);
  font-size: 0.95rem;
  font-weight: 600;
  letter-spacing: 0;
  line-height: 1;
  text-transform: none;
  text-decoration: none;
  cursor: pointer;
  border: 1px solid transparent;
  transition: background-color 0.12s ease, border-color 0.12s ease, color 0.12s ease, transform 0.2s var(--ease-out);
  user-select: none;
  -webkit-user-select: none;
  white-space: nowrap;
}

.si-btn:active {
  transform: scale(0.96);
  transition-duration: 0.12s, 0.12s, 0.12s, 0.05s;
}

.si-btn:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}

.si-btn--filled {
  background: var(--fg);
  color: var(--bg);
  border-color: var(--fg);
}

.si-btn--filled:hover {
  background: #ffffff;
  border-color: #ffffff;
}

.si-btn--ghost {
  background: transparent;
  color: var(--fg);
  border-color: var(--line-strong);
}

.si-btn--ghost:hover {
  background: rgba(255, 255, 255, 0.05);
  border-color: rgba(255, 255, 255, 0.24);
}

.si-btn--accent {
  background: var(--accent);
  color: var(--bg);
  border-color: var(--accent);
}

.si-btn--accent:hover {
  background: var(--accent-soft);
  border-color: var(--accent-soft);
}
</style>