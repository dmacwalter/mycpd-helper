// Every tool that changes something, one after another on a made-up myCPD that
// remembers what was saved. Nothing real is contacted.
import { mock, test } from "node:test";
import assert from "node:assert/strict";
import { TOOLS, setKeyWaitMs, type Ctx } from "../src/tools";
import { addUploadFiles, getSettings, getTags, getUploadSlot } from "../src/store";
import { todayBrisbane, toMyCpdDate } from "../src/rules";
import { PACK } from "./racgp-calls";
import { memoryKv } from "./memory-kv";

// A fixed day on myCPD's old form; new-form.test.ts covers 2027.
mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-12-31T02:00:00Z") });
const D = "2026-12-31", Y = Number(D.slice(0, 4));
setKeyWaitMs(0);

function setup() {
  const kv = memoryKv({ "racgp:query_pack:v3": PACK, "profile:M1": { role: "AVMO" }, "rules:live": { failed: true } });
  const rows = new Map<string, any>([["prov", { activitykey: "prov", date: toMyCpdDate(D), title: "Aviation webinar from a provider", hours: 1, cpd_types: [{ type: "EA", hours: 1 }], history_record_type: "PROV_ACT" }]]);
  let pdp: any = { pdp_type: "template", pdp_status: "In progress", goals: "Made-up goal", annual_review_and_reflection: "First line.", cpdActivityPlans: [], attachments: [] };
  const uploaded: string[] = [];
  let n = 0;
  globalThis.fetch = (async (_u: any, init: any = {}) => {
    if (init.method === "PUT") { uploaded.push(new TextDecoder().decode(init.body)); return new Response("", { status: 201 }); }
    const { operationName: op, variables: v } = JSON.parse(init.body);
    const missing = () => Response.json({ errors: [{ message: `Activity for  (12345 with key ${v.activitykey}) is not found` }] });
    if (op === "listActivities") return Response.json({ data: { getMemberActivities: { items: [...rows.values()], nextToken: null } } });
    if (op === "activityByKey") return rows.has(v.activitykey) ? Response.json({ data: { getMemberActivityByKey: rows.get(v.activitykey) } }) : missing();
    if (op === "uploadUrls") return Response.json({ data: { getGeneratedUrlToUploadMemberAttachments: v.attachments.map((a: any) => ({ ...a, retrieval_key: "r", url: "https://files.test/up" })) } });
    if (op === "saveQuickLog") {
      const { activitykey, memberid: _m, ...rest } = v, key = activitykey ?? `new${++n}`;
      rows.set(key, { ...rest, activitykey: key, history_record_type: "QUICK_LOG" });
      return Response.json({ data: { saveQuickLogActivity: { activitykey: key, title: v.title } } });
    }
    if (op === "deleteQuickLog") { rows.delete(v.activitykey); return Response.json({ data: {} }); }
    if (op === "pdp") return Response.json({ data: { getPdpDetails: pdp } });
    if (op === "savePdp") { pdp = { ...pdp, ...v.pdp_details, pdp_status: "Submitted" }; return Response.json({ data: { savePdpDetails: pdp } }); }
    throw new Error(`unexpected ${op}`);
  }) as typeof fetch;
  const c: Ctx = { kv, origin: "https://x.test", ua: "UA", memberId: "M1", session: async () => ({ accessToken: "AT", memberId: "M1", expiresAt: 9e12 }) };
  return { kv, rows, uploaded, pdp: () => pdp, run: (name: string, a: any = {}) => TOOLS.find((t) => t.name === name)!.run(a, c) as Promise<any> };
}
const upload = async (kv: KVNamespace, id: string, name: string, text: string) =>
  addUploadFiles(kv, id, (await getUploadSlot(kv, id))!, [{ name, type: "application/pdf", data: new TextEncoder().encode(text).buffer as ArrayBuffer }]);

