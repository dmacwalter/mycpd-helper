// What happens when RACGP or the storage fails part-way, or is given something
// odd. Everything is made up; nothing real is contacted.
import { textPdf } from "../src/pdf";
import { fileName } from "../src/mycpd";
import { mock, test } from "node:test";
import assert from "node:assert/strict";
import { TOOLS, setKeyWaitMs, type Ctx } from "../src/tools";
import { signIn, SignInError } from "../src/racgp-auth";
import { readFromWebApp } from "../src/racgp-client-id";
import { isRacgpUrl } from "../src/pack";
import { checkDraft, isRealDate, todayBrisbane, toMyCpdDate } from "../src/rules";
import { addYears } from "../src/avmo";
import { addUploadFiles, clearUploadSlot, getDownload, getUploadSlot, newUploadSlot, takeUploadFiles } from "../src/store";
import { PACK } from "./racgp-calls";
import { memoryKv } from "./memory-kv";

// A fixed day on myCPD's old form; new-form.test.ts covers 2027.
mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-12-31T02:00:00Z") });
const D = "2026-12-31", Y = Number(D.slice(0, 4));
setKeyWaitMs(0);
const row = (key: string, title: string, description = "") => ({ activitykey: key, date: toMyCpdDate(D), title, hours: 1, cpd_types: [{ type: "EA", hours: 1 }], history_record_type: "QUICK_LOG", description, program_levels: [], attachments: [] as any[] });

/** A myCPD holding these entries. down(op, savesSoFar) makes a request fail. */
function setup(entries: any[], down: (op: string, saves: number) => boolean = () => false, profile: any = { role: "RAVMO", acasm: "fellow" }) {
  const rows = new Map(entries.map((x) => [x.activitykey, x])), asked: string[] = [];
  let saves = 0;
  globalThis.fetch = (async (_u: any, init: any = {}) => {
    if (init.method === "PUT") return new Response("", { status: 201 });
    const { operationName: op, variables: v } = JSON.parse(init.body);
    asked.push(op);
    if (down(op, saves)) return new Response("busy", { status: 503 });
    const data = op === "listActivities" ? { getMemberActivities: { items: v.cycleName === String(Y) ? [...rows.values()] : [], nextToken: null } }
      : op === "activityByKey" ? { getMemberActivityByKey: rows.get(v.activitykey) ?? null }
      : op === "batchActivities" ? Object.fromEntries(Object.keys(v).filter((k) => /^k\d+$/.test(k)).map((k) => ["a" + k.slice(1), rows.get(v[k]) ?? null]))
      : op === "uploadUrls" ? { getGeneratedUrlToUploadMemberAttachments: v.attachments.map((a: any) => ({ ...a, retrieval_key: "r", url: "https://files.test/up" })) }
      : op === "saveQuickLog" ? (saves++, rows.set(v.activitykey ?? "new", { ...v, activitykey: v.activitykey ?? "new", history_record_type: "QUICK_LOG" }), { saveQuickLogActivity: { activitykey: v.activitykey ?? "x#self_recorded", title: v.title } })
      : op === "pdp" ? { getPdpDetails: null } : assert.fail(op);
    return Response.json({ data });
  }) as typeof fetch;
  const kv = memoryKv({ "racgp:query_pack:v3": PACK, "profile:M1": profile, "rules:live": { failed: true } });
  const c: Ctx = { kv, origin: "https://x.test", ua: "UA", memberId: "M1", session: async () => ({ accessToken: "AT", memberId: "M1", expiresAt: 9e12 }) };
  return { kv, rows, asked, run: (name: string, a: any = {}) => TOOLS.find((t) => t.name === name)!.run(a, c) as Promise<any> };
}

test("an entry that was saved is never reported as an error", async () => {
  const { rows, run } = setup([], (op, saves) => op === "listActivities" && saves > 0);
  const r = await run("quick_log", { title: "Made-up lecture", date: D, ea_hours: 1 });
  assert.deepEqual([r.saved, r.key, rows.size], [true, "x#self_recorded", 1]);
  assert.match(r.key_note, /Temporary key/);
});

test("a list that fails once after the save doesn't lose the real key", async () => {
  let failed = false;
  const { run } = setup([], (op, saves) => op === "listActivities" && saves > 0 && !failed && (failed = true));
  assert.equal((await run("quick_log", { title: "Made-up lecture", date: D, ea_hours: 1 })).key, "new");
});

