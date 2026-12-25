/**
 * Client-side navigation for multi-page Sinth sites.
 *
 * Same-origin links are fetched and swapped in place instead of triggering a full page load:
 * the head is reconciled (title, meta, stylesheets), the prerendered body is shown at once and
 * the next page's module boots on top of it. Anything unexpected falls back to a normal load.
 */

interface RouterGlobal {
  __sinth_router__?: boolean;
  __sinth_app__?: { dispose(keepState?: boolean): void };
  __sinth_shown__?: () => void;
}

interface HistoryState {
  sinth: true;
  scroll: number;
}

const ENTRY_ATTR = "data-sinth-entry";
const RELOAD_ATTR = "data-reload";
const PREFETCH_DELAY = 65;
const PRIVATE_LIFETIME = 10_000;

const EASE = "cubic-bezier(0.2, 0.8, 0.2, 1)";
const PAGE_MOTION: Record<string, Keyframe> = {
  move: { opacity: 0, transform: "translateY(10px)", filter: "blur(6px)" },
  blur: { opacity: 0, filter: "blur(8px)" },
  fade: { opacity: 0 },
};
const LEAVE_TIME = 110;
const ENTER_TIME = 280;

interface Entered {
  part: Element;
  animation?: Animation;
}

let motion: { leave(): Promise<void>; stay(): void; enter(before?: Entered): Entered } | undefined;

function movingPart(): Element {
  return document.querySelector("[data-transition]") ?? document.querySelector("main") ?? document.body;
}

