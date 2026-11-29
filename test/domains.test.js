"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { attachPagesDomains } = require("../dist/deploy/domains");
const { expectError, project } = require("./helpers");
const { buildProject } = require("../dist/project/build");

/** A tiny Cloudflare API: one account, the zone example.com, and records/domains in memory. */
function fakeCloudflare({ dnsForbidden = false, records = [] } = {}) {
  const calls = [];
  const domains = [];
  const dns = [...records];
  global.fetch = async (url, init = {}) => {
    const u = new URL(url);
    const method = init.method ?? "GET";
    calls.push(`${method} ${u.pathname}${u.search}`);
    const ok = result => ({ ok: true, status: 200, json: async () => ({ success: true, result }) });
    const fail = (status, message) => ({ ok: false, status, json: async () => ({ success: false, errors: [{ code: 10000, message }] }) });
    if (u.pathname === "/client/v4/accounts") return ok([{ id: "a1", name: "Acme" }]);
    if (u.pathname.endsWith("/pages/projects/shop/domains")) {
      if (method === "POST") { const { name } = JSON.parse(init.body); domains.push({ name, status: "pending" }); return ok({ name }); }
      return ok(domains);
    }
    if (u.pathname === "/client/v4/zones") return ok(u.searchParams.get("name") === "example.com" ? [{ id: "z1", name: "example.com" }] : []);
    if (u.pathname === "/client/v4/zones/z1/dns_records") {
      if (dnsForbidden) return fail(403, "Authentication error");
      if (method === "POST") { dns.push(JSON.parse(init.body)); return ok({}); }
      return ok(dns.filter(r => r.name === u.searchParams.get("name")));
    }
    return fail(404, "not found " + u.pathname);
  };
  return { calls, domains, dns };
}

const env = { ...process.env, CLOUDFLARE_API_TOKEN: "test-token" };
const quiet = fn => async () => { const log = console.log; console.log = () => {}; try { await fn(); } finally { console.log = log; } };

test("custom domains are attached and get a proxied CNAME on zones in the account", quiet(async () => {
  const cf = fakeCloudflare();
  await attachPagesDomains(process.cwd(), "shop", ["Shop.Example.com", "www.other.org"], env);
  assert.deepEqual(cf.domains.map(d => d.name), ["shop.example.com", "www.other.org"]);
  assert.deepEqual(cf.dns, [{ type: "CNAME", name: "shop.example.com", content: "shop.pages.dev", proxied: true, comment: "Cloudflare Pages custom domain (sinth deploy)" }]);
}));

test("existing DNS records are never changed", quiet(async () => {
  const cf = fakeCloudflare({ records: [{ type: "A", name: "shop.example.com", content: "192.0.2.1" }] });
  await attachPagesDomains(process.cwd(), "shop", ["shop.example.com"], env);
  assert.equal(cf.dns.length, 1);
  assert.ok(!cf.calls.some(c => c.startsWith("POST /client/v4/zones/z1/dns_records")));
}));

test("without DNS permission the domain is still attached and the record is explained", quiet(async () => {
  const cf = fakeCloudflare({ dnsForbidden: true });
  await attachPagesDomains(process.cwd(), "shop", ["shop.example.com"], env);
  assert.deepEqual(cf.domains.map(d => d.name), ["shop.example.com"]);
}));

test("cloudflare.domains is validated and becomes Worker custom domains", async () => {
  expectError(() => project({ "pages/index.sinth": `Main { "x" }`, "sinth.config.json": JSON.stringify({ cloudflare: { domains: ["https://bad.example.com/"] } }) }), "E0900");
  const p = project({
    "pages/index.sinth": `Main { "x" }`,
    "sinth.config.json": JSON.stringify({ platform: "cloudflare-workers", cloudflare: { projectName: "shop", domains: ["Shop.Example.com"] } }),
  });
  await buildProject(p, { write: true });
  const wrangler = JSON.parse(require("fs").readFileSync(require("path").join(p.root, ".sinth", "deploy", "wrangler.json"), "utf-8"));
  assert.deepEqual(wrangler.routes, [{ pattern: "shop.example.com", custom_domain: true }]);
});
