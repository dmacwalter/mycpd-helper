// The same made-up activities through both versions: this file runs the
// Cloudflare tools, tests_ha/test_shared.py the Home Assistant actions, and both
// must give exactly the replies written in shared-cases.json.
import { mock, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { TOOLS, toolsFor, type Ctx } from "../src/tools";
import { checkDraft, fromMyCpdDate } from "../src/rules";
import { bodiesModule } from "../scripts/bodies.mts";
import { PACK } from "./racgp-calls";
import { memoryKv } from "./memory-kv";

const FILE = new URL("./shared-cases.json", import.meta.url);
const shared = JSON.parse(readFileSync(FILE, "utf8"));
const UPDATE = !!process.env.UPDATE_SHARED;

async function reply(k: any): Promise<unknown> {
  if (k.tool === "check_draft") return checkDraft(k.args, { profile: { role: k.role, colleges: k.colleges }, existing: k.existing, today: k.today, keepDate: k.keep_date });
  const kv = memoryKv({ "racgp:query_pack:v3": PACK, "profile:M1": k.profile, "avmo_tags:M1": k.tags ?? [], "settings:M1": k.settings ?? {} });
  globalThis.fetch = (async (_u: any, init: any) => {
    const { operationName: op, variables: v } = JSON.parse(init.body);
    const byKey = (key: string) => k.activities.find((a: any) => a.activitykey === key) ?? null;
    const data = op === "listActivities" ? { getMemberActivities: { items: k.activities.filter((a: any) => fromMyCpdDate(a.date).startsWith(v.cycleName)), nextToken: null } }
      : op === "batchActivities" ? Object.fromEntries(Object.keys(v).filter((x) => /^k\d+$/.test(x)).map((x) => ["a" + x.slice(1), byKey(v[x])]))
      : op === "activityByKey" ? { getMemberActivityByKey: byKey(v.activitykey) }
      : op === "requirements" ? { getRequirementsSummary: k.requirements_summary } : op === "pdp" ? { getPdpDetails: k.pdp } : assert.fail(op);
    return Response.json({ data });
  }) as typeof fetch;
  const c: Ctx = { kv, origin: "https://x.test", ua: "UA", memberId: "M1", session: async () => ({ accessToken: "AT", memberId: "M1", expiresAt: 9e12 }) };
  return (await toolsFor(c)).find((t) => t.name === k.tool)!.run(k.args, c);
}

for (const k of shared.cases) test(`${k.tool}: ${k.name}`, async (t) => {
  if (k.today) mock.timers.enable({ apis: ["Date"], now: new Date(`${k.today}T02:00:00Z`) });
  t.after(() => mock.timers.reset());
  const got = JSON.parse(JSON.stringify(await reply(k).catch((e) => ({ error: e.message }))));
  if (UPDATE) k.expect = got; else assert.deepEqual(got, k.expect);
});
if (UPDATE) test("write the new expected replies", () => writeFileSync(FILE, JSON.stringify(shared, null, 1) + "\n"));

test("each body's requirements are up to date with the Home Assistant files", () => {
  assert.equal(readFileSync(new URL("../src/bodies-data.ts", import.meta.url), "utf8"), bodiesModule(), "run npx tsx scripts/export-rules.mts");
});
