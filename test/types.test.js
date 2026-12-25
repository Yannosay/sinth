const { test } = require("node:test");
const assert = require("node:assert/strict");
const { project } = require("./helpers");
const { run } = require("./dom");
const path = require("path");

const TYPES = `type Status = "open" | "paid" | "void"
type Line { str name  num price  num qty }
type Order {
  num id
  Status status
  str? note
  Line[] lines
}
`;
function compile(source, extra = {}) {
  const p = project({ "pages/index.sinth": source, ...extra }, "development");
  return p.compile(path.join(p.root, "pages/index.sinth"));
}
const fails = (source, message, extra) => assert.throws(() => compile(TYPES + source, extra), err => message.test(`${err.code} ${err.message} ${err.diagnostic.hint ?? ""}`) || assert.fail(`${err.code} ${err.message} ${err.diagnostic.hint}`));

test("values that match their type compile", () => {
  const out = compile(TYPES + `
var Order order = { id: 1, status: "open", lines: [{ name: "Pen", price: 2, qty: 3 }] }
var Order[] orders = [order, { ...order, status: "paid", note: "late" }]
var Order draft
var Status? filter
computed num total = order.lines.reduce((sum, l) => sum + l.price * l.qty, 0)
computed Order[] open = orders.filter((o) => o.status == "open")
computed names = orders.map((o) => o.lines).flat().map((l) => l.name)
function find(num id) -> Order? { return orders.find((o) => o.id == id) }
function pay(Order o) { o.status = "paid"  orders[0].note = null }
component Row(Order order, fn onPay) { Paragraph { order.id + order.status + (order.note?.length ?? 0) } }
Main { for o, i in orders key o.id { Row(order: o, onPay: () => pay(o)) for l in o.lines { l.name } } if find(1)?.note { "note" } }
`);
  assert.deepEqual(out.diagnostics.warnings.map(w => w.message), []);
});

test("mistakes in fields and values are found while compiling", () => {
  fails('var Order o = { id: 1, status: "opn", lines: [] }\nMain { "x" }', /E0404 "opn" is not one of the values of Status.*open/);
  fails('var Order o = { id: 1, stats: "open", lines: [] }\nMain { "x" }', /E0405.*'stats'.*status/);
  fails('var Order o = { id: 1, lines: [] }\nMain { "x" }', /E0406 Missing 'status'/);
  fails('var Order o = { id: "1", status: "open", lines: [] }\nMain { "x" }', /E0403.*str to num/);
  fails('var Order o\nMain { o.totl }', /E0405.*'totl'/);
  fails('var Order[] list\nMain { for o in list { o.lnes.length } }', /E0405.*lines/);
  fails('var Order[] list\ncomputed x = list.filter((o) => o.state == "open")\nMain { x.length }', /E0405.*'state'/);
  fails('var Order o\nMain { if o.status == "payed" { "x" } }', /E0404.*paid/);
  fails('var Order o\nMain { Button(onClick: o.status = "done") { "x" } }', /E0404/);
  fails('var Order o\nvar Line l = o\nMain { "x" }', /E0403.*Order to Line/);
  fails('var Order[] o = [{ id: 1 }]\nMain { "x" }', /E0406/);
  fails('component Row(Line line) { line.name }\nvar Order o\nMain { Row(line: o) }', /E0403/);
  fails('function f() -> Status { return "nope" }\nMain { f() }', /E0404/);
  fails('var Ordr o\nMain { "x" }', /E0201.*Did you mean 'Order'/);
  fails('type Order { str a }\nMain { "x" }', /E0202/);
  fails('type Tree { str name  Tree child }\nMain { "x" }', /E0203.*Tree\? child/);
  fails('Main { Order }', /E0301|E0302/);
});

test("a match over a list of values warns when one is missing", () => {
  const warn = body => compile(TYPES + body).diagnostics.warnings.filter(w => w.code === "W0402").map(w => w.message);
  assert.match(warn('var Status s\nMain { match s { "open" => "a" "paid" => "b" } }')[0], /does not cover "void" of Status/);
  assert.equal(warn('var Order o\ncomputed t = match o.status { "open", "void" => 1 }\nMain { t }').length, 1);
  assert.equal(warn('var Status s\nfunction f() { match s { "open" => { alert("x") } } }\nMain { "x" }').length, 1);
  assert.equal(warn('var Status s\nMain { match s { "open" => "a" else => "b" } match s { "open", "paid" => "1" "void" => "2" } }').length, 0);
});

test("types are imported by name, all at once or through a namespace", () => {
  const extra = { "components/models.sinth": TYPES };
  for (const [line, name] of [['import { Order } from "../components/models.sinth"', "Order"], ['import { Order as Sale } from "../components/models.sinth"', "Sale"], ['import "../components/models.sinth"', "Order"], ['import * as M from "../components/models.sinth"', "M.Order"]]) {
    assert.doesNotThrow(() => compile(`${line}\nvar ${name}[] list = []\nMain { for o in list { o.status } }`, extra), line);
    assert.throws(() => compile(`${line}\nvar ${name}[] list = []\nMain { for o in list { o.stat } }`, extra), /has no field 'stat'/, line);
  }
});

test("untyped programs keep working next to types", () => {
  const out = compile(`type A { str x }\nvar type = "t"\nvar obj o = { anything: 1 }\nvar any z = o.whatever\nMain { type + o.other + z Button(onClick: type = "u") { "x" } }`);
  assert.equal(out.diagnostics.warnings.length, 0);
});

test("a variable without a value starts with the fields of its type", async () => {
  const { doc } = await run(TYPES + 'var Order o\nvar Status s\nvar Order? none\nMain { Paragraph { o.status + o.id + o.lines.length + (o.note == null) + s + (none == null) } }');
  assert.equal(doc.querySelector("p").textContent, "open00trueopentrue");
});
