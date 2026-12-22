/**
 * Sign-in state for `functions/`: an encrypted cookie and a check against cross-site requests.
 * Uses only Web Crypto, so it runs on Node.js and on Cloudflare. Imported as `@yannosay/sinth/server`.
 */

export interface SessionOptions {
  /** Cookie name (default "session"). Over HTTPS it gets the `__Host-` prefix. */
  name?: string;
  /** Seconds until the session ends (default 7 days). */
  maxAge?: number;
  /** "Lax" (default) keeps visitors signed in when they follow a link to the site. */
  sameSite?: "Lax" | "Strict";
}

export interface Session<T> {
  /** The stored data, or null when there is no valid session. */
  read(): Promise<T | null>;
  /** A `Set-Cookie` value that stores `data` and starts the time limit again. */
  save(data: T): Promise<string>;
  /** A `Set-Cookie` value that signs the visitor out. */
  clear(): string;
}

const MIN_SECRET = 32;
const MAX_COOKIE = 4096;
const IV_BYTES = 12;
const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);
const encoder = new TextEncoder();

function toBase64Url(bytes: Uint8Array): string {
  let text = "";
  for (const byte of bytes) text += String.fromCharCode(byte);
  return btoa(text).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64Url(text: string): Uint8Array<ArrayBuffer> {
  const binary = atob(text.replace(/-/g, "+").replace(/_/g, "/"));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

async function keyFor(secret: string): Promise<CryptoKey> {
  const material = await crypto.subtle.importKey("raw", encoder.encode(secret), "HKDF", false, ["deriveKey"]);
  return crypto.subtle.deriveKey({ name: "HKDF", hash: "SHA-256", salt: new Uint8Array(32), info: encoder.encode("sinth-session-v1") }, material, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}

function isLocal(hostname: string): boolean {
  return hostname === "localhost" || hostname.endsWith(".localhost") || hostname === "127.0.0.1" || hostname === "[::1]";
}

function cookieValue(request: Request, name: string): string | undefined {
  for (const part of (request.headers.get("cookie") ?? "").split(";")) {
    const at = part.indexOf("=");
    if (at > 0 && part.slice(0, at).trim() === name) return part.slice(at + 1).trim();
  }
  return undefined;
}

/**
 * A session kept in an encrypted, HttpOnly cookie. `secret` needs at least 32 characters. Pass
 * several to replace one: the first encrypts, and all of them can still read.
 */
export function cookieSession<T = Record<string, unknown>>(request: Request, secret: string | string[], options: SessionOptions = {}): Session<T> {
  const secrets = Array.isArray(secret) ? secret : [secret];
  if (!secrets.length || secrets.some(s => typeof s !== "string" || s.length < MIN_SECRET)) {
    throw new Error(`cookieSession() needs a secret with at least ${MIN_SECRET} characters. Create one with: node -p "crypto.randomBytes(32).toString('hex')"`);
  }
  const maxAge = Math.floor(options.maxAge ?? 7 * 24 * 60 * 60);
  if (!(maxAge > 0)) throw new Error("cookieSession(): maxAge must be a positive number of seconds");
  if (options.name !== undefined && !/^[\w-]+$/.test(options.name)) throw new Error("cookieSession(): name may only contain letters, digits, - and _");
  const secure = !isLocal(new URL(request.url).hostname);
  const name = `${secure ? "__Host-" : ""}${options.name ?? "session"}`;
  const additionalData = encoder.encode(name);
  const attributes = `Path=/; HttpOnly; SameSite=${options.sameSite === "Strict" ? "Strict" : "Lax"}${secure ? "; Secure" : ""}`;

  return {
    async read() {
      const value = cookieValue(request, name);
      if (!value) return null;
      let bytes: Uint8Array<ArrayBuffer>;
      try {
        bytes = fromBase64Url(value);
      } catch {
        return null;
      }
      if (bytes.length <= IV_BYTES) return null;
      for (const candidate of secrets) {
        try {
          const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: bytes.slice(0, IV_BYTES), additionalData }, await keyFor(candidate), bytes.slice(IV_BYTES));
          const { data, expires } = JSON.parse(new TextDecoder().decode(plain)) as { data: T; expires: number };
          return expires > Date.now() ? data : null;
        } catch {
          continue;
        }
      }
      return null;
    },
    async save(data) {
      const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES));
      const plain = encoder.encode(JSON.stringify({ data, expires: Date.now() + maxAge * 1000 }));
      const sealed = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData }, await keyFor(secrets[0]), plain));
      const bytes = new Uint8Array(iv.length + sealed.length);
      bytes.set(iv);
      bytes.set(sealed, iv.length);
      const cookie = `${name}=${toBase64Url(bytes)}; Max-Age=${maxAge}; ${attributes}`;
      if (cookie.length > MAX_COOKIE) throw new Error("The session is too large for a cookie (4 KB). Store an id in it and keep the data in a database");
      return cookie;
    },
    clear: () => `${name}=; Max-Age=0; ${attributes}`,
  };
}

/**
 * False when another website made the visitor's browser send this request. Requests that cannot
 * change anything (GET, HEAD, OPTIONS) and requests from outside a browser are allowed.
 */
export function sameOrigin(request: Request): boolean {
  if (SAFE_METHODS.has(request.method)) return true;
  const site = request.headers.get("sec-fetch-site");
  if (site) return site === "same-origin" || site === "none";
  const origin = request.headers.get("origin");
  if (origin === null) return true;
  try {
    return new URL(origin).host === new URL(request.url).host;
  } catch {
    return false;
  }
}
