---
title: Using Sinth in a company
description: License, updates, supply chain, operations and a checklist before launch.
---

# Using Sinth in a company

What legal, security and operations teams usually ask before a tool is approved.

## License

What you build is yours. Sinth is licensed under the AGPL-3.0 with a [runtime exception](https://github.com/Yannosay/sinth/blob/main/RUNTIME-EXCEPTION.md): the output of the compiler, including the Sinth code inside your pages, your server file and your Worker, may be used in closed-source products. The AGPL applies when you change or redistribute Sinth itself.

## Stability

Sinth 6 has a [promise](../reference/stability.md): code that works keeps working in every 6.x. The language, the libraries, the options, the commands and the error codes are recorded in a file, and a test stops a release that would break any of them. New defaults come as [editions](../reference/stability.md#editions) that you switch on when it suits you.

## Support

Sinth is maintained by one person and has no paid support. Bugs are handled in the open on [GitHub](https://github.com/Yannosay/sinth/issues). Security reports are confirmed within 48 hours, as described in the [security policy](https://github.com/Yannosay/sinth/blob/main/SECURITY.md), which also lists the supported versions.

You do not depend on a service. The build is plain HTML, CSS and JavaScript, the server is one file that needs only Node.js, and the whole source is public, so your site keeps running and can be built again whatever happens to the project.

## Updates

Pin the exact version, so every computer and build server uses the same compiler:

```bash
npm install --save-dev --save-exact @yannosay/sinth
```

`sinth upgrade` shows what a newer version would change in your code and applies it when you say so. Update in a branch, read the [changelog](https://github.com/Yannosay/sinth/blob/main/CHANGELOG.md), and let the pipeline below run there.

## Supply chain

- The npm package has two direct dependencies, `acorn` and `esbuild`.
- The [same project gives the same files](build.md#repeatable-builds) on every computer, and `import fetch` can keep outside data in your repository.
- Releases are built on GitHub and published with provenance. `npm audit signatures` verifies that the package you installed came from this repository.
- Each [release](https://github.com/Yannosay/sinth/releases) from 5.8.0 on includes a list of all components (SBOM) in CycloneDX format.
- Sinth sends no telemetry. The command line asks the npm registry for a newer version now and then; set `SINTH_NO_UPDATE_CHECK=1` to stop that. It never does this in CI. `sinth deploy` runs Cloudflare's Wrangler, which has [its own telemetry setting](https://developers.cloudflare.com/workers/wrangler/configuration/).

## A build pipeline

```yaml
# .github/workflows/ci.yml
name: CI
on: [push, pull_request]
jobs:
  build:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v7
      - uses: actions/setup-node@v7
        with: { node-version: 22, cache: npm }
      - run: npm ci
      - run: npx sinth check --max-warnings 0
      - run: npx sinth fmt --check
      - run: npx sinth test
      - run: npx sinth build --locked --report
```

## Rules that the build enforces

```json
{
  "accessibility": "error",
  "policy": { "licenses": ["MIT", "Apache-2.0", "ISC", "BSD-3-Clause"], "hosts": ["cdn.example.com"] },
  "budgets": { "js": 60 }
}
```

- [`accessibility`](accessibility.md) stops missing labels, alternative texts and similar problems before review.
- [`policy`](../tooling/configuration.md#policy) stops packages with other licenses and requests to other hosts.
- [`budgets`](../tooling/configuration.md) stop a page that grows past a size you set.

`npx sinth build --report` writes packages, licenses, hosts, page sizes and checksums as JSON. Keep it with the release as evidence. See [Build report](build.md#build-report).

## Before launch

- `npx sinth doctor` reports no problems.
- [Security headers](security.md) are on, and `hsts` is set once the whole domain uses HTTPS.
- Secrets are environment variables of the server, not files in the repository.
- Private routes check a [session](../full-stack/sessions.md), and middleware rejects requests from other websites.
- Routes that take input describe it with [`route()`](../full-stack/api-routes.md), so wrong input never reaches your code.
- The sign-in route has a rate limit: [`rateLimit()`](../full-stack/functions.md#rate-limits) on a single server, or one in the proxy or at the host.
- The [health check](self-hosting.md) is connected to the load balancer, logs are collected, metrics are on, and [browser errors](self-hosting.md#browser-errors) are reported.
- With more than one server, live data uses `live()` or a shared service, because [channels](../full-stack/live-data.md) live in one process.
- Somebody has used the site with only a keyboard and with a screen reader. The [checks](accessibility.md) find some problems, not all.
- Your database has backups, and someone has tried to restore one. Sinth stores no data itself.
