import type * as esbuild from "esbuild";
import * as path from "path";
import { pathToFileURL } from "url";

export const SERVER_ENTRY = path.join(__dirname, "..", "server", "index.js");

/** Loads @yannosay/sinth/server from this installation in modules that run in Node.js, installed in the project or not. */
export const serverModule: esbuild.Plugin = {
  name: "sinth-server",
  setup: build => build.onResolve({ filter: /^@yannosay\/sinth\/server$/ }, () => ({ path: pathToFileURL(SERVER_ENTRY).href, external: true })),
};
