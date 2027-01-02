// myCPD's form for 2027 on: a title of its own, an activity type and a declaration. Made-up entries only.
import { mock, test } from "node:test";
import assert from "node:assert/strict";
import { TOOLS, type Ctx } from "../src/tools";
import { approveRoute, withApproval } from "../src/approve";
import { canSaveNewForm } from "../src/mycpd";
import { DECLARATION, DECLARATION_LINE, toMyCpdDate } from "../src/rules";
import { decide, getApproval } from "../src/store";
import { PACK } from "./racgp-calls";
import { memoryKv } from "./memory-kv";

mock.timers.enable({ apis: ["Date"], now: Date.parse("2027-01-02T02:00:00Z") });
const D = "2027-01-02";
const NEW = { ...PACK, queries: { ...PACK.queries,
  saveQuickLog: "mutation saveQuickLog($activitydetails: String, $agreedToDeclaration: Boolean) { saveQuickLogActivity(activitydetails: $activitydetails, agreedToDeclaration: $agreedToDeclaration) { activitykey title } }",
  activityByKey: PACK.queries.activityByKey.replace("title }", "title activity_details agreedtoDeclaration }"),
  listActivities: PACK.queries.listActivities.replace("{ x }", "{ title activity_details }") } };
const DRAFT = { title: "Made-up hypoxia lecture", activity_type: "Course", date: D, ea_hours: 1, notes: "Made-up notes." };

function setup(pack: any = NEW) {
  const kv = memoryKv({ "racgp:query_pack:v3": pack, "profile:M1": { role: "AVMO" }, "rules:live": { failed: true } });
  const rows = new Map<string, any>(), sent: any[] = [];
  globalThis.fetch = (async (_u: any, init: any = {}) => {
    if (init.method === "PUT") return new Response("", { status: 201 });
    const { operationName: op, variables: v } = JSON.parse(init.body);
    if (op === "listActivities") return Response.json({ data: { getMemberActivities: { items: [...rows.values()], nextToken: null } } });
    if (op === "activityByKey") return Response.json({ data: { getMemberActivityByKey: rows.get(v.activitykey) ?? null } });
    if (op === "uploadUrls") return Response.json({ data: { getGeneratedUrlToUploadMemberAttachments: v.attachments.map((a: any) => ({ ...a, retrieval_key: "r", url: "https://files.test/up" })) } });
    if (op !== "saveQuickLog") throw new Error(`unexpected ${op}`);
    sent.push({ type: v.title, title: v.activitydetails, agreed: v.agreedToDeclaration });
    const key = v.activitykey ?? `new${sent.length}`;
    rows.set(key, { ...v, activitykey: key, activity_details: v.activitydetails, agreedtoDeclaration: v.agreedToDeclaration, history_record_type: "QUICK_LOG" });
    return Response.json({ data: { saveQuickLogActivity: { activitykey: key, title: v.title } } });
  }) as typeof fetch;
  const c: Ctx = { kv, origin: "https://x.test", ua: "UA", memberId: "M1", session: async () => ({ accessToken: "AT", memberId: "M1", expiresAt: 9e12 }) };
  const from = (tools: typeof TOOLS) => (name: string, a: any = {}) => tools.find((t) => t.name === name)!.run(a, c) as Promise<any>;
  return { kv, rows, sent, run: from(TOOLS), phone: from(withApproval(TOOLS)) };
}

test("a 2027 entry needs a type and the user's agreement, then saves both", async () => {
  const { sent, run } = setup();
  const { activity_type: _t, ...noType } = DRAFT;
  assert.match((await run("check_draft", noType)).errors.join(), /activity_type/);
  assert.equal((await run("check_draft", DRAFT)).declaration, DECLARATION_LINE);
  assert.match((await run("quick_log", { ...noType, declaration_agreed: true })).errors.join(), /activity_type/);
  for (const said of [undefined, false, "yes"]) assert.equal((await run("quick_log", { ...DRAFT, declaration_agreed: said })).declaration, DECLARATION);
  assert.match((await run("quick_log", { ...DRAFT, notes: "", declaration_agreed: true })).errors.join(), /notes or evidence/);
  assert.deepEqual(sent, []);
  const r = await run("quick_log", { ...DRAFT, declaration_agreed: true });
  assert.deepEqual([r.saved, r.title], [true, DRAFT.title]);
  assert.deepEqual(sent, [{ type: "Course", title: DRAFT.title, agreed: true }]);
  const again = await run("check_draft", DRAFT);
  assert.match(again.warnings.join(), /Possible duplicate/);
  assert.equal(again.declaration, undefined); // the line comes once a year
  assert.match(again.declaration_next, /Declare and save\?/);
  assert.equal((await run("quick_log", DRAFT)).declaration, DECLARATION); // but every save needs the user's yes
  assert.equal(sent.length, 1);
  mock.timers.setTime(Date.parse("2028-01-05T02:00:00Z"));
  assert.equal((await run("check_draft", { ...DRAFT, date: "2028-01-04" })).declaration, DECLARATION_LINE);
  mock.timers.setTime(Date.parse("2027-01-02T02:00:00Z"));
});

