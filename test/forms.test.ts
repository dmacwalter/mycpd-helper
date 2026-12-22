// Blank official forms: the RACGP token is shown to the store once, then only
// the shared pass. Run through the real tool with a fake store.
import { test } from "node:test";
import assert from "node:assert/strict";
import { TOOLS, type Ctx } from "../src/tools";
import { getDownload } from "../src/store";

class FakeKv {
  m = new Map<string, { v: any; metadata?: any }>();
  async get(k: string, t?: string) { const v = this.m.get(k)?.v ?? null; return v && t === "json" ? JSON.parse(v) : v; }
  async getWithMetadata(k: string) { const e = this.m.get(k); return { value: e?.v ?? null, metadata: e?.metadata ?? null }; }
  async put(k: string, v: any, o: any = {}) { this.m.set(k, { v, metadata: o.metadata }); }
}
const ctx = (kv: FakeKv, session: Ctx["session"] = async () => ({ accessToken: "RACGP", memberId: "M1", expiresAt: 9e12 })): Ctx =>
  ({ kv: kv as unknown as KVNamespace, origin: "https://x.test", ua: "UA", memberId: "M1", session });
const run = (a: any, c: Ctx) => TOOLS.find((t) => t.name === "blank_forms")!.run(a, c) as Promise<any>;

function fakeStore() {
  const s = { pass: "forms_one", seen: [] as string[], have: true };
  globalThis.fetch = (async (u: any, init: any = {}) => {
    const path = new URL(String(u)).pathname, auth = init.headers?.Authorization;
    s.seen.push(`${path} ${auth}`);
    if (path === "/v1/forms-pass") return auth === "Bearer RACGP" ? Response.json({ pass: s.pass }) : new Response("", { status: 401 });
    if (auth !== "Bearer " + s.pass) return new Response("", { status: 401 });
    return s.have ? new Response("FORM", { headers: { "Content-Type": "application/pdf" } }) : new Response("", { status: 404 });
  }) as typeof fetch;
  return s;
}

test("the token is shown once, then only the pass, and the links work", async () => {
  const s = fakeStore(), kv = new FakeKv();
  const r = await run({ layout: "iam", year: 2026 }, ctx(kv));
  assert.deepEqual(r.official_blank_forms.map((f: any) => f.form), ["IAM coversheet", "IAM CPD log"]);
  const id = r.official_blank_forms[0].link.split("/files/")[1].split("/")[0];
  assert.equal(new TextDecoder().decode((await getDownload(kv as any, id))!.data as ArrayBuffer), "FORM");
  await run({ layout: "serco_ahs", year: 2026 }, ctx(kv, async () => { throw new Error("no sign-in needed"); }));
  assert.deepEqual(s.seen.filter((x) => x.includes("RACGP")), ["/v1/forms-pass Bearer RACGP"]);
  assert.equal(s.seen.length, 5);
});

test("a withdrawn pass means one new check", async () => {
  const s = fakeStore(), kv = new FakeKv();
  await run({ layout: "iam" }, ctx(kv));
  s.pass = "forms_two"; s.seen = [];
  assert.equal((await run({ layout: "iam" }, ctx(kv))).official_blank_forms.length, 2);
  assert.equal(s.seen.filter((x) => x.includes("RACGP")).length, 1);
});

test("no forms for that year, or no store: a note, not an error", async () => {
  const s = fakeStore(); s.have = false;
  assert.match((await run({ layout: "ahs", year: 2031 }, ctx(new FakeKv()))).forms_note, /Serco/);
  globalThis.fetch = (async () => { throw new TypeError("network"); }) as typeof fetch;
  assert.match((await run({ layout: "iam" }, ctx(new FakeKv()))).forms_note, /IAM emails/);
});
