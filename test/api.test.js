"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const { bool, cors, HttpError, int, list, num, oneOf, route, shape, str, validate } = require("../dist/server/index");
const { makeProject } = require("./helpers");
const { FunctionsHost } = require("../dist/server/functions");

const call = (handler, { url = "/", method = "GET", body, headers, params = {}, next } = {}) => {
  const init = { method, headers: { ...(body !== undefined && !(body instanceof FormData) && typeof body !== "string" ? { "content-type": "application/json" } : {}), ...headers }, body: body === undefined ? undefined : body instanceof FormData || typeof body === "string" ? body : JSON.stringify(body) };
  return handler({ request: new Request("http://x" + url, init), params, env: {}, data: {}, functionPath: url, next: next ?? (async () => new Response("next")), waitUntil() {}, passThroughOnException() {} });
};

const add = route({ params: { id: int() }, query: { page: int({ min: 1 }).default(1), tag: list(str()).optional() }, body: { text: str({ min: 1, max: 5, trim: true }), done: bool().optional(), level: oneOf("low", "high").default("low") } },
  ({ params, query, body }) => ({ params, query, body }));

test("a route gives checked, converted input to its handler and answers with JSON", async () => {
  const res = await call(add, { url: "/?page=3&tag=a&tag=b&other=1", method: "POST", params: { id: "7" }, body: { text: " hi ", extra: 1, done: true } });
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { params: { id: 7 }, query: { page: 3, tag: ["a", "b"] }, body: { text: "hi", done: true, level: "low" } });
  const form = new FormData();
  form.set("text", "abc");
  form.set("done", "on");
  assert.deepEqual((await (await call(add, { method: "POST", params: { id: "1" }, body: form })).json()).body, { text: "abc", done: true, level: "low" });
  assert.equal((await call(route({}, () => undefined))).status, 204);
  assert.equal(await (await call(route({}, () => new Response("own")))).text(), "own");
  assert.deepEqual(await (await call(route({}, ({ params, body }) => ({ params, body: body === undefined })), { params: { a: "x" } })).json(), { params: { a: "x" }, body: true });
});

test("invalid input is answered with every issue and never reaches the handler", async () => {
  const res = await call(add, { url: "/?page=0", method: "POST", params: { id: "x" }, body: { text: "too long", level: "mid", done: "yes" } });
  assert.equal(res.status, 400);
  const { message, issues } = await res.json();
  assert.equal(message, "id must be a number, got text");
  assert.deepEqual(issues.map(i => i.path), ["params.id", "query.page", "body.text", "body.done", "body.level"]);
  const status = async (body, headers) => (await call(add, { method: "POST", params: { id: "1" }, body, headers })).status;
  assert.equal(await status("{", { "content-type": "application/json" }), 400);
  assert.equal(await status("<a/>", { "content-type": "text/xml" }), 415);
  assert.equal(await status(undefined), 400);
  assert.equal(await status([1]), 400);
  assert.equal(await status('{"__proto__":{"text":"a"}}', { "content-type": "application/json" }), 400);
});

test("HttpError sets status, message, details and headers; other errors stay private", async () => {
  const res = await call(route({}, () => { throw new HttpError(409, "Taken", { details: { field: "name" }, headers: { "retry-after": "5" } }); }));
  assert.deepEqual([res.status, res.headers.get("retry-after"), await res.json()], [409, "5", { message: "Taken", field: "name" }]);
  assert.equal(new HttpError(404).message, "Not found");
  assert.throws(() => new HttpError(200), RangeError);
  await assert.rejects(call(route({}, () => { throw new Error("secret"); })), /secret/);
});

test("rules accept and refuse the right values", async () => {
  const issues = async (field, value, text = false) => (await validate(field, value, text)).issues.map(i => `${i.path} ${i.message}`.trim());
  const ok = async (field, ...values) => { for (const v of values) assert.deepEqual(await issues(field, v), [], JSON.stringify(v)); };
  const no = async (field, ...values) => { for (const v of values) assert.equal((await issues(field, v)).length, 1, JSON.stringify(v)); };
  await ok(str({ format: "email" }), "a@b.co", "a.b+c@sub.example.org");
  await no(str({ format: "email" }), "a@b", "a b@c.de", "@b.co", "", 1, null);
  await ok(str({ format: "url" }), "https://a.b/c?d");
  await no(str({ format: "url" }), "javascript:alert(1)", "/a", "ftp://a.b");
  await ok(str({ format: "date" }), "2024-02-29");
  await no(str({ format: "date" }), "2023-02-29", "2024-13-01", "2024-1-1");
  await ok(str({ pattern: /^a/g }), "ab", "ab");
  await no(num(), NaN, Infinity, "1", null, undefined, true);
  await no(int(), 1.5, 2 ** 60);
  await no(num({ min: 1, max: 2 }), 0, 3);
  assert.deepEqual(await issues(num(), "", true), ["must be a number, got text"]);
  assert.deepEqual(await issues(list(shape({ a: str() }), { min: 1 }), [{ a: "x" }, {}]), ["[1].a is required"]);
  assert.deepEqual((await validate(shape({ a: str().optional() }), { a: null })).value, {});
});

