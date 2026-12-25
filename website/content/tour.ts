import { readFile, rm } from "node:fs/promises";
import { onRequestPost } from "../samples/shop/functions/api/orders";
import { highlight } from "./highlight";
import { sinth } from "./run";

const shop = new URL("../samples/shop/", import.meta.url);

async function order(body: unknown): Promise<string> {
  const request = new Request("http://localhost/api/orders", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const response = await onRequestPost({ request, env: {}, params: {}, data: {} } as never) as Response;
  return `${response.status} ${JSON.stringify(await response.json(), null, 2)}`;
}

async function source(base: URL, path: string): Promise<{ file: string; code: string; html: string }> {
  const code = (await readFile(new URL(path, base), "utf-8")).replace(/\r\n/g, "\n").trimEnd();
  return { file: path.split("/").at(-1) as string, code, html: highlight(code, path.endsWith(".ts") ? "typescript" : "sinth") };
}

const component = (name: string) => source(new URL("../components/tour/", import.meta.url), `${name}.sinth`);

export default async () => {
  const report = await sinth(shop, "run", "tools/report.sinth");
  await rm(new URL("report.csv", shop), { force: true });
  return {
    basket: await component("Basket"),
    orders: await component("Orders"),
    ranking: await component("Ranking"),
    signup: await component("Signup"),
    route: {
      ...await source(shop, "functions/api/orders.ts"), file: "functions/api/orders.ts",
      wrong: await order({ email: "ada", items: [{ name: "Desk lamp", amount: 40 }] }),
      right: await order({ email: "ada@example.com", items: [{ name: "Desk lamp", amount: 2 }] }),
    },
    program: { ...await source(shop, "tools/report.sinth"), file: "tools/report.sinth", output: report },
    test: { ...await source(shop, "lib/price.test.sinth"), file: "lib/price.test.sinth", output: await sinth(shop, "test") },
  };
};
