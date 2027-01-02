// quick_log's temporary key and the check_draft fixes, run through the real
// tools with a fake myCPD (fetch) and an in-memory KV.
import { mock, test } from "node:test";
import assert from "node:assert/strict";
import { TOOLS, setKeyWaitMs, type Ctx } from "../src/tools";
import { checkDraft, plrMentioned, aiTells, todayBrisbane, toMyCpdDate } from "../src/rules";
import { findNewKey, isProvisionalKey } from "../src/keys";
import { PACK } from "./racgp-calls";

// A fixed day on myCPD's old form; new-form.test.ts covers 2027.
mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-12-31T02:00:00Z") });
const D = "2026-12-31";
const TEMP = "23-50#completed#00000000-0000-4000-8000-000000000001#self_recorded";
const REAL = "23-50#completed#10000001";
setKeyWaitMs(0);

class FakeKv {
  m = new Map<string, string>();
  async get(k: string, type?: string) { const v = this.m.get(k); return v === undefined ? null : type === "json" ? JSON.parse(v) : v; }
  async put(k: string, v: string) { this.m.set(k, v); }
  async delete(k: string) { this.m.delete(k); }
}

/** myCPD as seen on 20 Dec 2026: the save answers with a temporary key, the list
 * shows that temporary key for a while and then the real one, and the
 * temporary key can't be opened. */
function fakeMyCpd(tempLists: number) {
  const rows = new Map<string, any>([["k1", { activitykey: "k1", date: toMyCpdDate(D), title: "Hypoxia lecture", hours: 1, cpd_types: [{ type: "EA", hours: 1 }], history_record_type: "QUICK_LOG", description: "", program_levels: [], attachments: [] }]]);
  let pending: any = null;
  const answer = (op: string, v: any): { data?: any; errors?: any[] } => {
    if (op === "listActivities") {
      if (pending && tempLists > 0) { tempLists--; return { data: { getMemberActivities: { items: [...rows.values(), { ...pending, activitykey: TEMP }], nextToken: null } } }; }
      if (pending) { rows.set(REAL, { ...pending, activitykey: REAL }); pending = null; }
      return { data: { getMemberActivities: { items: [...rows.values()], nextToken: null } } };
    }
    if (op === "activityByKey") {
      const r = rows.get(v.activitykey);
      return r ? { data: { getMemberActivityByKey: r } } : { errors: [{ message: `Activity ${v.activitykey} is not found` }] };
    }
    if (op === "saveQuickLog") {
      const row = { date: v.date, title: v.title, hours: v.hours, cpd_types: v.cpd_types, history_record_type: "QUICK_LOG", description: v.description, program_levels: v.program_levels, attachments: v.attachments };
      if (v.activitykey) { Object.assign(rows.get(v.activitykey), row); return { data: { saveQuickLogActivity: { activitykey: v.activitykey, title: v.title } } }; }
      pending = row;
      return { data: { saveQuickLogActivity: { activitykey: TEMP, title: v.title } } };
    }
    if (op === "deleteQuickLog") { rows.delete(v.activitykey); return { data: {} }; }
    throw new Error(`unexpected ${op}`);
  };
  globalThis.fetch = (async (_url: any, init: any = {}) => {
    const body = JSON.parse(init.body);
    return new Response(JSON.stringify(answer(body.operationName, body.variables)), { status: 200 });
  }) as typeof fetch;
  return rows;
}

async function ctx(role = "MO"): Promise<Ctx> {
  const kv = new FakeKv();
  await kv.put("racgp:query_pack:v3", JSON.stringify(PACK));
  await kv.put("profile:M1", JSON.stringify({ role }));
  return { kv: kv as unknown as KVNamespace, origin: "https://x.test", ua: "UA", memberId: "M1", session: async () => ({ accessToken: "AT", memberId: "M1", expiresAt: 9e12 }) };
}
const run = (name: string, a: any, c: Ctx) => TOOLS.find((t) => t.name === name)!.run(a, c) as Promise<any>;

test("quick_log returns the real key, not the temporary one the list shows first", async () => {
  fakeMyCpd(2);
  const c = await ctx();
  const r = await run("quick_log", { title: "Prescribing governance webinar", date: D, ea_hours: 1 }, c);
  assert.equal(r.key, REAL);
  assert.equal(r.key_note, undefined);
  const u = await run("update_activity", { key: r.key, notes: "Reworded." }, c);
  assert.equal(u.saved, true);
  assert.equal(u.after.notes, "Reworded.");
});

