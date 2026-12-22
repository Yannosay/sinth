const ROUTES = /^\/(docs(\/|$)|playground$)/

export default defineNuxtPlugin(() => {
  document.addEventListener('click', (event) => {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
    const link = (event.target as Element | null)?.closest?.('.prose a[href]')
    if (!(link instanceof HTMLAnchorElement) || link.target === '_blank' || link.origin !== location.origin) return
    if (link.pathname === location.pathname || !ROUTES.test(link.pathname)) return
    event.preventDefault()
    void navigateTo(link.pathname + link.search + link.hash)
  })
})
