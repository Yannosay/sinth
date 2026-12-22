<template>
  <component
    :is="href ? (external ? 'a' : NuxtLink) : 'button'"
    v-bind="href ? (external ? { href } : { to: href }) : {}"
    :target="href && external && !sameTab ? '_blank' : undefined"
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
  external: { type: Boolean, default: true },
  sameTab: { type: Boolean, default: false }
})
</script>

<style scoped>
.si-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 0.5rem;
  padding: 0.75rem 1.25rem;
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
  box-shadow: 0 3px 0 var(--edge);
  transition: background-color 0.15s, border-color 0.15s, transform 0.3s var(--spring), box-shadow 0.3s var(--spring);
  user-select: none;
  -webkit-user-select: none;
  white-space: nowrap;
}

.si-btn:hover {
  transform: translateY(-2px);
  box-shadow: 0 5px 0 var(--edge);
}

.si-btn:active {
  transform: translateY(3px);
  box-shadow: 0 0 0 var(--edge);
  transition-duration: 0.05s;
}

.si-btn:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}

.si-btn--filled {
  --edge: #a497b5;
  background: var(--fg);
  color: var(--bg);
  border-color: var(--fg);
}

.si-btn--filled:hover {
  background: #ffffff;
  border-color: #ffffff;
}

.si-btn--ghost {
  --edge: #100c17;
  background: #2c2239;
  color: var(--fg);
  border-color: #44365a;
}

.si-btn--ghost:hover {
  background: #37294a;
  border-color: #5a4775;
}

.si-btn--accent {
  --edge: #7d4bb0;
  background: var(--accent);
  color: var(--bg);
  border-color: var(--accent);
}

.si-btn--accent:hover {
  background: var(--accent-soft);
  border-color: var(--accent-soft);
}
</style>