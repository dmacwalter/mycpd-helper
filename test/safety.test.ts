// The checks that protect a user's RACGP account: where the token can go, what
// the query pack can ask for, and no repeat tries of a rejected password.
import { test } from "node:test";
import assert from "node:assert/strict";
import { getPack } from "../src/mycpd";
import { isRacgpUrl, isExpectedQuery, packProblem } from "../src/pack";
import { SignInError } from "../src/racgp-auth";
import { signInUnlessPaused, pauseKey, forgetPausesInMemory, setSignInWaitMs } from "../src/signin-pause";
import { friendlyError } from "../src/tools";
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
    await withStore(bad, () => assert.rejects(getPack(kv), /something unexpected/));
    assert.equal(kv.m.size, 0);
  }
});

test("a bad pack saved earlier is replaced", async () => {
  const kv = fakeKv({ "racgp:query_pack:v2": JSON.stringify({ ...PACK, graphql_url: "https://evil.example/graphql" }) });
  assert.equal((await withStore(PACK, () => getPack(kv))).graphql_url, PACK.graphql_url);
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

test("tools called at the same time share one sign-in, right or wrong", async () => {
  const kv = fakeKv();
  let tries = 0;
  const slow = <T>(end: () => T) => async () => { tries++; await new Promise((r) => setTimeout(r, 5)); return end(); };
  const all = await Promise.all(Array.from({ length: 20 }, () => signInUnlessPaused(kv, "good", slow(() => S))));
  assert.deepEqual([tries, new Set(all).size], [1, 1]);
  tries = 0;
  const bad = await Promise.allSettled(Array.from({ length: 20 }, () => signInUnlessPaused(kv, "bad", slow(() => { throw new SignInError("Not accepted.", true); }))));
  assert.deepEqual([tries, bad.every((r) => r.status === "rejected" && /paused/.test(r.reason.message))], [1, true]);
  assert.equal(await signInUnlessPaused(kv, "good", async () => ({ ...S, memberId: "M2" })).then((s) => s.memberId), "M2"); // finished ones aren't reused
});

test("a sign-in that never answers doesn't block the next one", async () => {
  setSignInWaitMs(5);
  try {
    void signInUnlessPaused(fakeKv(), "stuck", () => new Promise(() => {}));
    await assert.rejects(signInUnlessPaused(fakeKv(), "stuck", async () => S), /taking too long/);
    assert.equal(await signInUnlessPaused(fakeKv(), "stuck", async () => S), S);
  } finally { setSignInWaitMs(30_000); }
});

test("only a refused password suggests reconnecting", () => {
  assert.doesNotMatch(friendlyError(new SignInError("RACGP is limiting sign-ins right now.")), /Reconnect|password/);
  assert.match(friendlyError(new SignInError("Not accepted.", true)), /tap Reconnect/);
});

test("the store is sent nothing about the user", async () => {
  const real = globalThis.fetch, sent: unknown[] = [];
  globalThis.fetch = (async (...a: unknown[]) => { sent.push(a); return new Response(JSON.stringify(PACK)); }) as typeof fetch;
  try { await getPack(fakeKv()); } finally { globalThis.fetch = real; }
  assert.deepEqual(sent, [["https://mycpd-store.dmacwalter.workers.dev/v1/pack"]]);
});