test("schemas of other libraries work through Standard Schema", async () => {
  const schema = { "~standard": { version: 1, vendor: "x", validate: async v => (typeof v?.n === "number" ? { value: { n: v.n * 2 } } : { issues: [{ message: "bad", path: [{ key: "n" }] }] }) } };
  const handler = route({ body: schema }, ({ body }) => body);
  assert.deepEqual(await (await call(handler, { method: "POST", body: { n: 2 } })).json(), { n: 4 });
  assert.deepEqual((await (await call(handler, { method: "POST", body: {} })).json()).issues, [{ path: "body.n", message: "bad" }]);
});

test("cors answers preflights and only names origins it accepts", async () => {
  const handler = cors({ origin: ["https://a.example"], credentials: true, expose: ["x-total"] });
  const pre = await call(handler, { method: "OPTIONS", headers: { origin: "https://a.example", "access-control-request-method": "PUT", "access-control-request-headers": "x-a" }, next: () => assert.fail("preflight must not reach the route") });
  assert.equal(pre.status, 204);
  assert.equal(pre.headers.get("access-control-allow-origin"), "https://a.example");
  assert.equal(pre.headers.get("access-control-allow-headers"), "x-a");
  assert.match(pre.headers.get("vary"), /Origin/);
  const other = await call(handler, { headers: { origin: "https://evil.example" } });
  assert.equal(other.headers.get("access-control-allow-origin"), null);
  assert.equal(await other.text(), "next");
  assert.equal((await call(cors({ origin: "*" }), { headers: { origin: "https://b" } })).headers.get("access-control-allow-origin"), "*");
  assert.throws(() => cors({ origin: "*", credentials: true }), /list of origins/);
});

test("routes run in functions/ and sinth openapi describes them", async () => {
  const root = makeProject({
    "package.json": '{"name":"shop","version":"2.0.0"}',
    "functions/api/todos/[id].ts": `import { route, int, str, HttpError } from "@yannosay/sinth/server";
export const onRequestGet = route({ summary: "One to-do", params: { id: int({ min: 1 }).describe("Number of the to-do") }, returns: { text: str() } }, ({ params }) => {
  if (params.id > 9) throw new HttpError(404, "No such to-do");
  const next: number = params.id + 1;
  return { text: "t" + next };
});
export const onRequestDelete = () => new Response(null, { status: 204 });
`,
    "functions/_middleware.ts": 'import { cors } from "@yannosay/sinth/server";\nexport const onRequest = cors({ origin: "*" });\n',
  });
  const host = new FunctionsHost(root, "production");
  const get = url => host.handle(new Request("http://x" + url, { headers: { origin: "http://o" } }), async () => new Response("asset", { status: 404 }));
  const res = await get("/api/todos/3");
  assert.deepEqual([await res.json(), res.headers.get("access-control-allow-origin")], [{ text: "t4" }, "*"]);
  assert.equal((await get("/api/todos/10")).status, 404);
  assert.equal((await get("/api/todos/x")).status, 400);
  const run = spawnSync(process.execPath, [path.join(__dirname, "../bin/sinth.js"), "openapi", "--out", "docs/api.json"], { cwd: root, encoding: "utf-8" });
  assert.equal(run.status, 0, run.stderr);
  assert.match(run.stderr, /DELETE \/api\/todos\/\{id\} is not described/);
  const doc = JSON.parse(fs.readFileSync(path.join(root, "docs/api.json"), "utf-8"));
  assert.deepEqual(doc.info, { title: "shop", version: "2.0.0" });
  const op = doc.paths["/api/todos/{id}"].get;
  assert.deepEqual(op.parameters, [{ name: "id", in: "path", required: true, description: "Number of the to-do", schema: { type: "integer", minimum: 1 } }]);
  assert.deepEqual(op.responses[200].content["application/json"].schema.properties, { text: { type: "string" } });
});
