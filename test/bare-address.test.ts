// A connector added without /mcp still works, and the setup page still opens.
import { test } from "node:test";
import assert from "node:assert/strict";
import { toMcpPath } from "../src/bare-address";

const B = "https://cpd-helper.example.workers.dev";
const path = (r: Request) => new URL(toMcpPath(r).url).pathname;

test("a connector pointed at the bare address reaches /mcp with its message and token", async () => {
  const r = toMcpPath(new Request(B + "/", { method: "POST", headers: { Authorization: "Bearer t", "Content-Type": "application/json" }, body: '{"id":1}' }));
  assert.equal(r.url, B + "/mcp");
  assert.equal(r.method, "POST");
  assert.equal(r.headers.get("Authorization"), "Bearer t");
  assert.equal(await r.text(), '{"id":1}');
  assert.equal(path(new Request(B + "/", { headers: { Accept: "text/event-stream" } })), "/mcp");
});

test("browsers and every other page are left alone", () => {
  assert.equal(path(new Request(B + "/", { headers: { Accept: "text/html,*/*" } })), "/");
  for (const p of ["/authorize", "/oauth/token", "/oauth/register", "/upload/abc", "/mcp"])
    assert.equal(path(new Request(B + p, { method: "POST", body: "x" })), p);
});
