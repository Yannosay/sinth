import { highlight } from "./highlight";

const server = `import { channel } from "@yannosay/sinth/server";

const orders = channel("orders");

export const onRequestGet = ({ request }) =>
  orders.stream(request);

export const onRequestPost = async ({ request }) => {
  orders.publish(await request.json());
  return new Response(null, { status: 204 });
};`;

const page = `import { live } from "sinth:data"

var obj[] orders = []

onMount {
  return live("/api/orders", (order) => {
    orders.unshift(order)
  })
}

Ul {
  for order in orders { Li { order.title } }
}`;

export default () => ({ server: highlight(server, "typescript"), page: highlight(page, "sinth") });
