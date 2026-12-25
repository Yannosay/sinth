import * as https from "https";

function parseVersion(v: string): { nums: number[]; pre: string } {
  const [main, pre = ""] = v.replace(/^v/, "").split("-", 2);
  return { nums: main.split(".").map(n => Number(n) || 0), pre };
}

export function isNewer(latest: string, current: string): boolean {
  const a = parseVersion(latest);
  const b = parseVersion(current);
  for (let i = 0; i < 3; i++) {
    if ((a.nums[i] ?? 0) !== (b.nums[i] ?? 0)) return (a.nums[i] ?? 0) > (b.nums[i] ?? 0);
  }
  if (!a.pre && b.pre) return true;
  return false;
}

export function fetchLatest(timeoutMs: number, options: { background?: boolean } = {}): Promise<string | null> {
  return new Promise(resolve => {
    const req = https.get("https://registry.npmjs.org/@yannosay/sinth/latest", { timeout: timeoutMs, headers: { Accept: "application/json" } }, res => {
      if (res.statusCode !== 200) {
        res.resume();
        resolve(null);
        return;
      }
      let body = "";
      res.setEncoding("utf8");
      res.on("data", (chunk: string) => {
        body += chunk;
        if (body.length > 1_000_000) req.destroy();
      });
      res.on("end", () => {
        try {
          resolve((JSON.parse(body) as { version?: string }).version ?? null);
        } catch {
          resolve(null);
        }
      });
    });
    if (options.background) req.on("socket", socket => socket.unref());
    req.on("timeout", () => req.destroy());
    req.on("error", () => resolve(null));
  });
}
