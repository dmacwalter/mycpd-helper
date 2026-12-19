// Run: npx tsx --test test/*.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { toText, shapeActivities } from "../src/reply";
import { recordRacgpCalls } from "./racgp-calls";
import type { Activity } from "../src/mycpd";

const ACTS: Activity[] = [
  { key: "k3", date: "2026-11-02", title: "AVMO: Hypoxia lecture", hours: 1, types: { EA: 1 }, kind: "QUICK_LOG", provider: null },
  { key: "k2", date: "2026-06-10", title: "RACGP webinar – “Asthma”", hours: 1.5, types: { EA: 1.5 }, kind: "PROV_ACT", provider: "RACGP" },
  { key: "k1", date: "2026-02-01", title: "Diabetes audit", hours: 5, types: { RP: 2.5, MO: 2.5 }, kind: "QUICK_LOG", provider: null },
];

// Answers shaped like real tool output: nested, unicode, newlines, halves, nulls, empty lists.
const SAMPLES: unknown[] = [
  { year: 2026, cycle: "2026", state: "1 outstanding", outstanding: ["Total"], optional: ["Advanced Life Support 2"], pdp_status: null,
    minimums: { total: 50, EA: 12.5, RP: 5, MO: 5, RP_MO: 25 }, groups: [{ code: "G", name: "Total", hours: 4.5, minimum: 50, completed: false, parts: [] }] },
  { ok: false, errors: ["Notes are over 1000 characters."], draft: { title: "Émigré health – “quotes”", notes: "Line one\nLine two\ttab \\ slash", hours: 0.5 } },
  { activities: ACTS }, [], {}, "plain text answer", 0, true,
];

test("compact replies parse to exactly the same data as the old indented ones", () => {
  for (const s of SAMPLES) {
    const before = typeof s === "string" ? s : JSON.stringify(s, null, 2);
    const after = toText(s);
    if (typeof s === "string") assert.equal(after, before);
    else { assert.deepEqual(JSON.parse(after), JSON.parse(before)); assert.ok(after.length <= before.length); }
  }
});

test("list_activities with no options keeps every activity and value, minus empty fields", () => {
  const out = shapeActivities(2026, ACTS);
  assert.equal(out.count, 3);
  assert.equal("more" in out, false);
  const old = { year: 2026, count: ACTS.length, activities: ACTS };
  // Put the dropped nulls back and it is the old answer exactly.
  const restored = { ...out, activities: out.activities.map((a) => ({ provider: null, ...a })) };
  assert.deepEqual(JSON.parse(JSON.stringify(restored)), JSON.parse(JSON.stringify(old)));
  assert.equal(out.activities[1].provider, "RACGP");
  assert.ok(toText(out).length < JSON.stringify(old, null, 2).length);
});

test("list_activities title filter behaves as before", () => {
  assert.deepEqual(shapeActivities(2026, ACTS, { title_contains: "AUDIT" }).activities.map((a) => a.key), ["k1"]);
});

test("since and limit trim the list but count still covers every match", () => {
  assert.deepEqual(shapeActivities(2026, ACTS, { since: "2026-06-10" }).activities.map((a) => a.key), ["k3", "k2"]);
  const lim = shapeActivities(2026, ACTS, { limit: 2 });
  assert.deepEqual(lim.activities.map((a) => a.key), ["k3", "k2"]);
  assert.equal(lim.count, 3);
  assert.equal(lim.more, 1);
  assert.equal(shapeActivities(2026, ACTS, { limit: 0 }).activities.length, 3);
});

test("requests sent to RACGP are identical to what was sent before this change", async () => {
  const before = JSON.parse(readFileSync(new URL("./fixtures/racgp-requests.json", import.meta.url), "utf8"));
  assert.deepEqual(JSON.parse(JSON.stringify(await recordRacgpCalls())), before);
});
