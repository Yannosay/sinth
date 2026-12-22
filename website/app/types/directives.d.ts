import type { Directive } from 'vue'

declare module 'vue' {
  interface GlobalDirectives {
    vReveal: Directive<HTMLElement, { from?: 'below' | 'left' | 'right' | 'tilt'; delay?: number } | undefined>
  }
}