test("edits, attachments and tags that can't be read back say they were saved", async () => {
  const make = () => setup([row("k1", "Made-up hypoxia lecture")], (op, saves) => op === "activityByKey" && saves > 0);
  const edit = await make().run("update_activity", { key: "k1", notes: "New." });
  assert.deepEqual([edit.saved, edit.after.notes], [true, "New."]);
  assert.match(edit.read_back, /Don't save it again/);
  const file = await make().run("attach_file", { key: "k1", name: "a.pdf", base64: btoa("x") });
  assert.equal(file.attached, true);
  assert.match(file.read_back, /Don't save it again/);
  const tag = await make().run("tag_avmo", { mode: "apply", year: Y, keys: ["k1"] });
  assert.equal(tag.results[0].result, "check");
});

test("a save that fails is still an error", async () => {
  const { run } = setup([], (op) => op === "saveQuickLog");
  await assert.rejects(run("quick_log", { title: "Made-up lecture", date: D, ea_hours: 1 }), /HTTP 503/);
});

test("a bad date is refused before myCPD is asked for anything", async () => {
  const { asked, run } = setup([]);
  for (const date of ["soon", `${Y}-02-31`]) assert.match((await run("quick_log", { title: "Made-up lecture", date, ea_hours: 1 })).errors.join(), /real date/);
  assert.deepEqual(asked, []);
  await assert.rejects(run("casa_progress", { renewed: "2025-02-31" }), /real date/);
});

test("dates and hours that can't exist", () => {
  assert.deepEqual(["2024-02-29", "2026-02-29", "2026-04-31", "2026-13-01", "2026-1-1"].map(isRealDate), [true, false, false, false, false]);
  assert.deepEqual([addYears("2024-02-29", 3), addYears("2024-02-29", 4), addYears("2025-06-30", 3)], ["2027-02-28", "2028-02-29", "2028-06-30"]);
  for (const ea_hours of [Infinity, NaN, true as any]) assert.match(checkDraft({ title: "x", date: D, ea_hours }).errors.join(), /EA hours must be/);
});

test("the ACAsM summary reads notes 20 at a time and says how many it couldn't", async () => {
  const many = Array.from({ length: 60 }, (_, i) => row(`k${i}`, `Made-up session ${i}`, `Note ${i}.`));
  const ok = setup(many), r = await ok.run("acasm_summary", { layout: "annual", year: Y, notes: { k0: "Mine." } });
  assert.deepEqual([ok.asked.filter((x) => x === "batchActivities").length, ok.asked.includes("activityByKey"), r.entries, r.notes_missing], [3, false, 60, undefined]);
  const csv = new TextDecoder().decode((await getDownload(ok.kv, r.csv.split("/files/")[1].split("/")[0]))!.data);
  assert.ok(csv.includes('"Mine."') && !csv.includes('"Note 0."') && csv.includes('"Note 59."'));
  const bad = setup(many, (op) => op === "batchActivities" || op === "activityByKey");
  assert.equal((await bad.run("acasm_summary", { layout: "annual", year: Y })).notes_missing, 60);
  assert.ok(bad.asked.length < 50);
});

test("two uploads at once to one link keep both files", async () => {
  const kv = memoryKv(), id = await newUploadSlot(kv, "M1"), start = (await getUploadSlot(kv, id))!;
  const file = (name: string) => ({ name, type: "application/pdf", data: new TextEncoder().encode(name).buffer as ArrayBuffer });
  const old = structuredClone(start); // the second request read the list before the first one finished
  await addUploadFiles(kv, id, start, [file("a.pdf"), file("b.pdf")]);
  const slot = await addUploadFiles(kv, id, old, [file("c.pdf")]);
  const got = await takeUploadFiles(kv, id, slot);
  assert.deepEqual(got.map((f) => [f.name, new TextDecoder().decode(f.data)]), ["a.pdf", "b.pdf", "c.pdf"].map((n) => [n, n]));
  await clearUploadSlot(kv, id, slot);
  assert.equal([...kv.m.keys()].length, 0);
});

test("several files in one upload write the link's list once, and wait if storage says too soon", async () => {
  const kv = memoryKv(), id = await newUploadSlot(kv, "M1"), slot = (await getUploadSlot(kv, id))!, put = kv.put.bind(kv);
  let lists = 0;
  kv.put = (async (k: string, ...rest: any[]) => { if (k === `upload:${id}` && ++lists === 1) throw new Error("KV PUT failed: 429 Too Many Requests"); return (put as any)(k, ...rest); }) as any;
  const f = { name: "a.pdf", type: "application/pdf", data: new ArrayBuffer(1) };
  assert.equal((await addUploadFiles(kv, id, slot, [f, f, f])).files.length, 3);
  assert.equal(lists, 2);
});

test("files uploaded to a link made before 0.7.4 are still found", async () => {
  const kv = memoryKv(), id = "x".repeat(24), slot = { member: "M1", created: Date.now(), files: [{ name: "a.pdf", type: "t", size: 1 }] };
  await kv.put(`upload:${id}:0`, new ArrayBuffer(1));
  assert.equal((await takeUploadFiles(kv, id, slot)).length, 1);
});

// ---------- sign-in ----------

const J = (body: unknown, status = 200) => Response.json(body, { status });
/** RACGP's fallback sign-in: introspect answers first, then the password step. */
function okta(steps: Record<string, () => Response>) {
  globalThis.fetch = (async (u: any) => {
    const path = new URL(String(u)).pathname, hit = Object.keys(steps).find((k) => path.endsWith(k));
    return hit ? steps[hit]() : path.endsWith("/authn") ? J({}, 403) : path.endsWith("/interact") ? J({ interaction_handle: "h" }) : assert.fail(path);
  }) as typeof fetch;
}
const failure = async () => { try { await signIn("u", "p", { clientId: "c" }); } catch (e) { assert.ok(e instanceof SignInError, String(e)); return e; } return assert.fail("signed in"); };
const said = (message: string) => ({ messages: { value: [{ message }] } });
const identify = () => J({ stateHandle: "s", remediation: { value: [{ name: "identify", href: "https://okta.racgp.org.au/idp/idx/identify", value: [{ name: "credentials" }] }] } });

test("sign-in pauses for a refused password, not for a fault before it was sent", async () => {
  okta({ "/introspect": () => J(said("The session has expired."), 401) });
  assert.equal((await failure()).rejected, false);
  okta({ "/introspect": identify, "/identify": () => J(said("Unable to sign in"), 401) });
  assert.equal((await failure()).rejected, true);
  okta({ "/introspect": identify, "/identify": () => J(said("Something we don't recognise")) });
  assert.equal((await failure()).rejected, true); // unsure, so on the safe side
});

test("a busy or broken RACGP sign-in gets a plain answer and no pause", async () => {
  for (const [steps, want] of [
    [{ "/introspect": identify, "/identify": () => J({}, 429) }, /limiting sign-ins/],
    [{ "/introspect": identify, "/identify": () => J(said("Internal error"), 500) }, /isn't working right now \(500\)/],
    [{ "/introspect": () => new Response("<html>") }, /isn't working right now/],
    [{ "/authn": () => new Response("<html>") }, /isn't working right now/],
    [{ "/authn": () => J({ status: "SUCCESS", sessionToken: "t" }), "/authorize": () => new Response(null, { status: 302, headers: { Location: "/error?x=1" } }) }, /didn't complete/],
  ] as [Record<string, () => Response>, RegExp][]) {
    okta(steps);
    const e = await failure();
    assert.match(e.message, want);
    assert.equal(e.rejected, false);
  }
});

test("a locked account or expired password is named, and isn't tried again", async () => {
  for (const [status, want] of [["LOCKED_OUT", /locked/], ["PASSWORD_EXPIRED", /expired/]] as const) {
    okta({ "/authn": () => J({ status }) });
    const e = await failure();
    assert.match(e.message, want);
    assert.equal(e.rejected, true);
  }
  okta({ "/authn": () => J({ status: "MFA_REQUIRED" }) });
  assert.match((await failure()).message, /MFA/);
  okta({ "/authn": () => J({}, 502), "/interact": () => assert.fail("the password would go a second way") });
  assert.match((await failure()).message, /isn't working right now \(502\)/);
});

test("signs and accents in a reflection survive the PDF", () => {
  const pdf = Buffer.from(textPdf("Caf\u00e9", "SpO\u2082 \u2265 94% at 37\u00b0C\n\u2022\tGiven 5 \u03bcg, then \u2264 2 \u6f22")).toString("latin1");
  for (const t of ["Caf\u00e9", "SpO2 >= 94% at 37\u00b0C", "- Given 5 \u00b5g, then <= 2 ?"]) assert.ok(pdf.includes(`(${t}) Tj`), t);
  assert.equal(pdf.indexOf("xref\n"), Number(/startxref\n(\d+)/.exec(pdf)![1])); // offsets count bytes
});

test("a file name with a stray % doesn't stop an entry opening", () => {
  assert.deepEqual([fileName("50% done.pdf"), fileName("a%20b.pdf"), fileName(null)], ["50% done.pdf", "a b.pdf", ""]);
});

test("a myCPD website that's down isn't reported as changed", async () => {
  globalThis.fetch = (async () => new Response("down", { status: 503 })) as typeof fetch;
  await assert.rejects(readFromWebApp("UA"), /isn't answering properly \(HTTP 503\)/);
});

test("RACGP addresses are checked as strictly as in Home Assistant", () => {
  assert.ok(isRacgpUrl("https://api.racgp.org.au/v1/graphql"));
  for (const u of ["https://api.racgp.org.au/x?y=1", "https://api.racgp.org.au/x#y", "https://api.racgp.org.au/%2e", "https://API.racgp.org.au/x", "https://evilracgp.org.au/", "https://a.test\\@racgp.org.au/", null])
    assert.equal(isRacgpUrl(u), false, String(u));
});
