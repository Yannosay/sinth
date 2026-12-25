import { highlight } from "./highlight";

const code = `import { Button, Table, toast } from "sinth:ui"
import { PUBLIC_API_URL } from "sinth:env"

title = "Orders"

var obj[] orders = []
computed num total = orders.reduce((s, o) => s + o.total, 0)

onMount {
  orders = await (await fetch(PUBLIC_API_URL + "/orders")).json()
}

Content {
  Heading(level: 1) { "Orders: " + total + " €" }
  Ta
  Button(onClick: toast("Exported")) { "Export CSV" }
}`;

export default () => highlight(code, "sinth").split("\n");