test("a temporary key works in every tool once the real one shows", async () => {
  const rows = fakeMyCpd(6);
  const c = await ctx();
  const r = await run("quick_log", { title: "Prescribing governance webinar", date: D, ea_hours: 1 }, c);
  assert.equal(r.key, TEMP);
  assert.match(r.key_note, /Temporary key/);
  const u = await run("update_activity", { key: TEMP, notes: "Reworded." }, c);
  assert.equal(u.key, REAL);
  assert.equal((await run("get_activity", { key: TEMP }, c)).notes, "Reworded.");
  const chk = await run("check_draft", { key: TEMP, title: "Prescribing governance webinar", date: D, ea_hours: 1 }, c);
  assert.equal(chk.checked_as, "edit");
  assert.ok(!chk.warnings.some((w: string) => w.includes("duplicate")));
  assert.equal((await run("delete_activity", { key: TEMP, title: "Prescribing governance webinar" }, c)).deleted, true);
  assert.ok(!rows.has(REAL));
});

test("an unknown temporary key gets a clear error", async () => {
  fakeMyCpd(0);
  await assert.rejects(run("update_activity", { key: "23-50#completed#deadbeef#self_recorded", notes: "x" }, await ctx()), /temporary key/);
});

test("check_draft with key checks an edit and doesn't call the entry its own duplicate", async () => {
  fakeMyCpd(0);
  const c = await ctx();
  const plain = await run("check_draft", { title: "Hypoxia lecture", date: D, ea_hours: 1 }, c);
  assert.ok(plain.warnings.some((w: string) => w.includes("duplicate")));
  const edit = await run("check_draft", { key: "k1", title: "Hypoxia lecture", date: D, ea_hours: 1, notes: "Reworded." }, c);
  assert.equal(edit.ok, true);
  assert.ok(!edit.warnings.some((w: string) => w.includes("duplicate")));
});

test("check_draft always reports the notes length", () => {
  const ok = checkDraft({ title: "X", date: D, ea_hours: 1, notes: "a".repeat(1000) });
  assert.equal(ok.notes_length, 1000);
  assert.equal(ok.notes_limit, 1000);
  assert.equal("notes_over_by" in ok, false);
  const long = checkDraft({ title: "X", date: D, ea_hours: 1, notes: "a".repeat(1049) });
  assert.equal(long.ok, false);
  assert.equal(long.notes_over_by, 49);
});

test("PLR codes, full names and topic words count as mentions", () => {
  for (const notes of ["EP: prescribing governance, scope of practice, supervision obligations.", "Professionalism and ethical practice: what I can sign off.", "Consent for minors."]) {
    assert.ok(plrMentioned("EP", notes), notes);
    assert.ok(!checkDraft({ title: "X", date: D, ea_hours: 1, program_levels: ["EP"], notes }).warnings.some((w) => w.startsWith("EP is ticked")));
  }
  assert.ok(plrMentioned("CSP", "CSP: Aboriginal health workers") && plrMentioned("CSP", "Culturally safe practice"));
  assert.ok(plrMentioned("HI", "HI: cost barriers") && plrMentioned("HI", "Health inequities in remote towns"));
  assert.ok(!plrMentioned("EP", "Asthma inhaler technique update."));
  assert.ok(!plrMentioned("HI", "this was a hit"));
});

test("AI-sounding phrases are flagged, plain notes aren't", () => {
  assert.deepEqual(aiTells("This webinar provided invaluable insights \u2014 it deepened my understanding of governance."), ["em dash", "invaluable", "enhanced my understanding"]);
  assert.deepEqual(aiTells("Webinar on prescribing governance. Checked my scope with the practice manager after."), []);
  assert.ok(checkDraft({ title: "X", date: D, ea_hours: 1, notes: "Furthermore, a crucial update." }).warnings.some((w) => w.includes("AI-written")));
});

test("email_search_hints adds aviation senders only for aviation roles", async () => {
  fakeMyCpd(0);
  const mo = await run("email_search_hints", {}, await ctx("MO"));
  for (const s of ["racgp.org.au", "acrrm.org.au", "thinkgp.com.au", "avant.org.au", "gpsa.org.au"]) assert.ok(JSON.stringify(mo.search_senders).includes(s), s);
  assert.ok(!JSON.stringify(mo).includes("casa.gov.au"));
  assert.ok(mo.never_quick_log.some((x: any) => x.from === "mailer@racgp.org.au"));
  const avmo = await run("email_search_hints", {}, await ctx("AVMO"));
  for (const s of ["casa.gov.au", "asam.org.au", "acasm.org.au"]) assert.ok(JSON.stringify(avmo.search_senders).includes(s), s);
});

test("temporary keys are recognised", () => {
  assert.ok(isProvisionalKey(TEMP) && !isProvisionalKey(REAL));
  assert.equal(findNewKey([{ key: TEMP, date: D, title: "T" }, { key: REAL, date: D, title: "T" }], { date: D, title: "T", before: [] }), REAL);
});
