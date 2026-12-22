import type { Directive } from 'vue'

interface Reveal { from?: 'below' | 'left' | 'right' | 'tilt'; delay?: number }

const CLEANUP_MS = 1300

export default defineNuxtPlugin((nuxtApp) => {
  let observer: IntersectionObserver | undefined

  function show(el: HTMLElement): void {
    observer?.unobserve(el)
    el.classList.add('reveal--in')
    setTimeout(() => el.classList.remove('reveal', 'reveal--in'), CLEANUP_MS + (Number.parseInt(el.style.getPropertyValue('--reveal-delay')) || 0))
  }

  const reveal: Directive<HTMLElement, Reveal | undefined> = {
    getSSRProps: () => ({}),
    mounted(el, { value }) {
      if (!('IntersectionObserver' in window) || matchMedia('(prefers-reduced-motion: reduce)').matches) return
      if (el.getBoundingClientRect().top < window.innerHeight) return
      observer ??= new IntersectionObserver((entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting || entry.boundingClientRect.top < 0) show(entry.target as HTMLElement)
        }
      }, { rootMargin: '0px 0px -10% 0px', threshold: 0.05 })
      el.dataset.reveal = value?.from ?? 'below'
      el.style.setProperty('--reveal-delay', `${value?.delay ?? 0}ms`)
      el.classList.add('reveal')
      observer.observe(el)
    },
    unmounted: el => observer?.unobserve(el)
  }

  nuxtApp.vueApp.directive('reveal', reveal)
})
