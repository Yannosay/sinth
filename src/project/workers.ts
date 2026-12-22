import * as crypto from "crypto";
import * as esbuild from "esbuild";
import * as fs from "fs";
import * as path from "path";

/**
 * Bundles workers written the standard way, `new Worker(new URL("./worker.ts", import.meta.url))`,
 * which esbuild leaves alone. Each worker becomes one file next to the scripts of the pages.
 */

const WORKER = /(new\s+(?:Shared)?Worker\(\s*)new\s+URL\(\s*(["'])(\.{1,2}\/[^"']+)\2\s*,\s*import\.meta\.url\s*,?\s*\)/g;
const LOADERS: Record<string, esbuild.Loader> = { ".ts": "ts", ".mts": "ts", ".tsx": "tsx", ".jsx": "jsx", ".js": "js", ".mjs": "js" };
const EXTENSIONS = ["", ".ts", ".js", ".mts", ".mjs"];

export interface WorkerOutput {
  files: Map<string, Uint8Array>;
  outputs: esbuild.Metafile["outputs"];
}

export function workerPlugin(options: Pick<esbuild.BuildOptions, "target" | "minify" | "define" | "loader" | "absWorkingDir" | "plugins">, base: string, dev: boolean, result: WorkerOutput): esbuild.Plugin {
  const built = new Map<string, Promise<string>>();
  const build = async (file: string): Promise<string> => {
    const out = await esbuild.build({ ...options, entryPoints: [file], bundle: true, format: "iife", platform: "browser", write: false, metafile: true, logLevel: "silent", outdir: "/", legalComments: "none", plugins: [...(options.plugins ?? []), workerPlugin(options, base, dev, result)] });
    const script = out.outputFiles.find(f => f.path.endsWith(".js")) ?? out.outputFiles[0];
    const stem = path.basename(file).replace(/\.[^.]+$/, "").replace(/[^\w-]+/g, "-");
    const name = `_sinth/workers/${stem}-${crypto.createHash("sha256").update(script.contents).digest("hex").slice(0, 8).toUpperCase()}.js`;
    result.files.set(name, script.contents);
    for (const [key, meta] of Object.entries(out.metafile.outputs)) result.outputs[`${name}#${key}`] = meta;
    return base + name;
  };
  return {
    name: "sinth-workers",
    setup(b) {
      b.onLoad({ filter: /\.(?:m?[jt]s|[jt]sx)$/, namespace: "file" }, async a => {
        const source = await fs.promises.readFile(a.path, "utf-8");
        if (!source.includes("import.meta.url") || !/Worker\(/.test(source)) return undefined;
        const urls = new Map<string, string>();
        for (const [, , , spec] of source.matchAll(WORKER)) {
          const file = EXTENSIONS.map(e => path.resolve(path.dirname(a.path), spec) + e).find(f => fs.existsSync(f) && fs.statSync(f).isFile());
          if (!file) return { errors: [{ text: `Cannot find the worker '${spec}'`, location: { file: a.path, lineText: spec } }] };
          let url = built.get(file);
          if (!url) built.set(file, (url = build(file)));
          try {
            urls.set(spec, await url);
          } catch (err) {
            return { errors: (err as { errors?: esbuild.Message[] }).errors ?? [{ text: String(err) }] };
          }
        }
        if (!urls.size) return undefined;
        const contents = source.replace(WORKER, (_m, start: string, _q, spec: string) => `${start}new URL(${JSON.stringify(urls.get(spec))}, location.href)`);
        return { contents, loader: LOADERS[path.extname(a.path)], resolveDir: path.dirname(a.path) };
      });
    },
  };
}
