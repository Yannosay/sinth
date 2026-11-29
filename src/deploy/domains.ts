import { SinthError } from "../compiler/diagnostics";
import { c, log } from "../cli/ui";
import { runNpxCapture } from "./cloudflare";

const API = "https://api.cloudflare.com/client/v4";
const WRANGLER = "wrangler@4";

interface CfResponse<T> {
  success: boolean;
  result: T;
  errors?: { code: number; message: string }[];
}

class CfError extends Error {
  constructor(message: string, readonly status: number, readonly code?: number) {
    super(message);
  }
}

/**
 * The API token for domain setup: CLOUDFLARE_API_TOKEN when set (CI), otherwise the token of the
 * current `wrangler login`, read through Wrangler itself. It is only kept in memory.
 */
async function apiToken(cwd: string, env: NodeJS.ProcessEnv): Promise<string> {
  if (env.CLOUDFLARE_API_TOKEN) return env.CLOUDFLARE_API_TOKEN;
  const { code, stdout } = await runNpxCapture(WRANGLER, ["auth", "token", "--json"], cwd, env);
  const start = stdout.indexOf("{");
  if (code === 0 && start !== -1) {
    try {
      const parsed = JSON.parse(stdout.slice(start)) as { token?: string };
      if (parsed.token) return parsed.token;
    } catch {
      // fall through to the error below
    }
  }
  throw new SinthError("E1107", "Could not get Cloudflare credentials to set up custom domains", undefined, `Run: npx ${WRANGLER} login, or set CLOUDFLARE_API_TOKEN (permissions: Cloudflare Pages Edit, Zone DNS Edit)`);
}

async function api<T>(token: string, method: string, url: string, body?: unknown): Promise<T> {
  const res = await fetch(API + url, {
    method,
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  let data: CfResponse<T>;
  try {
    data = (await res.json()) as CfResponse<T>;
  } catch {
    throw new CfError(`Cloudflare API returned HTTP ${res.status}`, res.status);
  }
  if (!res.ok || !data.success) {
    const e = data.errors?.[0];
    throw new CfError(e?.message ?? `Cloudflare API returned HTTP ${res.status}`, res.status, e?.code);
  }
  return data.result;
}

async function accountIdFor(token: string, configured?: string): Promise<string> {
  if (configured) return configured;
  const accounts = await api<{ id: string; name: string }[]>(token, "GET", "/accounts?per_page=50");
  if (accounts.length === 1) return accounts[0].id;
  throw new SinthError("E1107", accounts.length ? "Your Cloudflare login has several accounts" : "No Cloudflare account found", undefined,
    accounts.length ? `Set "cloudflare": { "accountId": "..." } in sinth.config.json. Accounts: ${accounts.map(a => `${a.name} (${a.id})`).join(", ")}` : "Run: npx wrangler login");
}

/** The zone a host name belongs to, when that zone is in the account: app.example.com -> example.com. */
async function zoneFor(token: string, accountId: string, host: string): Promise<{ id: string; name: string } | undefined> {
  const labels = host.split(".");
  for (let i = 0; i < labels.length - 1; i++) {
    const name = labels.slice(i).join(".");
    const zones = await api<{ id: string; name: string }[]>(token, "GET", `/zones?name=${encodeURIComponent(name)}&account.id=${accountId}`);
    if (zones.length) return zones[0];
  }
  return undefined;
}

/**
 * Attaches `domains` to a Pages project and, for zones in the same account, creates the CNAME to
 * <project>.pages.dev. Existing DNS records are never changed; a conflict is reported instead.
 */
export async function attachPagesDomains(cwd: string, projectName: string, domains: string[], env: NodeJS.ProcessEnv, configuredAccount?: string): Promise<void> {
  if (!domains.length) return;
  const token = await apiToken(cwd, env);
  const accountId = await accountIdFor(token, configuredAccount ?? env.CLOUDFLARE_ACCOUNT_ID);
  const base = `/accounts/${accountId}/pages/projects/${projectName}/domains`;
  const target = `${projectName}.pages.dev`;
  const attached = new Set((await api<{ name: string }[]>(token, "GET", base)).map(d => d.name));

  for (const raw of domains) {
    const domain = raw.toLowerCase();
    if (!attached.has(domain)) {
      await api(token, "POST", base, { name: domain });
      log.success(`Added ${c.bold(domain)} to ${projectName}`);
    }
    const zone = await zoneFor(token, accountId, domain);
    if (!zone) {
      log.warn(`${domain} is not a Cloudflare zone in this account. At your DNS provider, add: CNAME ${domain} -> ${target}`);
      continue;
    }
    const manual = (): void => log.warn(`Add this DNS record in the ${zone.name} zone to finish: CNAME ${domain} -> ${target} (proxied). ` +
      "To have sinth deploy create it, set CLOUDFLARE_API_TOKEN to a token with Zone DNS Edit (wrangler login cannot edit DNS)");
    try {
      const records = await api<{ type: string; content: string }[]>(token, "GET", `/zones/${zone.id}/dns_records?name=${encodeURIComponent(domain)}`);
      if (!records.length) {
        await api(token, "POST", `/zones/${zone.id}/dns_records`, { type: "CNAME", name: domain, content: target, proxied: true, comment: "Cloudflare Pages custom domain (sinth deploy)" });
        log.success(`DNS: CNAME ${domain} -> ${target} (proxied)`);
      } else if (!records.some(r => r.type === "CNAME" && r.content.toLowerCase() === target)) {
        log.warn(`${domain} already has a DNS record that does not point to ${target}. It was left unchanged; update it to finish the setup`);
      }
    } catch (err) {
      if (err instanceof CfError && (err.status === 401 || err.status === 403)) manual();
      else throw err;
    }
  }

  const status = await api<{ name: string; status: string }[]>(token, "GET", base);
  for (const d of status.filter(s => domains.some(x => x.toLowerCase() === s.name))) {
    if (d.status === "active") log.success(`https://${d.name} is live`);
    else log.step(c.gray(`${d.name}: ${d.status}. Cloudflare issues the certificate within a few minutes`));
  }
}

export function describeDomainError(err: unknown): SinthError {
  if (err instanceof SinthError) return err;
  const msg = err instanceof Error ? err.message : String(err);
  return new SinthError("E1108", `Custom domain setup failed: ${msg}`, undefined, "The site itself was deployed. Fix the cause and run sinth deploy again, or add the domain in the Cloudflare dashboard under Workers & Pages > Custom domains");
}
