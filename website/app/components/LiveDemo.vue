<template>
  <div class="live-demo">
    <template v-for="(visitor, index) in visitors" :key="visitor.name">
      <div v-if="index" class="wire" aria-hidden="true">
        <span class="wire__line" />
        <span v-for="pulse in pulses" :key="pulse.id" class="wire__pulse" :class="{ 'wire__pulse--back': pulse.from === 1 }" />
      </div>
      <section class="window" :aria-label="visitor.name">
        <header class="window__bar">
          <span>{{ visitor.name }}</span>
          <button type="button" class="window__button" @click="order(index)">Place order</button>
        </header>
        <TransitionGroup tag="ul" name="order" class="window__orders" :aria-live="index ? 'polite' : undefined">
          <li v-for="item in visitor.orders" :key="item.id" class="order">
            <span>{{ item.title }}</span>
            <span class="order__id">#{{ item.id }}</span>
          </li>
        </TransitionGroup>
      </section>
    </template>
  </div>
</template>

<script setup lang="ts">
import { onBeforeUnmount, reactive } from 'vue'

interface Order { id: number; title: string }

const TITLES = ['Desk lamp', 'Coffee beans', 'Notebook', 'Headphones', 'Plant pot', 'Backpack']
const TRAVEL_MS = 480
const VISIBLE = 4

const first: Order[] = [{ id: 1042, title: 'Backpack' }, { id: 1041, title: 'Plant pot' }]
const visitors = reactive([
  { name: 'Visitor in Berlin', orders: [...first] },
  { name: 'Visitor in Tokyo', orders: [...first] }
])
const pulses = reactive<{ id: number; from: number }[]>([])
const timers = new Set<ReturnType<typeof setTimeout>>()
let nextId = 1043

function add(index: number, item: Order): void {
  const list = visitors[index]
  if (!list) return
  list.orders = [item, ...list.orders].sort((a, b) => b.id - a.id).slice(0, VISIBLE)
}

function order(from: number): void {
  const id = nextId++
  const item = { id, title: TITLES[(id - 1043) % TITLES.length] ?? 'Order' }
  add(from, item)
  pulses.push({ id, from })
  const timer = setTimeout(() => {
    timers.delete(timer)
    pulses.splice(pulses.findIndex(p => p.id === id), 1)
    add(1 - from, item)
  }, TRAVEL_MS)
  timers.add(timer)
}

onBeforeUnmount(() => timers.forEach(clearTimeout))
</script>

<style lang="scss" scoped>
.live-demo {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  max-width: 54rem;
  margin: 2.5rem auto 0;
  text-align: left;

  @media (min-width: 700px) { grid-template-columns: minmax(0, 1fr) 7rem minmax(0, 1fr); }
}

.window {
  height: 13.6rem;
  overflow: hidden;
  background: var(--bg);
  border: 1px solid var(--line);
  border-radius: 8px;
}

.window__bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0.55rem 0.6rem 0.55rem 1rem;
  border-bottom: 1px solid var(--line);
  font-size: 0.9rem;
  color: var(--fg-muted);
}

.window__button {
  padding: 0.35rem 0.75rem;
  font-size: 0.85rem;
  font-weight: 600;
  color: var(--bg);
  background: var(--accent);
  border: 0;
  border-radius: 6px;
  cursor: pointer;
  transition: background-color 0.12s, transform 0.2s var(--ease-out);

  &:hover { background: var(--accent-soft); }
  &:active { transform: scale(0.95); transition-duration: 0.12s, 0.05s; }
  &:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
}

.window__orders { position: relative; list-style: none; }

.order {
  display: flex;
  justify-content: space-between;
  width: 100%;
  padding: 0.5rem 1rem;
  border-bottom: 1px solid var(--line-soft);
  font-size: 0.95rem;
  color: var(--fg);
}

.order__id { color: var(--fg-dim); font-variant-numeric: tabular-nums; }

.order-enter-active { animation: arrive 1.1s ease-out; transition: transform 0.38s var(--ease-out), opacity 0.2s; }
.order-move { transition: transform 0.38s var(--ease-out); }
.order-leave-active { position: absolute; bottom: 0; transition: opacity 0.2s; }
.order-enter-from { opacity: 0; transform: translateY(-100%); }
.order-leave-to { opacity: 0; }

@keyframes arrive { from { background: rgba(197, 139, 255, 0.32); } }

.wire { position: relative; height: 2.75rem; container-type: size; }

.wire__line {
  position: absolute;
  inset: 0 auto 0 50%;
  border-left: 1px dashed var(--line-strong);
}

.wire__pulse {
  position: absolute;
  top: -5px;
  left: calc(50% - 5px);
  width: 11px;
  height: 11px;
  border-radius: 50%;
  background: var(--accent);
  animation: travel 0.48s cubic-bezier(0.5, 0, 0.3, 1) both;
}

.wire__pulse--back { animation-direction: reverse; }

@keyframes travel { to { transform: translateY(100cqh); } }

@media (min-width: 700px) {
  .wire { height: auto; }
  .wire__line { inset: 50% 0 auto; border-left: 0; border-top: 1px dashed var(--line-strong); }
  .wire__pulse { top: calc(50% - 5px); left: -5px; animation-name: travel-x; }
}

@keyframes travel-x { to { transform: translateX(100cqw); } }
</style>
