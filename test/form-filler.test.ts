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
import { toMyCpdDate } from "../src/rules";
import { formFillerModule } from "../scripts/form-filler.mts";
import { PACK } from "./racgp-calls";

const PY = process.env.PYTHON ?? "python3", DIR = process.env.MYCPD_TEMPLATES;
const blanks = DIR ? (readdirSync(DIR, { recursive: true }) as string[]).map((f) => join(DIR, f)).filter((f) => statSync(f).isFile()) : [];
const blank = (id: string) => blanks.find((f) => ({ iam_coversheet: /Coversheet.*\.pdf$/i, iam_log: /CPD.Log.*\.pdf$|iam_log/i, ahs_coversheet: /Coversheet.*\.docx$/i, ahs_log: /CPD.Log.*\.docx$|ahs_log/i } as Record<string, RegExp>)[id].test(f));
const ODD = `AVMO: O'Brien "G-LOC" \\n – case 😀 review`;

function setup(entries: number) {
  const m = new Map<string, { v: any; metadata?: any }>();
  const kv = {
    async get(k: string, t?: string) { const v = m.get(k)?.v ?? null; return v && t === "json" ? JSON.parse(v) : v; },
    async getWithMetadata(k: string) { const e = m.get(k); return { value: e?.v ?? null, metadata: e?.metadata ?? null }; },
    async put(k: string, v: any, o: any = {}) { m.set(k, { v, metadata: o.metadata }); },
  } as unknown as KVNamespace;
  m.set("racgp:query_pack:v2", { v: JSON.stringify(PACK) });
  m.set("profile:M1", { v: JSON.stringify({ role: "AVMO" }) });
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
  const make = async (a: any) => {
    const r = await TOOLS.find((t) => t.name === "avmo_logbook")!.run({ year: 2026, ...a }, c) as any;
    const dir = mkdtempSync(join(tmpdir(), "fill-"));
    for (const l of [r.fill.script, ...r.official_blank_forms.map((f: any) => f.link)]) {
      const [id, name] = l.split("/files/")[1].split("/");
      writeFileSync(join(dir, name), new Uint8Array((await getDownload(kv, id))!.data as ArrayBuffer)); // as curl -O names it
    }
    return { r, dir, out: spawnSync(PY, ["fill_forms.py"], { cwd: dir, encoding: "utf8" }) };
  };
  return make;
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
  const iam = await make({ layout: "iam", family_name: "O'Neil", given_names: "Jo", rank: "Dr" });
  assert.equal(iam.out.status, 0, iam.out.stderr + iam.out.stdout);
  assert.match(iam.r.fill.run, /^mkdir -p forms && cd forms && curl .*fill_forms\.py' && curl .* && curl .* && python3 fill_forms\.py$/);
  assert.match(iam.out.stdout, /Log pages: 2/);
  assert.deepEqual(readdirSync(join(iam.dir, "filled")).sort(), ["AVMO CPD Coversheet 2026 ONeil IAM.pdf", "AVMO CPD Log 2026 ONeil IAM.pdf"]);
  const ahs = await make({ layout: "ahs", name: "Dr Jo Smith", signed_on: "2026-12-21" });
  assert.equal(ahs.out.status, 0, ahs.out.stderr + ahs.out.stdout);
  assert.match(ahs.out.stdout, /20 entries is more than/);
  assert.equal(readdirSync(join(ahs.dir, "filled")).length, 2);
  console.log(`filled: ${iam.dir} ${ahs.dir}\n${iam.out.stdout}${ahs.out.stdout}`);
});
