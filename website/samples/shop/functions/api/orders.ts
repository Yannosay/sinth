import { HttpError, int, list, route, shape, str } from "@yannosay/sinth/server";

const item = shape({ name: str({ min: 1 }), amount: int({ min: 1, max: 20 }) });

export const onRequestPost = route({
  summary: "Place an order",
  body: { email: str({ format: "email" }), items: list(item, { min: 1 }) },
}, ({ body }) => {
  const pieces = body.items.reduce((sum, item) => sum + item.amount, 0);
  if (pieces > 50) throw new HttpError(409, "We have only 50 pieces left");
  return { id: 1042, pieces };
});
