import type { CompileResponse } from "./compiler.worker";
import { bodyOf, type PreviewPayload } from "./preview";

export interface Compiled {
  ok: boolean;
  error: string;
  warnings: string[];
  output: Record<"html" | "js" | "css", string>;
  preview: PreviewPayload | null;
}

export interface Compiler {
  compile(source: string, look: string): Promise<Compiled | null>;
  stop(): void;
}

type Started = { ready: true; version: string; runtime: string };

const failed = (error: string): Compiled => ({ ok: false, error, warnings: [], output: { html: "", js: "", css: "" }, preview: null });

function result(data: CompileResponse, runtime: string): Compiled {
  if (!data.ok) return failed(data.error);
  const { modules, entry, css, html, externalScripts, externalStyles, warnings } = data;
  return {
    ok: true, error: "", warnings,
    output: { html, js: modules.find(m => m.id === entry)?.js ?? "", css },
    preview: { type: "run", runtime, modules, entry, css, body: bodyOf(html), externalScripts, externalStyles },
  };
}

/** Starts the Sinth compiler in a worker. A compile that a newer one overtakes gives null. */
export function startCompiler(started: (version: string) => void, broke: (message: string) => void): Compiler {
  const worker = new Worker(new URL("./compiler.worker.ts", import.meta.url));
  let latest = 0;
  let runtime = "";
  let broken = "";
  let waiting: ((compiled: Compiled | null) => void) | null = null;
  const settle = (compiled: Compiled | null): void => {
    waiting?.(compiled);
    waiting = null;
  };
  worker.onmessage = (event: MessageEvent<Started | CompileResponse>) => {
    const { data } = event;
    if ("ready" in data) {
      runtime = data.runtime;
      started(data.version);
    } else if (data.id === latest) settle(result(data, runtime));
  };
  worker.onerror = event => {
    broken = `The compiler could not start. ${event.message || "Check your connection and reload the page."}`;
    settle(failed(broken));
    broke(broken);
  };
  return {
    compile(source, look) {
      settle(null);
      if (broken) return Promise.resolve(failed(broken));
      worker.postMessage({ id: ++latest, source, look });
      return new Promise(resolve => { waiting = resolve; });
    },
    stop() {
      settle(null);
      worker.terminate();
    },
  };
}
