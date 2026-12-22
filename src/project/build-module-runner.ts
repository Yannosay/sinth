import * as esbuild from "esbuild";
import * as fs from "fs";
import * as path from "path";
import { pathToFileURL } from "url";

/** Child process of build-module.ts: bundles one module, runs it and writes the result as JSON. */

export type BuildModuleResult =
  | { kind: "json"; value: unknown }
  | { kind: "text"; value: string }
  | { kind: "bytes"; value: string }
  | { kind: "error"; message: string; file?: string; line?: number; col?: number; hint?: string };

const LOADERS: Record<string, esbuild.Loader> = { ".ts": "ts", ".mts": "ts", ".tsx": "tsx", ".jsx": "jsx", ".js": "js", ".mjs": "js" };

/** Keeps `import.meta.url` pointing at the source file, so relative paths work in the bundle. */
const sourceLocation: esbuild.Plugin = {
  name: "source-location",
  setup(b) {
    b.onLoad({ filter: /\.[mc]?[jt]sx?$/ }, async a => {
      const loader = LOADERS[path.extname(a.path)];
      const source = await fs.promises.readFile(a.path, "utf-8");
      if (!loader || !source.includes("import.meta")) return undefined;
      const { code } = await esbuild.transform(source, {
        loader, format: "esm", target: "node18", sourcefile: a.path, sourcemap: "inline",
        define: {
          "import.meta.url": JSON.stringify(pathToFileURL(a.path).href),
          "import.meta.dirname": JSON.stringify(path.dirname(a.path)),
          "import.meta.filename": JSON.stringify(a.path),
        },
      });
      return { contents: code, loader: "js" };
    });
  },
};

/** The first value that JSON cannot carry, as a path like `[0].date`. */
function unsupported(value: unknown, at = "", seen = new Set<unknown>()): string | undefined {
  if (value === null || value === undefined || typeof value === "string" || typeof value === "boolean") return undefined;
  if (typeof value === "number") return Number.isFinite(value) ? undefined : `${at || "the value"} is ${value}`;
  if (typeof value !== "object") return `${at || "the value"} is a ${typeof value}`;
  if (seen.has(value)) return `${at || "the value"} refers to itself`;
  if (typeof (value as { toJSON?: unknown }).toJSON === "function") return undefined;
  if (!Array.isArray(value) && Object.getPrototypeOf(value) !== Object.prototype && Object.getPrototypeOf(value) !== null) return `${at || "the value"} is a ${value.constructor?.name ?? "class instance"}`;
  seen.add(value);
  for (const [key, item] of Object.entries(value)) {
    const problem = unsupported(item, Array.isArray(value) ? `${at}[${key}]` : at ? `${at}.${key}` : key, seen);
    if (problem) return problem;
  }
  seen.delete(value);
  return undefined;
}

async function run(file: string, bundle: string): Promise<BuildModuleResult> {
  await esbuild.build({
    entryPoints: [file], outfile: bundle, bundle: true, platform: "node", format: "esm", target: "node18", packages: "external",
    sourcemap: "inline", logLevel: "silent", plugins: [sourceLocation], loader: { ".md": "text", ".txt": "text" },
  });
  // TypeScript would turn a plain import() into require(), which cannot load the bundle.
  // eslint-disable-next-line no-new-func
  const load = new Function("url", "return import(url)") as (url: string) => Promise<Record<string, unknown>>;
  const loaded = await load(pathToFileURL(bundle).href);
  if (!("default" in loaded)) return { kind: "error", message: "it has no default export", hint: "Export the data, or a function that returns it: export default async () => [...]" };
  const exported = loaded.default;
  const value: unknown = await (typeof exported === "function" ? (exported as () => unknown)() : exported);
  if (typeof value === "string") return { kind: "text", value };
  if (value instanceof Uint8Array) return { kind: "bytes", value: Buffer.from(value).toString("base64") };
  if (value === undefined) return { kind: "error", message: "it returned nothing", hint: "Return the data from the exported function" };
  const problem = unsupported(value);
  if (problem) return { kind: "error", message: `${problem}, which cannot be stored in a page`, hint: "Return plain data: objects, arrays, text, numbers, true, false and null" };
  return { kind: "json", value };
}

const [file, bundle, output] = process.argv.slice(2);
run(file, bundle).catch((err: unknown): BuildModuleResult => {
  const first = (err as { errors?: esbuild.Message[] }).errors?.[0];
  if (first) return { kind: "error", message: first.text, file: first.location ? path.resolve(first.location.file) : undefined, line: first.location?.line, col: first.location ? first.location.column + 1 : undefined };
  const error = err as { message?: string; stack?: string } | undefined;
  const at = /\(?((?:[A-Za-z]:)?[^():\n]+):(\d+):(\d+)\)?$/m.exec(error?.stack ?? "");
  const source = at && fs.existsSync(at[1].replace(/^.*?file:\/\/\//, "")) ? at : null;
  return { kind: "error", message: error?.message ?? String(err), file: source?.[1], line: source ? Number(source[2]) : undefined, col: source ? Number(source[3]) : undefined };
}).then(result => {
  fs.writeFileSync(output, JSON.stringify(result));
  process.exit(0);
});
