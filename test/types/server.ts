import { bool, cors, HttpError, int, list, oneOf, route, shape, str } from "../../dist/server/index";

type Same<A, B> = (<T>() => T extends A ? 1 : 2) extends (<T>() => T extends B ? 1 : 2) ? true : false;
const same = <A, B>(_proof: Same<A, B>): void => undefined;

route({ params: { id: int() }, query: { page: int().default(1), tag: list(str()).optional() }, body: { text: str(), done: bool().optional(), level: oneOf("low", "high"), at: shape({ x: int() }) } }, ({ params, query, body, env, waitUntil }) => {
  same<typeof params, { id: number }>(true);
  same<typeof query, { page: number; tag?: string[] | undefined }>(true);
  same<typeof body.level, "low" | "high">(true);
  same<typeof body.done, boolean | undefined>(true);
  same<typeof body.at.x, number>(true);
  same<typeof env, Record<string, unknown>>(true);
  waitUntil(Promise.resolve());
  return { ok: true };
});
route({}, ({ body }) => {
  same<typeof body, undefined>(true);
  throw new HttpError(404, "x", { headers: { a: "b" } });
});
route({ body: list(int()) }, ({ body }) => {
  same<typeof body, number[]>(true);
});
export const onRequest = cors({ origin: ["https://a.example"] });
