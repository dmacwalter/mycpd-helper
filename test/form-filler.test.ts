// The year-end form filler: avmo_logbook hands the user's Claude a script and
// the blank forms. The official blanks aren't in this public repo: the fill
// itself runs when MYCPD_TEMPLATES points at a folder holding them (and
// PYTHON has pypdf), and is skipped otherwise.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { TOOLS, type Ctx } from "../src/tools";
import { getDownload } from "../src/store";
import { fillRoutes, LIBRARY } from "../src/fill-page";
import { toMyCpdDate } from "../src/rules";
import { formFillerModule } from "../scripts/form-filler.mts";
import { PACK } from "./racgp-calls";
import { memoryKv } from "./memory-kv";

const PY = process.env.PYTHON ?? "python3", DIR = process.env.MYCPD_TEMPLATES;
const blanks = DIR ? (readdirSync(DIR, { recursive: true }) as string[]).map((f) => join(DIR, f)).filter((f) => statSync(f).isFile()) : [];
const blank = (id: string) => blanks.find((f) => ({ iam_coversheet: /Coversheet.*\.pdf$/i, iam_log: /CPD.Log.*\.pdf$|iam_log/i, ahs_coversheet: /Coversheet.*\.docx$/i, ahs_log: /CPD.Log.*\.docx$|ahs_log/i } as Record<string, RegExp>)[id].test(f));
const ODD = `AVMO: O'Brien "G-LOC" \\n – case 😀 review`;

function setup(entries: number, profile = {}) {
  const kv = memoryKv({ "racgp:query_pack:v2": PACK, "profile:M1": { role: "AVMO", ...profile } });
  const items = Array.from({ length: entries }, (_, i) => ({ activitykey: `k${i}`, date: toMyCpdDate(`2026-03-${String(i + 1).padStart(2, "0")}`), title: i ? `AVMO: Entry ${i + 1}` : ODD,
    hours: 2, cpd_types: [{ type: "EA", hours: 1.5 }, { type: "MO", hours: 0.5 }], history_record_type: "QUICK_LOG", description: "", program_levels: [], attachments: [] }));
  globalThis.fetch = (async (u: any, init: any = {}) => {
    const p = new URL(String(u)).pathname;
    if (p === "/v1/forms-pass") return Response.json({ pass: "forms_one" });
    if (p.startsWith("/v1/templates/")) {
      const f = blank(p.split("/")[3]);
      return f ? new Response(readFileSync(f), { headers: { "Content-Type": f.endsWith(".pdf") ? "application/pdf" : "application/msword" } }) : new Response("", { status: 404 });
    }
    assert.equal(JSON.parse(init.body).operationName, "listActivities");
    return Response.json({ data: { getMemberActivities: { items, nextToken: null } } });
  }) as typeof fetch;
  const c: Ctx = { kv, origin: "https://x.test", ua: "UA", memberId: "M1", session: async () => ({ accessToken: "AT", memberId: "M1", expiresAt: 9e12 }) };
  const run = async (name: string, a: any) => await TOOLS.find((t) => t.name === name)!.run({ year: 2026, ...a }, c) as any;
  const make = async (a: any) => {
    const r = await TOOLS.find((t) => t.name === "avmo_logbook")!.run({ year: 2026, ...a }, c) as any;
    const dir = mkdtempSync(join(tmpdir(), "fill-"));
    for (const l of [r.fill.script, ...r.official_blank_forms.map((f: any) => f.link)]) {
      const [id, name] = l.split("/files/")[1].split("/");
      writeFileSync(join(dir, name), new Uint8Array((await getDownload(kv, id))!.data as ArrayBuffer)); // as curl -O names it
    }
    return { r, dir, out: spawnSync(PY, ["fill_forms.py"], { cwd: dir, encoding: "utf8" }) };
  };
  return Object.assign(make, { run, kv });
}

test("the generated filler is up to date with the Home Assistant code", () => {
  assert.equal(readFileSync(new URL("../src/form-filler.ts", import.meta.url), "utf8"), formFillerModule(), "run npx tsx scripts/export-rules.mts");
});

test("without blank forms the script says what's missing and fills nothing", { skip: !!DIR }, async () => {
  const { r, out } = await setup(2)({ layout: "ahs", name: "Dr Jo Smith" });
  assert.equal(r.fill.run, undefined);
  assert.equal(out.status, 1, out.stderr);
  assert.match(out.stdout, /Nothing was filled.*AHS_CG_215.*AHS_CG_209/);
});

