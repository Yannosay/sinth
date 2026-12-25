import { copyText } from "./clipboard";
import { encodeCode } from "./share";

const CLOSE_MS = 360;

async function copyBlock(button: HTMLButtonElement): Promise<void> {
  const copied = await copyText(button.closest("[data-code-block]")?.querySelector("code")?.textContent ?? "");
  button.dataset.state = copied ? "copied" : "failed";
  button.textContent = copied ? "Copied" : "Failed";
  setTimeout(() => { button.textContent = "Copy"; delete button.dataset.state; }, 1800);
}

async function toggleExample(button: HTMLButtonElement, removals: WeakMap<Element, number>): Promise<void> {
  const block = button.closest("[data-code-block]");
  if (!block) return;
  const existing = block.nextElementSibling;
  if (existing?.classList.contains("live-embed")) {
    const closing = existing.classList.toggle("live-embed--closing");
    button.textContent = closing ? "Try it" : "Close";
    clearTimeout(removals.get(existing));
    if (closing) removals.set(existing, window.setTimeout(() => existing.remove(), CLOSE_MS));
    return;
  }
  const frame = document.createElement("iframe");
  frame.className = "live-embed";
  frame.title = "Interactive example";
  frame.src = `/embed#code=${await encodeCode(block.querySelector("code")?.textContent ?? "")}`;
  block.after(frame);
  button.textContent = "Close";
}

export function codeBlocks(): () => void {
  const removals = new WeakMap<Element, number>();
  const onClick = (e: MouseEvent): void => {
    const button = (e.target as Element).closest<HTMLButtonElement>("[data-copy-code], [data-run-code]");
    if (!button) return;
    void (button.hasAttribute("data-copy-code") ? copyBlock(button) : toggleExample(button, removals));
  };
  document.addEventListener("click", onClick);
  return () => document.removeEventListener("click", onClick);
}

const OFFSET = 120;

export function trackHeadings(ids: string[], found: (id: string) => void): () => void {
  let frame = 0;
  const top = (id: string): number => document.getElementById(id)?.getBoundingClientRect().top ?? Infinity;
  const track = (): void => {
    frame = 0;
    const atEnd = scrollY > 0 && innerHeight + scrollY >= document.documentElement.scrollHeight - 2;
    found(ids.filter(id => top(id) <= (atEnd ? innerHeight : OFFSET)).at(-1) ?? ids[0] ?? "");
  };
  const queue = (): void => { frame ||= requestAnimationFrame(track); };
  track();
  addEventListener("scroll", queue, { passive: true });
  addEventListener("resize", queue, { passive: true });
  return () => {
    removeEventListener("scroll", queue);
    removeEventListener("resize", queue);
    cancelAnimationFrame(frame);
  };
}

let sidebarTop = 0;

export function keepScroll(sidebar: HTMLElement): () => void {
  sidebar.scrollTop = sidebarTop;
  const active = sidebar.querySelector<HTMLElement>("[aria-current]");
  if (active && sidebar.scrollHeight > sidebar.clientHeight) {
    const box = sidebar.getBoundingClientRect();
    const link = active.getBoundingClientRect();
    if (link.top < box.top || link.bottom > box.bottom) sidebar.scrollTop += link.top - box.top - box.height / 3;
  }
  const save = (): void => { sidebarTop = sidebar.scrollTop; };
  save();
  sidebar.addEventListener("scroll", save, { passive: true });
  return () => sidebar.removeEventListener("scroll", save);
}
