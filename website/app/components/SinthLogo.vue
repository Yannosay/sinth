<template>
  <div :key="plays" class="logo" :class="{ 'logo--still': still }" role="img" aria-label="Sinth 5" @click="replay">
    <span v-for="g in glyphs" :key="g.id" :class="['logo__glyph', `logo__glyph--${g.id}`]" :style="g.style" />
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
$land: 0.95s;

.logo {
  position: relative;
  aspect-ratio: 949 / 299;
  view-transition-name: site-logo;
}

.logo--still :is(.logo__glyph, .logo__star, .logo__star-img) { animation: none; }

.logo__glyph {
  position: absolute;
  top: 0;
  height: 100%;
  background-image: url('/assets/images/logo/sinth-letters.webp');
  background-repeat: no-repeat;
  transform-origin: 50% 97%;
  animation: rise 0.5s cubic-bezier(0.2, 0.9, 0.3, 1) backwards, hop 0.42s ease-in-out;
}

.logo__glyph--s { animation-delay: 0s, $land + 0.07s; }
.logo__glyph--i { animation-name: rise, squash; animation-delay: 0.06s, $land - 0.02s; }
.logo__glyph--n { animation-delay: 0.12s, $land + 0.07s; }
.logo__glyph--th { animation-delay: 0.18s, $land + 0.15s; }
.logo__glyph--5 { animation: five 0.6s cubic-bezier(0.3, 1.5, 0.5, 1) ($land + 0.28s) backwards; }

.logo__star {
  position: absolute;
  left: 17.49%;
  top: 0;
  width: 13.7%;
  height: 42.8%;
  animation: star-x $land - 0.45s cubic-bezier(0.3, 0.6, 0.6, 1) 0.45s backwards;
}

.logo__star-img {
  display: block;
  width: 100%;
  height: 100%;
  background: url('/assets/images/logo/sinth-star.webp') 0 0 / 100% 100% no-repeat;
  animation: star-y $land - 0.45s cubic-bezier(0.5, 0, 0.9, 0.6) 0.45s backwards, star-settle 0.5s ease-out $land;
}

@keyframes rise { from { opacity: 0; transform: translateY(35%); } }
@keyframes hop { 40% { transform: translateY(-9%) scaleY(1.03); } }
@keyframes squash { 25% { transform: scale(1.08, 0.88); } 60% { transform: scale(0.98, 1.03); } }
@keyframes five { from { opacity: 0; transform: translateY(45%) rotate(-18deg) scale(0.5); } 40% { opacity: 1; } }
@keyframes star-x { from { transform: translateX(420%); } }
@keyframes star-y { from { opacity: 0; transform: translateY(-190%) rotate(400deg) scale(0.5); } 30% { opacity: 1; } }
@keyframes star-settle { 25% { transform: translateY(9%) rotate(-10deg) scale(1.06, 0.94); } 60% { transform: translateY(-5%) rotate(5deg); } }

@media (prefers-reduced-motion: reduce) {
  .logo__glyph, .logo__star, .logo__star-img { animation: none; }
}
</style>