test("fills both official sets", { skip: !DIR }, async () => {
  const make = setup(20);
  const iam = await make({ layout: "iam", family_name: "O'Neil", given_names: "Jo", title: "Dr" });
  assert.equal(iam.out.status, 0, iam.out.stderr + iam.out.stdout);
  assert.match(iam.r.fill.run, /^mkdir -p iam && cd iam && curl .*fill_forms\.py' && curl .* && curl .* && python3 fill_forms\.py$/);
  assert.match(iam.out.stdout, /Log pages: 2/);
  assert.deepEqual(readdirSync(join(iam.dir, "filled")).sort(), ["AVMO CPD Coversheet 2026 ONeil IAM.pdf", "AVMO CPD Log 2026 ONeil IAM.pdf"]);
  const ahs = await make({ layout: "serco_ahs", name: "Dr Jo Smith", signed_on: "2026-12-21" });
  assert.equal(ahs.out.status, 0, ahs.out.stderr + ahs.out.stdout);
  assert.match(ahs.out.stdout, /20 entries is more than/);
  assert.equal(readdirSync(join(ahs.dir, "filled")).length, 2);
  console.log(`filled: ${iam.dir} ${ahs.dir}\n${iam.out.stdout}${ahs.out.stdout}`);
});

const page = (body: string, status = 200, headers?: Headers) => new Response(body, { status, headers });
const visit = (kv: KVNamespace, url: string) => fillRoutes(new Request(url), kv, page);

test("every reply has a page that fills the forms in the user's browser", async () => {
  const made = setup(1), r = await made.run("avmo_logbook", { layout: "iam", family_name: "Smith" });
  assert.match(r.fill.page, /^https:\/\/x\.test\/fill\/[\w-]{20,}$/);
  const res = (await visit(made.kv, r.fill.page))!, html = await res.text();
  assert.equal(res.status, 200);
  assert.ok(html.includes(new URL(r.fill.script).pathname));
  assert.doesNotMatch(html, /Smith/); // the details stay in the script, fetched by the page
  const csp = res.headers.get("Content-Security-Policy")!;
  assert.match(csp, /default-src 'none'.*connect-src 'self'/);
  assert.doesNotMatch(csp, /https:/); // the browser talks only to the user's own helper
  assert.equal((await visit(made.kv, "https://x.test/fill/aaaaaaaaaaaaaaaaaaaaaaaa"))!.status, 404);
  assert.equal(await visit(made.kv, "https://x.test/upload/x"), null);
});

test("the page's library files are a fixed list, and asked for with nothing about the user", async () => {
  const asked: any[] = [], { kv } = setup(1);
  globalThis.fetch = (async (...a: any[]) => { asked.push(a); return new Response("x"); }) as typeof fetch;
  for (const n of Object.keys(LIBRARY)) assert.equal((await visit(kv, `https://x.test/fill-lib/${n}`))!.status, 200);
  assert.deepEqual(asked, Object.entries(LIBRARY).map(([n, l]) => [l.from + n]));
  for (const n of ["other.js", "constructor", "../files/x"]) assert.notEqual((await visit(kv, `https://x.test/fill-lib/${n}`))?.status, 200);
  assert.equal(asked.length, Object.keys(LIBRARY).length);
});

test("year_end_forms makes each set the profile needs, and sends the Serco set where the user said", async () => {
  const one = await setup(2).run("year_end_forms", {});
  assert.deepEqual(one.sets.map((s: any) => [s.set, s.pool]), [["iam", undefined]]);
  const both = await setup(2, { employer_submission: "serco_ahs", submission_email: "cpd@example.com" }).run("year_end_forms", {});
  assert.deepEqual(both.sets.map((s: any) => [s.set, s.entries, s.totals.total]), [["iam", 2, 4], ["serco_ahs", 2, 4]]);
  assert.equal(both.sets[1].send_to, "cpd@example.com");
  assert.notEqual(both.sets[0].send_to, "cpd@example.com");
  assert.match((await setup(1, { role: "MO" }).run("year_end_forms", {})).note, /statement/);
});

test("the generic layout is only made when asked, and the old names still work", async () => {
  const made = setup(2), g = await made.run("avmo_logbook", { layout: "generic", pool: "iam", family_name: "Smith", rank: "Dr" });
  assert.equal(g.made, true);
  assert.equal(g.pool, "iam");
  const f = await getDownload(made.kv, g.file.split("/files/")[1].split("/")[0]);
  assert.match(new TextDecoder("latin1").decode(f!.data as ArrayBuffer), /^%PDF/);
  assert.equal((await made.run("avmo_logbook", { layout: "ahs", rank: "Dr" })).set, "serco_ahs");
});

test("a profile change keeps what isn't mentioned, and says which sets it makes", async () => {
  const { run } = setup(0, { acasm: "registrar" });
  assert.deepEqual((await run("set_profile", { employer_submission: "serco_ahs" })).year_end_sets, ["iam", "serco_ahs"]);
  const r = await run("set_profile", { iam: false, submission_email: "cpd@example.com" });
  assert.deepEqual([r.saved, r.year_end_sets], [{ role: "AVMO", iam: false, employer_submission: "serco_ahs", acasm: "registrar", submission_email: "cpd@example.com" }, ["serco_ahs"]]);
  assert.deepEqual((await run("get_profile", {})).year_end_sets, ["serco_ahs"]);
});
