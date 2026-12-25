import { readFile } from "node:fs/promises";

export default async () => (JSON.parse(await readFile(new URL("../../package.json", import.meta.url), "utf-8")) as { version: string }).version;
