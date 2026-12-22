import type * as esbuild from "esbuild";
import * as crypto from "crypto";
import * as fs from "fs";
import * as path from "path";
import * as zlib from "zlib";
import { SinthError } from "../compiler/diagnostics";
import type { PolicyConfig } from "./config";

export interface ShippedPackage {
  name: string;
  version: string;
  license: string;
  /** Bytes in the scripts and styles of the site, after tree shaking. */
  bytes: number;
}

export interface ExternalHost {
  host: string;
  pages: string[];
}

export interface BuildReport {
  sinth: string;
  pages: { route: string; file: string; interactive: boolean; html: number; js: number; css: number }[];
  packages: ShippedPackage[];
  externalHosts: ExternalHost[];
  contentSecurityPolicy: string | null;
  warnings: Record<string, number>;
  files: { path: string; bytes: number; sha256: string }[];
}

const SELF = "@yannosay/sinth";

function readLicense(manifest: Record<string, unknown>): string {
  const one = (v: unknown): string => (typeof v === "string" ? v : v && typeof v === "object" && typeof (v as { type?: unknown }).type === "string" ? (v as { type: string }).type : "");
  if (Array.isArray(manifest.licenses)) {
    const all = manifest.licenses.map(one).filter(Boolean);
    return all.length > 1 ? `(${all.join(" OR ")})` : all[0] ?? "UNKNOWN";
  }
  return one(manifest.license) || "UNKNOWN";
}

function readManifest(file: string): Record<string, unknown> {
  try {
    return JSON.parse(fs.readFileSync(file, "utf-8")) as Record<string, unknown>;
  } catch {
    return {};
  }
}

/** npm packages with code or styles in the output, from the bundler's own account of it. */
export function shippedPackages(root: string, metafile: Pick<esbuild.Metafile, "outputs">): ShippedPackage[] {
  const found = new Map<string, ShippedPackage>();
  for (const output of Object.values(metafile.outputs)) {
    for (const [input, { bytesInOutput }] of Object.entries(output.inputs)) {
      const file = input.replace(/^sinth-[a-z]+:/, "");
      const at = file.lastIndexOf("node_modules/");
      if (at === -1 || !bytesInOutput) continue;
      const name = /^(@[^/]+\/)?[^/]+/.exec(file.slice(at + "node_modules/".length))?.[0];
      if (!name || name === SELF) continue;
      const dir = path.resolve(root, file.slice(0, at), "node_modules", name);
      const manifest = readManifest(path.join(dir, "package.json"));
      const version = typeof manifest.version === "string" ? manifest.version : "unknown";
      const key = `${name}@${version}`;
      const entry = found.get(key) ?? { name, version, license: readLicense(manifest), bytes: 0 };
      entry.bytes += bytesInOutput;
      found.set(key, entry);
    }
  }
  return [...found.values()].sort((a, b) => a.name.localeCompare(b.name) || a.version.localeCompare(b.version));
}

/** Hosts a browser contacts to show the prerendered pages: scripts, styles, fonts, images, frames and media. */
export function externalHosts(pages: { route: string; html: string }[], site: string | undefined): ExternalHost[] {
  const hosts = new Map<string, Set<string>>();
  const own = site ? new URL(site).host : undefined;
  const add = (url: string, route: string): void => {
    const m = /^(?:https?:)?\/\/([^/?#\s]+)/i.exec(url.trim().replace(/&amp;/g, "&"));
    const host = m?.[1].replace(/^[^@]*@/, "").toLowerCase();
    if (!host || host === own) return;
    hosts.set(host, (hosts.get(host) ?? new Set()).add(route));
  };
  for (const { route, html } of pages) {
    for (const [, tag, attrs] of html.matchAll(/<([a-zA-Z][\w-]*)((?:\s+[^\s=>"'/]+(?:="[^"]*")?)*)\s*\/?>/g)) {
      if (tag === "a" || tag === "area") continue;
      const get = (name: string): string | undefined => new RegExp(`\\s${name}="([^"]*)"`).exec(attrs)?.[1];
      for (const name of ["src", "poster", "data", "action"]) add(get(name) ?? "", route);
      for (const candidate of (get("srcset") ?? "").split(",")) add(candidate, route);
      if (tag !== "link" || /\b(stylesheet|icon|preload|modulepreload|preconnect|dns-prefetch|manifest)\b/.test(get("rel") ?? "")) add(get("href") ?? "", route);
    }
  }
  return [...hosts].map(([host, routes]) => ({ host, pages: [...routes].sort() })).sort((a, b) => a.host.localeCompare(b.host));
}

export function hostMatches(host: string, allowed: readonly string[]): boolean {
  return allowed.some(a => {
    const rule = a.toLowerCase();
    return rule.startsWith("*.") ? host.endsWith(rule.slice(1)) : host === rule;
  });
}

/** Whether an SPDX expression can be satisfied with the allowed licenses: one side of OR, both sides of AND. */
export function licenseAllowed(expression: string, allowed: readonly string[]): boolean {
  const names = new Set(allowed.map(a => a.toLowerCase()));
  const tokens = expression.match(/\(|\)|[^\s()]+/g) ?? [];
  let i = 0;
  const either = (): boolean => {
    let ok = both();
    while (/^or$/i.test(tokens[i] ?? "")) {
      i++;
      const right = both();
      ok = ok || right;
    }
    return ok;
  };
  const both = (): boolean => {
    let ok = single();
    while (/^and$/i.test(tokens[i] ?? "")) {
      i++;
      const right = single();
      ok = ok && right;
    }
    return ok;
  };
  const single = (): boolean => {
    if (tokens[i] === "(") {
      i++;
      const ok = either();
      if (tokens[i++] !== ")") return false;
      return ok;
    }
    let name = tokens[i++] ?? "";
    if (/^with$/i.test(tokens[i] ?? "")) {
      name += ` WITH ${tokens[i + 1] ?? ""}`;
      i += 2;
    }
    return names.has(name.toLowerCase());
  };
  const ok = either();
  return ok && i === tokens.length;
}

/** Fails the build when the site ships a package or contacts a host that "policy" does not allow. */
export function enforcePolicy(policy: PolicyConfig, packages: ShippedPackage[], hosts: ExternalHost[]): void {
  const { licenses, licenseExceptions = [], hosts: allowedHosts } = policy;
  if (licenses) {
    const bad = packages.filter(p => !licenseExceptions.includes(p.name) && !licenseAllowed(p.license, licenses));
    if (bad.length) {
      throw new SinthError("E0807", `${bad.length === 1 ? "A package in the site has a license" : `${bad.length} packages in the site have licenses`} that "policy" does not allow: ${bad.map(p => `${p.name}@${p.version} (${p.license})`).join(", ")}`, undefined,
        'Replace the package, add its license to "policy.licenses", or add the package to "policy.licenseExceptions" after a review');
    }
  }
  if (allowedHosts) {
    const bad = hosts.filter(h => !hostMatches(h.host, allowedHosts));
    if (bad.length) {
      throw new SinthError("E0808", `The site contacts ${bad.length === 1 ? "a host" : `${bad.length} hosts`} that "policy" does not allow: ${bad.map(h => `${h.host} (${h.pages.slice(0, 3).join(", ")}${h.pages.length > 3 ? ", ..." : ""})`).join("; ")}`, undefined,
        'Serve the file from public/, or add the host to "policy.hosts"');
    }
  }
}

export const gzipSize = (contents: Uint8Array): number => zlib.gzipSync(contents, { level: 9 }).length;
export const sha256 = (contents: Uint8Array): string => crypto.createHash("sha256").update(contents).digest("hex");
