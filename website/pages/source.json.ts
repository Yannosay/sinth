import { readdir, readFile } from "node:fs/promises";
import { highlight } from "../content/highlight";

const folder = new URL("../components/home/", import.meta.url);

export default async () => Object.fromEntries(await Promise.all((await readdir(folder)).filter(name => name.endsWith(".sinth")).map(async name =>
  [name, highlight((await readFile(new URL(name, folder), "utf-8")).replace(/\r\n/g, "\n"), "sinth")])));
