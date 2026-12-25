import * as fs from "fs";

export interface FetchedFile {
  type: string;
  body: string;
  error?: string;
  hint?: string;
}

const LIMIT = 10 * 1024 * 1024;
const ATTEMPTS = 3;
const [address, output] = process.argv.slice(2);

const allowed = (url: URL): boolean => url.protocol === "https:" || (url.protocol === "http:" && /^(localhost|127\.0\.0\.1|\[::1\])$/.test(url.hostname));

async function once(): Promise<FetchedFile & { again?: boolean }> {
  let url = new URL(address);
  for (let hops = 0; hops < 6; hops++) {
    if (!allowed(url)) return { type: "", body: "", error: `it leads to ${url.protocol}//${url.host}, which is not https` };
    const res = await fetch(url, { redirect: "manual", signal: AbortSignal.timeout(30_000), headers: { accept: "application/json, text/plain;q=0.9, */*;q=0.8", "user-agent": "sinth" } });
    const next = res.status >= 300 && res.status < 400 ? res.headers.get("location") : null;
    if (next) {
      url = new URL(next, url);
      continue;
    }
    if (!res.ok) return { type: "", body: "", error: `the server answered with status ${res.status}`, again: res.status === 429 || res.status >= 500 };
    const parts: Uint8Array[] = [];
    let size = 0;
    for await (const part of res.body as unknown as AsyncIterable<Uint8Array>) {
      size += part.byteLength;
      if (size > LIMIT) return { type: "", body: "", error: "the answer is larger than 10 MB", hint: "Everything imported becomes part of the page. Load large data with query(...) from sinth:data" };
      parts.push(part);
    }
    return { type: res.headers.get("content-type") ?? "", body: Buffer.concat(parts).toString("base64") };
  }
  return { type: "", body: "", error: "it redirects too often" };
}

async function main(): Promise<void> {
  let result: FetchedFile & { again?: boolean } = { type: "", body: "" };
  for (let attempt = 1; attempt <= ATTEMPTS; attempt++) {
    try {
      result = await once();
    } catch (err) {
      const cause = (err as { cause?: { code?: string; message?: string } }).cause;
      result = { type: "", body: "", error: (err as Error).name === "TimeoutError" ? "it did not answer within 30 seconds" : `it could not be reached (${cause?.code ?? cause?.message ?? (err as Error).message})`, again: true };
    }
    if (!result.again || attempt === ATTEMPTS) break;
    await new Promise(resolve => setTimeout(resolve, 400 * attempt));
  }
  fs.writeFileSync(output, JSON.stringify(result));
}

void main();
