<template>
  <div :key="plays" class="logo" :class="{ 'logo--still': still }" role="img" aria-label="Sinth 5" @click="replay">
    <span v-for="g in glyphs" :key="g.id" :class="['logo__glyph', `logo__glyph--${g.id}`]" :style="g.style" />
    <span class="logo__shine"><span /></span>
    <span class="logo__ring" />
    <span v-for="i in 8" :key="i" class="logo__spark" :style="{ '--angle': `${i * 45 - 22}deg`, '--reach': i % 2 ? '340%' : '520%' }"><span /></span>
    <span v-for="i in 18" :key="i" class="logo__trail" :style="{ '--step': i }"><span /></span>
    <span class="logo__star"><span class="logo__star-img" /></span>
  </div>
</template>

<script setup lang="ts">
import { ref } from 'vue'

const WIDTH = 949
const plays = ref(0)
const still = ref(import.meta.client && !useNuxtApp().isHydrating)

function replay(): void {
  still.value = false
  plays.value++
}

const glyphs = [
  { id: 's', left: 0, width: 199 },
  { id: 'i', left: 199, width: 64 },
  { id: 'n', left: 263, width: 171 },
  { id: 'th', left: 434, width: 298 },
  { id: '5', left: 775, width: 174 }
].map(({ id, left, width }) => ({
  id,
  style: {
    left: `${left / WIDTH * 100}%`,
    width: `${width / WIDTH * 100}%`,
    backgroundSize: `${WIDTH / width * 100}% 100%`,
    backgroundPosition: `${left / (WIDTH - width) * 100}% 0`
  }
}))
</script>

<style lang="scss" scoped>
@use 'sass:list';

$flight: 1.3s;
$land: 0.1s + $flight;

// The flight as offsets from the resting place, in units of a logo that is 949 wide: along the letters, then back over them.
$out: (-400 175, -40 235, 510 112, 640 25);
$back: (640 25, 805 -85, 130 -215, 0 0);

@function bezier($p, $axis, $t) {
  $u: 1 - $t;
  @return $u * $u * $u * list.nth(list.nth($p, 1), $axis) + 3 * $u * $u * $t * list.nth(list.nth($p, 2), $axis)
    + 3 * $u * $t * $t * list.nth(list.nth($p, 3), $axis) + $t * $t * $t * list.nth(list.nth($p, 4), $axis);
}

@keyframes flight {
  @for $i from 0 through 50 {
    $t: $i * 0.02;
    $curve: $out;
    $s: $t * 2.272727;
    @if $t >= 0.44 {
      $curve: $back;
      $s: ($t - 0.44) * 1.785714;
    }
    #{$i * 2%} { transform: translate(#{bezier($curve, 1, $s) * 0.769231%}, #{bezier($curve, 2, $s) * 0.78125%}); }
  }
}

.logo {
  position: relative;
  aspect-ratio: 949 / 299;
  view-transition-name: site-logo;
}

.logo__glyph {
  position: absolute;
  top: 0;
  height: 100%;
  background-image: url('/assets/images/logo/sinth-letters.webp');
  background-repeat: no-repeat;
  transform-origin: 50% 97%;
  animation: wake 0.95s var(--spring) backwards, hop 0.55s ease-in-out;
}

.logo__glyph--s { animation-delay: 0.16s, $land + 0.06s; }
.logo__glyph--i { animation-name: wake, squash; animation-delay: 0.26s, $land - 0.03s; }
.logo__glyph--n { animation-delay: 0.35s, $land + 0.06s; }
.logo__glyph--th { animation-delay: 0.46s, $land + 0.13s; }
.logo__glyph--5 { animation: five 0.9s var(--spring) ($land + 0.16s) backwards; }

.logo__star, .logo__trail, .logo__spark, .logo__ring {
  position: absolute;
  left: 17.49%;
  top: 0;
  width: 13.7%;
  height: 42.8%;
  pointer-events: none;
}

.logo__star, .logo__trail { animation: flight $flight linear 0.1s backwards; }

.logo__star-img {
  display: block;
  width: 100%;
  height: 100%;
  background: url('/assets/images/logo/sinth-star.webp') 0 0 / 100% 100% no-repeat;
  animation: tumble $flight cubic-bezier(0.35, 0.1, 0.4, 1) 0.1s backwards, settle 0.75s var(--spring) $land;
}

.logo__trail { animation-delay: calc(0.1s + var(--step) * 0.012s); }

.logo__trail span {
  position: absolute;
  inset: 26%;
  border-radius: 50%;
  background: radial-gradient(closest-side, #e6d0ff, rgba(197, 139, 255, 0.55) 45%, transparent);
  opacity: 0;
  scale: calc(1.15 - var(--step) * 0.05);
  animation: trail $flight linear calc(0.1s + var(--step) * 0.012s);
}

.logo__ring::before {
  content: '';
  position: absolute;
  inset: 8% 0;
  border: 2px solid var(--accent-bright);
  border-radius: 50%;
  opacity: 0;
  animation: ring 0.85s cubic-bezier(0.1, 0.7, 0.3, 1) ($land - 0.02s);
}

.logo__spark { rotate: var(--angle); }

.logo__spark span {
  position: absolute;
  inset: 47% 40%;
  border-radius: 1rem;
  background: var(--accent-bright);
  opacity: 0;
  animation: spark 0.75s cubic-bezier(0.1, 0.7, 0.3, 1) ($land - 0.02s);
}

.logo__shine {
  position: absolute;
  inset: 0;
  overflow: hidden;
  pointer-events: none;
  mask: url('/assets/images/logo/sinth-letters.webp') 0 0 / 100% 100% no-repeat;

  span {
    position: absolute;
    inset: 0 auto 0 0;
    width: 34%;
    background: linear-gradient(100deg, transparent, rgba(255, 255, 255, 0.85) 50%, transparent);
    transform: translateX(-110%);
    animation: shine 1.1s cubic-bezier(0.45, 0, 0.3, 1) ($land + 0.42s);
  }
}

.logo--still span { animation: none; }
.logo--still .logo__ring::before { animation: none; }

@keyframes wake { from { opacity: 0; transform: translateY(46%) scale(0.86, 0.6); } 30% { opacity: 1; } }
@keyframes hop { 40% { transform: translateY(-11%) scaleY(1.035); } }
@keyframes squash { 22% { transform: scale(1.12, 0.82); } 55% { transform: scale(0.97, 1.05); } }
@keyframes five { from { opacity: 0; transform: translateY(-34%) rotate(14deg) scale(1.9); } 22% { opacity: 1; } }

@keyframes tumble {
  from { opacity: 0; transform: rotate(-720deg) scale(0.4); }
  14% { opacity: 1; }
  55% { transform: rotate(-250deg) scale(1.35); }
}

@keyframes settle { from { transform: translateY(14%) scale(1.22, 0.72); } }
@keyframes trail { 14% { opacity: 0; } 26%, 74% { opacity: 0.45; } 96% { opacity: 0; } }
@keyframes ring { from { opacity: 0.95; transform: scale(0.35); } to { opacity: 0; transform: scale(3.4); } }
@keyframes spark { from { opacity: 1; transform: translateX(0); } 60% { opacity: 1; } to { opacity: 0; transform: translateX(var(--reach)) scaleX(0.2); } }
@keyframes shine { to { transform: translateX(310%); } }

@media (prefers-reduced-motion: reduce) {
  .logo span, .logo__ring::before { animation: none; }
}
</style>