test("editing, attaching and tagging keep the title, type and declaration", async () => {
  const { sent, run } = setup();
  const { key } = await run("quick_log", { ...DRAFT, declaration_agreed: true });
  const x = await run("get_activity", { key });
  assert.deepEqual([x.title, x.activity_type, x.declaration_agreed], [DRAFT.title, "Course", true]);
  assert.equal((await run("update_activity", { key, notes: "Made-up, changed." })).saved, false);
  assert.equal((await run("update_activity", { key, notes: "Made-up, changed.", declaration_agreed: true })).saved, true);
  assert.equal((await run("attach_file", { key, name: "a.pdf", base64: btoa("x") })).attached, true);
  assert.equal((await run("tag_avmo", { mode: "apply", year: 2027, keys: [key] })).results[0].result, "done");
  const same = { type: "Course", title: DRAFT.title, agreed: true };
  assert.deepEqual(sent, [same, same, same, { ...same, title: `AVMO: ${DRAFT.title}` }]);
});

test("an entry nobody agreed to the declaration for isn't marked as agreed by attaching a file", async () => {
  const { rows, sent, run } = setup();
  rows.set("k", { activitykey: "k", date: toMyCpdDate(D), title: "Course", activity_details: "Made-up talk", agreedtoDeclaration: false, cpd_types: [{ type: "EA", hours: 1 }], history_record_type: "QUICK_LOG", description: "n" });
  await run("attach_file", { key: "k", name: "a.pdf", base64: btoa("x") });
  assert.deepEqual(sent, [{ type: "Course", title: "Made-up talk", agreed: false }]);
});

test("on a phone app the helper words the draft, the link and the saved message itself", async () => {
  const { kv, run, phone } = setup();
  const d = { ...DRAFT, rp_hours: 1.5, program_levels: ["EP"] }, r = await phone("check_draft", d);
  assert.equal(r.reply, `Here's your entry for Saturday 2 January 2027:\n\n**Made-up hypoxia lecture**\n1 hour of educational activities (EA) and 1.5 hours of reviewing performance (RP), logged as "Course". It counts towards Professionalism and Ethical Practice.\n\nMade-up notes.\n\nI've written the notes up from what you told me. Anything you didn't say is only a suggestion, so change or cut whatever isn't right.\n\nHappy with it? Say yes and I'll give you the link to save it, or tell me what to change.`);
  assert.deepEqual([r.declaration, r.declaration_next], [undefined, undefined]); // it's on the page, word for word
  const held = await phone("quick_log", d);
  assert.ok(held.reply.includes(held.link) && held.reply.includes('tap "Declare and save"'));
  await decide(kv, held.approval_id, "yes");
  assert.match((await phone("finish_approved", { approval_id: held.approval_id })).reply, /^That's saved in myCPD: Made-up hypoxia lecture, Saturday 2 January 2027\. If you've got a certificate/);
  assert.match((await phone("check_draft", d)).reply, /you already have "Made-up hypoxia lecture" on that day/);
  assert.match((await phone("get_rules")).in_this_app, /friendly colleague/);
  for (const t of ["check_draft", "get_rules"]) { const x = await run(t, d); assert.deepEqual([x.reply, x.in_this_app], [undefined, undefined], t); } // Claude's are as they were
});

test("on a phone app the page shows the declaration, and the tap is the agreement", async () => {
  const { kv, sent, phone } = setup();
  const held = await phone("quick_log", DRAFT);
  assert.equal(held.needs_approval, true);
  const shown = (await getApproval(kv, held.approval_id))!;
  assert.equal(shown.button, "Declare and save");
  const page = await (await approveRoute(new Request(held.link), kv, (b) => new Response(b)))!.text();
  assert.match(page, /<details>.*Read it in full.*Quality Assurance Assessment/s);
  assert.ok(shown.rows.some(([, v, more]) => v.includes("Tapping the button makes that declaration") && more === DECLARATION) && shown.rows.some(([k, v]) => k === "Activity type" && v === "Course"));
  assert.deepEqual(sent, []);
  await decide(kv, held.approval_id, "yes");
  assert.equal((await phone("finish_approved", { approval_id: held.approval_id })).saved, true);
  assert.deepEqual(sent, [{ type: "Course", title: DRAFT.title, agreed: true }]);
  const next = (await getApproval(kv, (await phone("quick_log", { ...DRAFT, title: "Another made-up lecture" })).approval_id))!;
  assert.deepEqual([next.button, next.rows.at(-1)![1]], ["Declare and save", "Tapping the button makes the same declaration as before."]);
});

test("until the store knows the form, the user gets the myCPD link and nothing is saved", async () => {
  assert.deepEqual([canSaveNewForm(PACK), canSaveNewForm(NEW)], [false, true]);
  const { sent, run, phone } = setup(PACK);
  for (const go of [run, phone]) {
    const r = await go("quick_log", { ...DRAFT, declaration_agreed: true });
    const q = new URL(r.link).searchParams;
    assert.deepEqual([r.saved, r.needs_approval, q.get("activity_details"), q.get("logName"), q.has("agreedToDeclaration")], [false, undefined, DRAFT.title, "Course", false]);
  }
  assert.deepEqual(sent, []);
});

test("in January and February, progress says when it guessed the year", async () => {
  const { run } = setup();
  const inner = globalThis.fetch;
  globalThis.fetch = (async (u: any, init: any) => /"(requirements|getRequirements\w*|pdp|getPdp\w*)"/i.test(JSON.stringify(JSON.parse(init.body).operationName)) ? Response.json({ data: {} }) : inner(u, init)) as typeof fetch;
  assert.match((await run("progress")).year_note, /year 2026/);
  assert.equal((await run("progress", { year: 2027 })).year_note, undefined);
});
