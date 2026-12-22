---
title: Self-hosting
description: Run a Sinth site with its server functions on your own server or in a container.
---

# Self-hosting

Sinth includes a production web server. It serves the build, runs [`functions/`](../full-stack/functions.md), and needs nothing but Node.js 18 or newer.

## A self-contained build

```json
{ "platform": "node" }
```

`sinth build` then also writes `.sinth/deploy/`, a folder you can copy to any machine:

| File | |
|---|---|
| `server.mjs` | The server and your functions in one file, without dependencies |
| `site/` | The built pages and assets |
| `Dockerfile` | A small image that runs as a non-root user, with a health check |
| `package.json` | Lists the packages from `server.external`, if there are any |

```bash
node .sinth/deploy/server.mjs
```

Or as a container:

```bash
docker build -t my-site .sinth/deploy
docker run -p 3000:3000 -e API_KEY=... my-site
```

## From the project folder

`sinth serve` runs the same server on `dist/` without the bundle, which suits a server that already has the project and its `node_modules`:

```bash
npx sinth build
npx sinth serve --port 3000
```

`sinth preview` is the local version of this: it answers only to `localhost` and opens on another port when the chosen one is taken. `sinth serve` stops with an error instead.

## Settings

```json
{
  "server": {
    "port": 3000,
    "host": "0.0.0.0",
    "trustProxy": true,
    "maxBodyMb": 10,
    "external": ["better-sqlite3"]
  }
}
```

| Option | Default | Environment variable | |
|---|---|---|---|
| `port` | `3000` | `PORT` | Port to listen on |
| `host` | `0.0.0.0` | `HOST` | Address to listen on. Use `127.0.0.1` when a proxy runs on the same machine |
| `trustProxy` | `false` | `SINTH_TRUST_PROXY` | Read the client address, scheme and host from `X-Forwarded-*`. Turn it on only behind a proxy that sets these headers, because clients can send them too |
| `maxBodyMb` | `10` | | Largest request body. Larger ones get status 413 |
| `drainSeconds` | `0` | `SINTH_DRAIN_SECONDS` | How long to keep answering after `SIGTERM`, see [Restarts](#health-checks-and-restarts) |
| `external` | `[]` | | npm packages to load from `node_modules` instead of bundling, needed for native modules |
| | JSON | `SINTH_LOG` | Log format: `json`, `text` or `off` |
| | off | `SINTH_METRICS_TOKEN` | Turns on [metrics](#metrics) for requests with this token |

Functions read every variable of the process on `env`. Set secrets there; they are not written into the build.

## What the server does

- Compresses text with Brotli or gzip, and answers with 304 when the browser already has the current file. Files in `/_sinth/` are cached for a year, since their names change with their content.
- Supports range requests, so video and audio can seek.
- Applies the [security headers](security.md), your `headers` and your `redirects`.
- Gives every request an `X-Request-Id`, and functions receive it as the `x-request-id` header. When a function throws, the visitor sees only that id and the log holds the full error.
- Writes one log line per request with method, path, status and duration. Query strings are left out, since they can hold personal data.

## Health checks and restarts

`GET /_sinth/health` answers `200` with `{"status":"ok"}` and is not logged. Point your load balancer or orchestrator at it.

On `SIGTERM` or `SIGINT` the server stops accepting connections, closes live streams (pages reconnect to the next instance), and waits up to 10 seconds for running requests and `waitUntil` work. Then it exits.

A load balancer needs a moment to notice that an instance is going away. With `"drainSeconds": 10`, the health check answers `503` at once while the server keeps serving visitors for 10 more seconds, so a rolling update drops no requests. In Kubernetes:

```yaml
terminationGracePeriodSeconds: 30
containers:
  - name: site
    image: my-site
    env:
      - { name: SINTH_DRAIN_SECONDS, value: "10" }
    readinessProbe:
      httpGet: { path: /_sinth/health, port: 3000 }
      periodSeconds: 3
```

Keep `terminationGracePeriodSeconds` at least 10 seconds longer than the drain time.

## Metrics

Set `SINTH_METRICS_TOKEN` to a long random value, and `GET /_sinth/metrics` returns request counts by method and status, response times, open requests, browser errors and memory in the Prometheus format. Requests without the token get `401`, and without the variable the address does not exist.

```yaml
scrape_configs:
  - job_name: my-site
    metrics_path: /_sinth/metrics
    authorization: { credentials: the-token }
    static_configs: [{ targets: ["my-site:3000"] }]
```

## Browser errors

An error in a visitor's browser normally stays there. With `"errorReporting": true`, pages send it to the server, which writes a log line with the message `Browser error`, the stack, the path of the page and the browser, and counts it in `sinth_browser_errors_total`.

```json
{ "platform": "node", "errorReporting": true }
```

- A page sends each error once and at most 10 per visit. The script adds about 0.5 kB and is only included when this is on.
- Query strings are removed from addresses, and cookies are not sent. Error messages are written by your code and its packages, so keep personal data out of them. If your privacy notice lists what you log, add this.
- The server accepts up to 120 reports a minute and 16 kB each, and refuses reports sent by other websites. Anyone can send a request by hand, so treat the reports as hints, not as facts.
- With `"sourcemap": true` you can translate positions in the stack to your source. The map files are then public.

On other hosts, or to use a service you already have, set a path on your site: `"errorReporting": "/api/errors"`. Your function receives a `POST` with `{ "message", "stack", "page" }` as JSON.

## Behind a proxy

Let the proxy handle HTTPS. For [live data](../full-stack/live-data.md), it must not buffer responses. Sinth sends `X-Accel-Buffering: no`, which nginx respects:

```nginx
server {
  listen 443 ssl;
  server_name example.com;

  location / {
    proxy_pass http://127.0.0.1:3000;
    proxy_http_version 1.1;
    proxy_set_header Connection "";
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $remote_addr;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_read_timeout 1h;
  }
}
```

Set `"trustProxy": true`, and `"security": { "hsts": true }` once the whole domain runs on HTTPS.
