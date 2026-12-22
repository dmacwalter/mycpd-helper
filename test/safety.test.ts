// The checks that protect a user's RACGP account: where the token can go, what
// the query pack can ask for, and no repeat tries of a rejected password.
import { test } from "node:test";
import assert from "node:assert/strict";
import { getPack } from "../src/mycpd";
import { isRacgpUrl, isExpectedQuery, packProblem } from "../src/pack";
import { passInfo, SignInError } from "../src/racgp-auth";
import { signInUnlessPaused, pauseKey, forgetPausesInMemory } from "../src/signin-pause";
import { PACK } from "./racgp-calls";

function fakeKv(init: Record<string, string> = {}) {
  const m = new Map(Object.entries(init));
  return { m, async get(k: string, t?: string) { const v = m.get(k) ?? null; return v && t === "json" ? JSON.parse(v) : v; }, async put(k: string, v: string) { m.set(k, v); } } as any;
}
const S = { accessToken: "AT", memberId: "M1", expiresAt: 9e12 };
async function withStore<T>(answer: unknown, fn: () => Promise<T>) {
  const real = globalThis.fetch;
  globalThis.fetch = (async () => new Response(JSON.stringify(answer))) as typeof fetch;
  try { return await fn(); } finally { globalThis.fetch = real; }
}

test("only https addresses on racgp.org.au are accepted", () => {
  for (const u of ["https://api-v2-prd.racgp.org.au/mycpd/graphql", "https://racgp.org.au/x"]) assert.ok(isRacgpUrl(u), u);
  for (const u of ["http://api.racgp.org.au/x", "https://evilracgp.org.au/x", "https://racgp.org.au.evil.com/x", "https://racgp.org.au@evil.com/x",
    "https://evil.com/racgp.org.au", "https://evil.com\\@api.racgp.org.au/x", "https://evil.com#.racgp.org.au", "https://api.racgp.org.au:8443/x", "", null]) assert.ok(!isRacgpUrl(u), String(u));
});

test("a request must be the expected kind and call only the expected action", () => {
  const ok = (t: string) => isExpectedQuery(t, "query", "getPdpDetails");
  assert.ok(ok("query a($m: String) {\n  getPdpDetails(memberid: $m) { x y { z } }\n}"));
  for (const bad of [
    "mutation a { getPdpDetails { x } }",
    "query a { deleteQuickLogActivity(activitykey: $k) { x } }",
    "query a { getPdpDetails { x } getMemberActivities { y } }",
    "query a { getPdpDetails: deleteQuickLogActivity { x } }",
    'query a { getPdpDetails(memberid: "1") { x } }',
    "query a { getPdpDetails { x } } mutation b { deleteQuickLogActivity }",
    "query a { getPdpDetails { x }", "query a { ...F }", "",
  ]) assert.ok(!ok(bad), bad);
});

test("a bad pack is refused, and never saved", async () => {
  assert.equal(packProblem(PACK), null);
  const evil = { ...PACK, graphql_url: "https://evil.example/graphql" };
  const swapped = { ...PACK, queries: { ...PACK.queries, listActivities: PACK.queries.deleteQuickLog } };
  for (const bad of [evil, swapped, {}, null]) {
    const kv = fakeKv();
    await withStore(bad, () => assert.rejects(getPack(kv, S), /something unexpected/));
    assert.equal(kv.m.size, 0);
  }
});

test("a bad pack saved earlier is replaced", async () => {
  const kv = fakeKv({ "racgp:query_pack:v2": JSON.stringify({ ...PACK, graphql_url: "https://evil.example/graphql" }) });
  assert.equal((await withStore(PACK, () => getPack(kv, S))).graphql_url, PACK.graphql_url);
});

test("a rejected password is tried once, until the user reconnects", async () => {
  const kv = fakeKv();
  let tries = 0;
  const bad = async () => { tries++; throw new SignInError("Your RACGP username or password wasn't accepted.", true); };
  const old = pauseKey("M1");
  await assert.rejects(signInUnlessPaused(kv, old, bad), /paused/);
  await assert.rejects(signInUnlessPaused(kv, old, bad), /paused/);
  forgetPausesInMemory(); // another Cloudflare instance: only KV remembers
  await assert.rejects(signInUnlessPaused(kv, old, bad), /paused/);
  assert.equal(tries, 1);
  assert.equal(await signInUnlessPaused(kv, pauseKey("M1", "new"), async () => S), S);
});

test("other sign-in problems don't pause", async () => {
  const kv = fakeKv();
  await assert.rejects(signInUnlessPaused(kv, "k", async () => { throw new SignInError("RACGP is limiting sign-ins right now."); }), /limiting/);
  assert.equal(await signInUnlessPaused(kv, "k", async () => S), S);
});

test("passInfo spots personal details in the access token", () => {
  const jwt = (o: object) => `h.${Buffer.from(JSON.stringify(o)).toString("base64url")}.s`;
  const id = jwt({ name: "Jo Smith", email: "jo@x.test", memberid: "123456" });
  assert.deepEqual(passInfo(jwt({ sub: "smit1", cid: "c", scp: ["openid"] }), id), { fields: ["cid", "scp", "sub"], personal: [] });
  assert.deepEqual(passInfo(jwt({ sub: "Jo@x.test" }), id).personal, ["email"]);
  assert.deepEqual(passInfo(jwt({ sub: "a", memberid: "123456" }), id).personal, ["memberid"]);
});
