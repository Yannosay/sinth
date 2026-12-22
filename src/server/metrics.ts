import * as crypto from "crypto";

export const METRICS_PATH = "/_sinth/metrics";
const BUCKETS = [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10];
const METHODS = new Set(["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"]);

/** Request counts, durations and process values in the Prometheus text format. */
export class Metrics {
  private readonly requests = new Map<string, number>();
  private readonly buckets = BUCKETS.map(() => 0);
  private sum = 0;
  private count = 0;
  private browserErrors = 0;
  active = 0;

  browserError(): void {
    this.browserErrors++;
  }

  /** Live streams count as requests but not as durations, since they last as long as the page is open. */
  record(method: string | undefined, status: number, seconds: number, stream: boolean): void {
    const key = `method="${METHODS.has(method ?? "") ? method : "other"}",status="${status}"`;
    this.requests.set(key, (this.requests.get(key) ?? 0) + 1);
    if (stream) return;
    this.sum += seconds;
    this.count++;
    BUCKETS.forEach((limit, i) => {
      if (seconds <= limit) this.buckets[i]++;
    });
  }

  render(): string {
    const { rss, heapUsed } = process.memoryUsage();
    const metric = (name: string, type: string, help: string, lines: string[]): string[] => [`# HELP ${name} ${help}`, `# TYPE ${name} ${type}`, ...lines];
    return [
      ...metric("sinth_http_requests_total", "counter", "Finished requests.", [...this.requests].map(([labels, n]) => `sinth_http_requests_total{${labels}} ${n}`)),
      ...metric("sinth_http_request_duration_seconds", "histogram", "Time until the response was sent, without live streams.", [
        ...BUCKETS.map((limit, i) => `sinth_http_request_duration_seconds_bucket{le="${limit}"} ${this.buckets[i]}`),
        `sinth_http_request_duration_seconds_bucket{le="+Inf"} ${this.count}`,
        `sinth_http_request_duration_seconds_sum ${this.sum}`,
        `sinth_http_request_duration_seconds_count ${this.count}`,
      ]),
      ...metric("sinth_http_requests_active", "gauge", "Requests and live streams that are open now.", [`sinth_http_requests_active ${this.active}`]),
      ...metric("sinth_browser_errors_total", "counter", "Errors reported by visitors' browsers.", [`sinth_browser_errors_total ${this.browserErrors}`]),
      ...metric("process_resident_memory_bytes", "gauge", "Memory of the process.", [`process_resident_memory_bytes ${rss}`]),
      ...metric("nodejs_heap_size_used_bytes", "gauge", "JavaScript heap in use.", [`nodejs_heap_size_used_bytes ${heapUsed}`]),
      ...metric("process_start_time_seconds", "gauge", "Start of the process as Unix time.", [`process_start_time_seconds ${Math.round(Date.now() / 1000 - process.uptime())}`]),
      "",
    ].join("\n");
  }
}

export function bearerMatches(header: string | undefined, token: string): boolean {
  const digest = (value: string): Buffer => crypto.createHash("sha256").update(value).digest();
  return crypto.timingSafeEqual(digest(header ?? ""), digest(`Bearer ${token}`));
}
