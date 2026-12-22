/**
 * Live data for `functions/`: server-sent events with the standard Request and Response, so the same
 * route runs in `sinth dev`, on a self-hosted server and on Cloudflare. Imported as
 * `@yannosay/sinth/server`; the browser side is `live()` from `sinth:data`.
 */

export type Listener<T> = (data: T) => void;
export type Send = (data: unknown) => void;
type MaybePromise<T> = T | Promise<T>;

export interface StreamOptions<T> {
  /** Sent to each client when it connects, so a page that joins late starts with the current data. */
  initial?: T | (() => MaybePromise<T>);
}

export interface Channel<T> {
  readonly name: string;
  /** Number of current listeners. */
  readonly size: number;
  publish(data: T): void;
  subscribe(listener: Listener<T>): () => void;
  stream(request: Request, options?: StreamOptions<T>): Response;
}

export interface LiveOptions {
  /** Milliseconds between two reads (default 2000). */
  interval?: number;
}

const HEARTBEAT = 25_000;
const REGISTRY = Symbol.for("sinth.channels");
/** Clients that read slower than this many queued messages are disconnected and reconnect on their own. */
const MAX_QUEUED = 1024;

function registry(): Map<string, Channel<unknown>> {
  const g = globalThis as unknown as Record<symbol, Map<string, Channel<unknown>> | undefined>;
  return (g[REGISTRY] ??= new Map());
}

/**
 * Streams messages to one client. `start` receives `send` and an AbortSignal that fires when the
 * client leaves; a function it returns runs at the same moment.
 */
export function eventStream(request: Request, start: (send: Send, signal: AbortSignal) => MaybePromise<void | (() => void)>): Response {
  const encoder = new TextEncoder();
  const abort = new AbortController();
  let cleanup: (() => void) | void;
  let heartbeat: ReturnType<typeof setInterval> | undefined;
  let stop: (cancelled?: boolean) => void = () => abort.abort();
  const onAbort = (): void => stop();
  const body = new ReadableStream<Uint8Array>({
    async start(controller) {
      let open = true;
      const write = (text: string): void => {
        if (!open) return;
        if ((controller.desiredSize ?? 0) < -MAX_QUEUED) return stop();
        controller.enqueue(encoder.encode(text));
      };
      stop = (cancelled = false) => {
        if (!open) return;
        open = false;
        clearInterval(heartbeat);
        request.signal.removeEventListener("abort", onAbort);
        abort.abort();
        try {
          cleanup?.();
        } finally {
          if (!cancelled) controller.close();
        }
      };
      if (request.signal.aborted) return stop();
      request.signal.addEventListener("abort", onAbort);
      heartbeat = setInterval(() => write(": ping\n\n"), HEARTBEAT);
      write("retry: 2000\n\n");
      try {
        cleanup = await start(data => write(`data: ${JSON.stringify(data ?? null)}\n\n`), abort.signal);
        if (!open) cleanup?.();
      } catch (err) {
        console.error(err);
        stop();
      }
    },
    cancel() {
      stop(true);
    },
  });
  return new Response(body, {
    headers: { "Content-Type": "text/event-stream; charset=utf-8", "Cache-Control": "no-cache, no-transform", "X-Accel-Buffering": "no" },
  });
}

/**
 * A named channel shared by every route of the running server. `publish()` reaches all connected
 * pages. Channels live in the memory of one process: with several instances, publish through a
 * shared service (Redis, Postgres NOTIFY) or use `live()`.
 */
export function channel<T = unknown>(name: string): Channel<T> {
  const known = registry().get(name);
  if (known) return known as Channel<T>;
  const listeners = new Set<Listener<T>>();
  const created: Channel<T> = {
    name,
    get size() {
      return listeners.size;
    },
    publish(data) {
      for (const listener of [...listeners]) {
        try {
          listener(data);
        } catch (err) {
          console.error(err);
        }
      }
    },
    subscribe(listener) {
      const own: Listener<T> = data => listener(data);
      listeners.add(own);
      return () => void listeners.delete(own);
    },
    stream(request, options = {}) {
      return eventStream(request, async send => {
        // Messages published while the initial value loads are sent after it, in order.
        let queue: T[] | null = [];
        const unsubscribe = created.subscribe(data => (queue ? queue.push(data) : send(data)));
        try {
          if (options.initial !== undefined) send(await (typeof options.initial === "function" ? (options.initial as () => MaybePromise<T>)() : options.initial));
        } catch (err) {
          unsubscribe();
          throw err;
        }
        for (const data of queue) send(data);
        queue = null;
        return unsubscribe;
      });
    },
  };
  registry().set(name, created as Channel<unknown>);
  return created;
}

/** Runs `read` on an interval and sends its result whenever it changed. Needs no shared memory, so it works with any number of instances. */
export function live<T>(request: Request, read: () => MaybePromise<T>, options: LiveOptions = {}): Response {
  const interval = Math.max(100, options.interval ?? 2000);
  return eventStream(request, (send, signal) => {
    let last: string | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const tick = async (): Promise<void> => {
      try {
        const data = await read();
        const text = JSON.stringify(data ?? null);
        if (text !== last && !signal.aborted) {
          last = text;
          send(data);
        }
      } catch (err) {
        console.error(err);
      }
      if (!signal.aborted) timer = setTimeout(() => void tick(), interval);
    };
    void tick();
    return () => clearTimeout(timer);
  });
}