test("log with evidence, edit, attach, tag, untag and delete", async () => {
  const { kv, rows, uploaded, run } = setup();
  const link = await run("evidence_upload_link");
  await upload(kv, link.upload_id, "Made-up certificate.pdf", "one");
  const draft = { title: "Made-up hypoxia lecture", date: D, ea_hours: 1, program_levels: ["HI"], notes: "Lecture on access to care for remote aircrew." };
  const made = await run("quick_log", { ...draft, upload_id: link.upload_id });
  assert.deepEqual([made.saved, made.evidence, uploaded], [true, ["Made-up certificate.pdf"], ["one"]]);
  assert.equal(await getUploadSlot(kv, link.upload_id), null); // used up
  assert.match((await run("check_draft", draft)).warnings.join(), /Possible duplicate/);

  const key = made.key;
  const edited = await run("update_activity", { key, append_notes: "Will ask earlier.", add_program_levels: ["EP"], rp_hours: 0.5 });
  assert.equal(edited.after.notes, `${draft.notes}\n\nWill ask earlier.`);
  assert.deepEqual([edited.after.types, edited.after.program_levels, edited.after.attachments], [{ RP: 0.5, EA: 1 }, ["HI", "EP"], ["Made-up certificate.pdf"]]);
  assert.equal((await run("update_activity", { key, append_notes: "Will ask earlier." })).saved, false);

  const again = await run("evidence_upload_link");
  await upload(kv, again.upload_id, "Made-up slides.pdf", "two");
  await run("attach_uploads", { key, upload_id: again.upload_id });
  await run("attach_file", { key, name: "note.pdf", base64: btoa("three") });
  const refl = await run("attach_text_document", { key, title: "Reflection", text: "I will ask sooner about hypoxia symptoms." });
  assert.deepEqual(refl.attachments_now, ["Made-up certificate.pdf", "Made-up slides.pdf", "note.pdf", "Reflection - Made-up hypoxia lecture.pdf"]);
  assert.deepEqual(uploaded.slice(1, 3), ["two", "three"]);
  assert.ok((await getSettings(kv, "M1")).reflections?.[key]);

  const tagged = await run("tag_avmo", { mode: "apply", year: Y, keys: [key, "prov", "nope"] });
  assert.deepEqual(tagged.results.map((r: any) => r.result), ["done", "done", "skipped"]);
  assert.equal(rows.get(key).title, "AVMO: Made-up hypoxia lecture");
  assert.deepEqual([rows.get(key).attachments.length, await getTags(kv, "M1")], [4, ["prov"]]);
  const untagged = await run("untag_avmo", { mode: "apply", year: Y, keys: [key, "prov"] });
  assert.deepEqual([untagged.results.map((r: any) => r.result), rows.get(key).title, await getTags(kv, "M1")], [["done", "done"], "Made-up hypoxia lecture", []]);

  assert.equal((await run("delete_activity", { key, title: "Another title" })).deleted, false);
  assert.ok(rows.has(key));
  assert.equal((await run("delete_activity", { key, title: "Made-up hypoxia lecture" })).deleted, true);
  assert.ok(!rows.has(key));
});

test("a bad draft is not saved", async () => {
  const { rows, run } = setup();
  assert.equal((await run("quick_log", { title: "Made-up lecture", date: "2999-01-01", ea_hours: 1 })).saved, false);
  assert.equal(rows.size, 1);
});

test("the PDP is added to, not replaced", async () => {
  const { pdp, run } = setup();
  const r = await run("append_pdp", { text: "Second line." });
  assert.deepEqual([r.saved, r.text_saved, pdp().annual_review_and_reflection, pdp().goals], [true, true, "First line.\n\nSecond line.", "Made-up goal"]);
  assert.equal((await run("append_pdp", { text: "Second line." })).saved, false);
});

test("a wrong key gets a plain answer without the member number", async () => {
  const { run } = setup();
  for (const [tool, extra] of [["get_activity", {}], ["update_activity", { notes: "x" }], ["delete_activity", { title: "x" }], ["attach_file", { name: "a.pdf", base64: btoa("x") }]] as const)
    await assert.rejects(run(tool, { key: "wrong", ...extra }), (e: Error) => /^No Quick Log entry with that key/.test(e.message) && !e.message.includes("12345"));
});
