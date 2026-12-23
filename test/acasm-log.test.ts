// The registrar log book on Cloudflare: the reply when it's made, and the page
// and script it hands over. Sorting is covered by shared-cases.json, and filling
// the workbook by tests_ha/test_acasm_log.py (the same Python code).
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { TOOLS, type Ctx } from "../src/tools";
import { getDownload } from "../src/store";
import { fillRoutes } from "../src/fill-page";
import { ACASM_LOG } from "../src/acasm-log";
import { ACASM_REFERENCE, toMyCpdDate } from "../src/rules";
import { PACK } from "./racgp-calls";
import { memoryKv } from "./memory-kv";

async function make({ acasm = "registrar", store = true } = {}) {
  const asked: string[] = [];
  const kv = memoryKv({ "racgp:query_pack:v2": PACK, "profile:M1": { role: "RAVMO", acasm }, "store:forms_pass": "forms_one" });
  const item = { activitykey: "k1", date: toMyCpdDate("2026-03-01"), title: "AVMO: Made-up course", hours: 1, cpd_types: [{ type: "EA", hours: 1 }], history_record_type: "QUICK_LOG",
    description: `Said "hi" \\n 😀\nACAsM log: course; location: Brisbane`, program_levels: [], attachments: [] };
  globalThis.fetch = (async (u: any, init: any) => {
    if (String(u).includes("/v1/templates/")) {
      asked.push(new URL(String(u)).pathname);
      return store ? new Response("BLANK", { headers: { "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" } }) : new Response("", { status: 404 });
    }
    const op = JSON.parse(init.body).operationName;
    return Response.json({ data: op === "listActivities" ? { getMemberActivities: { items: [item], nextToken: null } } : { a0: item } });
  }) as typeof fetch;
  const c: Ctx = { kv, origin: "https://x.test", ua: "UA", memberId: "M1", session: async () => ({ accessToken: "AT", memberId: "M1", expiresAt: 9e12 }) };
  return { kv, asked, r: await TOOLS.find((t) => t.name === "acasm_logbook")!.run({ year: 2026, mode: "make" }, c) as any };
}

test("make gives a page where the user picks their own log book, and says it stays on their device", async () => {
  const { kv, r } = await make();
  assert.deepEqual([r.made, r.rows], [true, 1]);
  const res = (await fillRoutes(new Request(r.fill.page), kv, (b, status = 200, headers) => new Response(b, { status, headers })))!, html = await res.text();
  assert.match(html, /accept="\.xlsx"/);
  assert.match(html, /Choose the log book you keep on this device/);
  assert.match(html, /Start a new log book/);
  assert.doesNotMatch(html, /Made-up course/); // the entries stay in the script, fetched by the page
});

test("the blank is asked for and offered only when the profile says registrar", async () => {
  const blanks = async ({ kv, r }: any) => (await kv.get("fill:" + r.fill.page.split("/fill/")[1], "json")).blanks;
  const reg = await make(), [b] = await blanks(reg);
  assert.deepEqual(reg.asked, ["/v1/templates/acasm_log/2026"]);
  assert.equal(new TextDecoder().decode((await getDownload(reg.kv, b.link.split("/files/")[1].split("/")[0]))!.data as ArrayBuffer), "BLANK");
  const fellow = await make({ acasm: "fellow" });
  assert.deepEqual([fellow.asked, await blanks(fellow)], [[], []]);
  assert.match(fellow.r.fill.no_blank, /own copy from ACAsM/);
  const none = await make({ store: false }); // the store hasn't got it: the page still works with their own
  assert.deepEqual([none.r.made, await blanks(none)], [true, []]);
});

test("the script runs, and changes nothing without a log book it knows", async () => {
  const { kv, r } = await make(), dir = mkdtempSync(join(tmpdir(), "log-"));
  const script = await getDownload(kv, ((await kv.get("fill:" + r.fill.page.split("/fill/")[1], "json")) as any).script.split("/files/")[1].split("/")[0]);
  writeFileSync(join(dir, "fill_forms.py"), new Uint8Array(script!.data as ArrayBuffer));
  writeFileSync(join(dir, "other.xlsx"), "not a workbook");
  const out = spawnSync(process.env.PYTHON ?? "python3", ["fill_forms.py"], { cwd: dir, encoding: "utf8" });
  assert.equal(out.status, 1, out.stderr);
  assert.match(out.stdout, /Nothing was filled/);
});

test("the training reference names every kind and field the log takes", () => {
  for (const k of Object.keys(ACASM_LOG.kinds)) assert.ok(ACASM_REFERENCE.training.includes(k), k);
  for (const f of Object.values(ACASM_LOG.fields)) assert.ok(ACASM_REFERENCE.training.includes(f.join(", ")) || f.every((x) => ACASM_REFERENCE.training.includes(x)), f.join());
  assert.match(ACASM_REFERENCE.training, /at least one critical appraisal every semester/);
});
