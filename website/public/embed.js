(() => {
  if (customElements.get("sinth-embed")) return;
  const ORIGIN = new URL(document.currentScript?.src || "https://sinth.yannosay.com").origin;
  const OPTIONS = ["view", "theme", "look", "accent", "title", "tabs", "size", "bar", "readonly"];

  const dedent = text => {
    const lines = text.replace(/\r\n?/g, "\n").replace(/^\s*\n/, "").trimEnd().split("\n");
    const indent = Math.min(...lines.filter(line => line.trim()).map(line => line.match(/^ */)[0].length));
    return Number.isFinite(indent) ? lines.map(line => line.slice(indent)).join("\n") : "";
  };

  class SinthEmbed extends HTMLElement {
    static observedAttributes = [...OPTIONS, "code", "src", "height", "label"];

    #frame;
    #ready = false;
    #code;
    #load = 0;
    #queued = false;
    #onMessage = event => {
      if (event.origin !== ORIGIN || event.source !== this.#frame?.contentWindow || event.data?.source !== "sinth-embed") return;
      const { type, code, ok, error } = event.data;
      if (type === "ready") {
        this.#ready = true;
        this.#send();
      } else if (type === "change") {
        this.#code = code;
        this.dispatchEvent(new CustomEvent("sinth-change", { bubbles: true, detail: { code } }));
      } else if (type === "compile") {
        this.dispatchEvent(new CustomEvent("sinth-compile", { bubbles: true, detail: { ok, error } }));
      }
    };

    get code() { return this.#code ?? ""; }
    set code(value) {
      this.#load++;
      this.#code = String(value);
      this.#send();
    }

    connectedCallback() {
      const root = this.shadowRoot ?? this.attachShadow({ mode: "open" });
      const style = document.createElement("style");
      style.textContent = ":host{display:block;height:420px;border-radius:10px;overflow:hidden}:host([hidden]){display:none}iframe{display:block;width:100%;height:100%;border:0}";
      this.#ready = false;
      this.#frame = document.createElement("iframe");
      this.#frame.src = `${ORIGIN}/embed#host`;
      this.#frame.loading = "lazy";
      this.#frame.title = this.getAttribute("label") || "Sinth example";
      this.#frame.allow = "clipboard-write";
      root.replaceChildren(style, this.#frame);
      addEventListener("message", this.#onMessage);
      this.#resize();
      if (this.#code === undefined) {
        if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", () => this.#read(), { once: true });
        else this.#read();
      }
    }

    disconnectedCallback() {
      removeEventListener("message", this.#onMessage);
      this.#ready = false;
    }

    attributeChangedCallback(name) {
      if (!this.#frame) return;
      if (name === "height") this.#resize();
      else if (name === "label") this.#frame.title = this.getAttribute("label") || "Sinth example";
      else if (name === "code" || name === "src") this.#read();
      else if (!this.#queued) {
        this.#queued = true;
        queueMicrotask(() => { this.#queued = false; this.#send(); });
      }
    }

    #resize() {
      const height = this.getAttribute("height");
      this.style.height = height && /^\d+$/.test(height) ? `${height}px` : height ?? "";
    }

    async #read() {
      if (this.#code !== undefined && !this.hasAttribute("code") && !this.hasAttribute("src")) return;
      const load = ++this.#load;
      const src = this.getAttribute("src");
      let code = this.getAttribute("code") ?? dedent((this.querySelector("script[type='text/sinth']") ?? this).textContent);
      if (src) {
        try {
          const response = await fetch(new URL(src, document.baseURI));
          if (!response.ok) throw new Error(`${response.status} ${response.statusText}`);
          code = await response.text();
        } catch (error) {
          code = `-- ${src} could not be loaded: ${error.message}`;
        }
        if (load !== this.#load) return;
      }
      this.#code = code;
      this.#send();
    }

    #send() {
      if (!this.#ready || this.#code === undefined) return;
      const options = Object.fromEntries(OPTIONS.filter(name => this.hasAttribute(name)).map(name => [name, this.getAttribute(name)]));
      this.#frame.contentWindow.postMessage({ type: "sinth-embed", options, code: this.#code }, ORIGIN);
    }
  }

  customElements.define("sinth-embed", SinthEmbed);
})();