function movesPages(): boolean {
  return !document.hidden && typeof Element.prototype.animate === "function" && !matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export function animatePages(name: string): void {
  const from = PAGE_MOTION[name];
  let leaving: Animation | undefined;
  motion = {
    async leave() {
      if (!movesPages()) return;
      const { transform: _moved, ...hidden } = from;
      const animation = leaving = movingPart().animate([{}, hidden], { duration: LEAVE_TIME, easing: "ease-in", fill: "forwards" });
      await Promise.race([animation.finished.catch(() => undefined), new Promise(resolve => setTimeout(resolve, LEAVE_TIME + 40))]);
    },
    stay() {
      const animation = leaving;
      leaving = undefined;
      if (!animation) return;
      animation.onfinish = () => animation.cancel();
      animation.reverse();
    },
    enter(before) {
      leaving?.cancel();
      leaving = undefined;
      const part = movingPart();
      if (part === before?.part) return before;
      const passed = before ? before.animation?.currentTime ?? 0 : 0;
      if (!movesPages() || Number(passed) >= ENTER_TIME || before && !before.animation) return { part };
      const animation = part.animate([from, {}], { duration: ENTER_TIME, easing: EASE });
      if (passed) animation.currentTime = passed;
      return { part, animation };
    },
  };
}

const g = globalThis as unknown as RouterGlobal;
const cache = new Map<string, Promise<Response | null>>();
const executed = new Set<string>();
let token = 0;
let shown = "";

function pageKey(url: URL): string {
  return url.origin + url.pathname + url.search;
}

function eligible(a: HTMLAnchorElement, e?: MouseEvent): URL | null {
  if (e && (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey)) return null;
  if (!a.href || a.hasAttribute("download") || a.hasAttribute(RELOAD_ATTR)) return null;
  if (a.target && a.target !== "_self") return null;
  if ((a.getAttribute("rel") ?? "").split(/\s+/).includes("external")) return null;
  const url = new URL(a.href, location.href);
  if (url.origin !== location.origin) return null;
  const last = url.pathname.slice(url.pathname.lastIndexOf("/") + 1);
  if (/\.[a-z0-9]+$/i.test(last) && !/\.html?$/i.test(last)) return null;
  if (pageKey(url) === shown && url.hash) return null;
  return url;
}

function load(url: URL): Promise<Response | null> {
  const key = pageKey(url);
  let pending = cache.get(key);
  if (!pending) {
    pending = fetch(key, { headers: { Accept: "text/html" }, credentials: "same-origin" })
      .then(res => (res.headers.get("content-type") ?? "").includes("text/html") ? res : null)
      .catch(() => null);
    cache.set(key, pending);
    pending.then(res => {
      if (!res || !res.ok) cache.delete(key);
      else if (isPrivate(res)) setTimeout(() => cache.delete(key), PRIVATE_LIFETIME);
    });
  }
  return pending.then(res => res?.clone() ?? null);
}

/** Pages made for one visitor are fetched again for each visit; a prefetched one is kept for a moment. */
function isPrivate(res: Response): boolean {
  return /\bno-store\b/i.test(res.headers.get("cache-control") ?? "");
}

function headKey(node: Element): string | null {
  switch (node.tagName) {
    case "TITLE": return null;
    case "META": return "meta:" + (node.getAttribute("name") ?? node.getAttribute("property") ?? node.getAttribute("http-equiv") ?? node.getAttribute("charset") ?? "");
    case "LINK": return "link:" + node.getAttribute("rel") + ":" + node.getAttribute("href");
    case "SCRIPT": return node.id ? "script#" + node.id : "script:" + (node.getAttribute("src") ?? node.textContent);
    case "STYLE": return "style:" + (node.id || node.textContent);
    case "BASE": return "base";
    default: return null;
  }
}

interface NextHead {
  ready: Promise<unknown>;
  apply(): void;
  discard(): void;
}

function settled(link: HTMLLinkElement): Promise<unknown> {
  return new Promise(resolve => { link.onload = link.onerror = resolve; });
}

/** Loads what the next page needs without touching the shown one: its stylesheets stay switched off until `apply`. */
function prepareHead(next: Document, entry: string | null): NextHead {
  const current = new Map<string, Element>();
  for (const node of Array.from(document.head.children)) {
    const key = headKey(node);
    if (key) current.set(key, node);
  }
  const loading: Promise<unknown>[] = [];
  const early: Element[] = [];
  const steps: (() => void)[] = [];
  const keep = new Set<Element>();
  const add = (link: HTMLLinkElement): void => {
    early.push(link);
    loading.push(settled(link));
    document.head.appendChild(link);
  };
  const preloads = document.createElement("link").relList?.supports?.("modulepreload") ?? false;
  for (const node of Array.from(next.head.children)) {
    const key = headKey(node);
    if (!key) continue;
    const existing = current.get(key);
    if (existing && (node.tagName !== "SCRIPT" || !node.id) && existing.outerHTML === node.outerHTML) {
      keep.add(existing);
      continue;
    }
    if (node.tagName === "SCRIPT" && (node as HTMLScriptElement).type === "module" && node.hasAttribute(ENTRY_ATTR)) continue;
    const clone = node.tagName === "SCRIPT" ? recreateScript(node as HTMLScriptElement) : document.importNode(node, true);
    keep.add(clone);
    if (clone instanceof HTMLLinkElement && clone.rel === "stylesheet") {
      const media = clone.getAttribute("media");
      clone.media = "not all";
      add(clone);
      steps.push(() => {
        if (media === null) clone.removeAttribute("media");
        else clone.media = media;
      });
    } else if (clone instanceof HTMLLinkElement && clone.rel === "modulepreload" && preloads) add(clone);
    else steps.push(() => document.head.appendChild(clone));
  }
  if (entry && preloads) {
    const link = document.createElement("link");
    link.rel = "modulepreload";
    link.href = entry;
    add(link);
    steps.push(() => link.remove());
  }
  return {
    ready: Promise.all(loading),
    apply() {
      document.title = next.title;
      for (const step of steps) step();
      for (const node of current.values()) {
        if (keep.has(node) || (node.tagName === "STYLE" && node.id.startsWith("sinth-"))) continue;
        if (node.tagName === "SCRIPT" && (node as HTMLScriptElement).src.includes("/__sinth/")) continue;
        node.remove();
      }
    },
    discard() {
      for (const node of early) node.remove();
    },
  };
}

function recreateScript(source: HTMLScriptElement): HTMLScriptElement {
  const script = document.createElement("script");
  for (const { name, value } of Array.from(source.attributes)) script.setAttribute(name, value);
  script.textContent = source.textContent;
  return script;
}

function entryOf(doc: Document): string | null {
  const script = doc.querySelector<HTMLScriptElement>(`script[type="module"][${ENTRY_ATTR}]`);
  return script ? new URL(script.getAttribute("src") ?? "", location.href).href : null;
}

function scrollTo(url: URL, restore?: number): void {
  if (restore !== undefined) {
    window.scrollTo({ left: 0, top: restore, behavior: "instant" });
    return;
  }
  let target: HTMLElement | null = null;
  if (url.hash) {
    try {
      target = document.getElementById(decodeURIComponent(url.hash.slice(1)));
    } catch {
      target = document.getElementById(url.hash.slice(1));
    }
  }
  if (target) target.scrollIntoView({ behavior: "instant" });
  else window.scrollTo({ left: 0, top: 0, behavior: "instant" });
}

function saveScroll(): void {
  history.replaceState({ ...(history.state as object | null), sinth: true, scroll: window.scrollY }, "");
}

async function navigate(url: URL, mode: "push" | "replace" | "pop", restore?: number): Promise<void> {
  const id = ++token;
  motion?.stay();
  const res = await load(url);
  if (res && isPrivate(res)) cache.delete(pageKey(url));
  if (id !== token) return;
  if (!res) {
    location.href = url.href;
    return;
  }
  // Follow server redirects (e.g. /about/ -> /about) so the address bar shows the final URL.
  if (res.redirected && res.url) {
    const final = new URL(res.url);
    if (final.origin === location.origin) {
      final.hash = url.hash;
      url = final;
    }
  }
  const doc = new DOMParser().parseFromString(await res.text(), "text/html");
  if (id !== token) return;
  const generator = doc.querySelector('meta[name="generator"]')?.getAttribute("content") ?? "";
  if (!generator.startsWith("Sinth") || doc.documentElement.hasAttribute(RELOAD_ATTR)) {
    location.href = url.href;
    return;
  }
  const page = entryOf(doc);
  const entry = page && executed.has(page) ? `${page}${page.includes("?") ? "&" : "?"}v=${id}` : page;
  const head = prepareHead(doc, entry);
  await head.ready;
  if (id === token) await motion?.leave();
  if (id !== token) {
    head.discard();
    return;
  }
  if (mode === "push") {
    saveScroll();
    history.pushState({ sinth: true, scroll: 0 } satisfies HistoryState, "", url.href);
  }
  else if (mode === "replace") history.replaceState({ sinth: true, scroll: 0 } satisfies HistoryState, "", url.href);
  else if (res.redirected) history.replaceState(history.state, "", url.href);
  g.__sinth_app__?.dispose(false);
  g.__sinth_app__ = undefined;
  head.apply();
  document.documentElement.lang = doc.documentElement.lang;
  document.documentElement.className = doc.documentElement.className;
  document.body.className = doc.body.className;
  document.body.replaceChildren(...Array.from(doc.body.childNodes).map(n => document.importNode(n, true)));
  shown = pageKey(url);
  scrollTo(url, restore);
  let entered = motion?.enter();
  g.__sinth_shown__ = () => {
    if (id === token && entered) entered = motion?.enter(entered);
  };
  if (page && entry) {
    executed.add(page);
    try {
      await import(/* @vite-ignore */ entry);
    } catch {
      location.href = url.href;
      return;
    }
    if (id !== token) return;
  }
  window.dispatchEvent(new CustomEvent("sinth:navigate", { detail: { url: url.href } }));
}

function start(): void {
  if (g.__sinth_router__ || typeof history === "undefined" || !window.fetch || !window.DOMParser) return;
  g.__sinth_router__ = true;
  shown = pageKey(new URL(location.href));
  const first = entryOf(document);
  if (first) executed.add(first);
  history.scrollRestoration = "manual";
  history.replaceState({ ...(history.state as object | null), sinth: true, scroll: window.scrollY }, "");

  document.addEventListener("click", e => {
    const a = (e.target as Element | null)?.closest?.("a");
    if (!(a instanceof HTMLAnchorElement)) return;
    const url = eligible(a, e);
    if (!url) return;
    e.preventDefault();
    void navigate(url, a.hasAttribute("data-replace") ? "replace" : "push");
  });

  let timer: ReturnType<typeof setTimeout> | undefined;
  const prefetch = (e: Event): void => {
    const a = (e.target as Element | null)?.closest?.("a");
    if (!(a instanceof HTMLAnchorElement)) return;
    clearTimeout(timer);
    timer = setTimeout(() => {
      const url = eligible(a);
      if (url && pageKey(url) !== shown) void load(url);
    }, PREFETCH_DELAY);
  };
  document.addEventListener("pointerover", prefetch, { passive: true });
  document.addEventListener("focusin", prefetch, { passive: true });
  document.addEventListener("touchstart", prefetch, { passive: true });

  window.addEventListener("popstate", e => {
    const url = new URL(location.href);
    if (pageKey(url) === shown) {
      token++;
      motion?.stay();
      return;
    }
    void navigate(url, "pop", (e.state as HistoryState | null)?.scroll ?? 0);
  });
  window.addEventListener("pagehide", saveScroll);
}

start();
