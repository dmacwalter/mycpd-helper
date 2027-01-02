// Inputs written in nearly the right shape, as smaller AIs send them.
import { test } from "node:test";
import assert from "node:assert/strict";
import { fixArgs } from "../src/args";
import { checkDraft, quickLogLink } from "../src/rules";
import { formsYear, lastYearNote } from "../src/year-end";
import { TOOLS } from "../src/tools";
import { MyCpd } from "../src/mycpd";
import { memoryKv } from "./memory-kv";
import { PACK } from "./racgp-calls";

const fix = (tool: string, a: unknown) => fixArgs(a, TOOLS.find((t) => t.name === tool)!.inputSchema);

test("nearly right inputs are put right from the tool's schema", () => {
  assert.deepEqual(fix("quick_log", { title: "1, 2, 3", date: "2026-01-01", ea_hours: "0.5", program_levels: "csp, HI", notes: "" }), { title: "1, 2, 3", date: "2026-01-01", ea_hours: 0.5, program_levels: ["CSP", "HI"], notes: "" });
  assert.deepEqual(fix("set_requirements", { clear: "false", minimums: '{"EA": 5}', year: null }), { clear: false, minimums: { EA: 5 } });
  assert.deepEqual(fix("tag_avmo", { keys: 123, year: "" }), { keys: [123] });
  assert.deepEqual(fix("progress", '{"year": "2026"}'), { year: 2026 });
  assert.deepEqual(fix("progress", undefined), {});
});

test("right inputs, and ones it can't be sure of, are left as they are", () => {
  const good = { title: "A, B", date: "2026-01-01", ea_hours: 1, program_levels: ["EP"], notes: "[x] done" };
  assert.deepEqual(fix("quick_log", good), good);
  assert.deepEqual(fix("quick_log", { ea_hours: "half", program_levels: ["XX"] }), { ea_hours: "half", program_levels: ["XX"] });
});

test("an empty current year early on points to last year", () => {
  assert.match(lastYearNote(2027, "2027-01-02"), /try year 2026/);
  assert.equal(lastYearNote(2026, "2027-01-02") + lastYearNote(2027, "2027-09-01"), "");
});

test("every tool takes its numbers, lists and yes or no answers as text", () => {
  const as: Record<string, [string, (v: unknown) => boolean]> = { integer: ["1", (v) => v === 1], number: ["0.5", (v) => v === 0.5], boolean: ["false", (v) => v === false], array: ["x", Array.isArray], object: ['{"k": "v"}', (v) => (v as any)?.k === "v"] };
  for (const t of TOOLS) for (const [k, p] of Object.entries<any>(t.inputSchema.properties)) {
    if (as[p.type]) assert.ok(as[p.type][1](fixArgs({ [k]: as[p.type][0] }, t.inputSchema)[k]), `${t.name} ${k}`);
  }
});

test("forms left without a year are for last year until the end of April", () => {
  assert.deepEqual([formsYear(undefined, "2027-01-02"), formsYear(undefined, "2027-04-30"), formsYear(undefined, "2027-05-01"), formsYear(2027, "2027-01-02")], [2026, 2026, 2027, 2027]);
});

test("a draft dated in the future is told today's date, so the AI can put it right", () => {
  const draft = { title: "Made-up course", ea_hours: 1, notes: "" };
  assert.match(checkDraft({ ...draft, date: "2027-01-03" } as any, { today: "2027-01-02" }).errors.join(), /today is 2027-01-02 in Brisbane/);
  assert.deepEqual(checkDraft({ ...draft, date: "2027-01-02" } as any, { today: "2027-01-02" }).errors, []);
});

test("2027 entries go to myCPD's own form, with the title in its title box", async () => {
  const link = (date: string) => new URL(quickLogLink({ title: "Made-up course", date, ea_hours: 1, notes: "" } as any)).searchParams;
  assert.deepEqual([link("2027-01-02").get("activity_details"), link("2027-01-02").has("logName"), link("2027-01-02").has("agreedToDeclaration")], ["Made-up course", false, false]);
  assert.deepEqual([link("2026-12-31").get("logName"), link("2026-12-31").has("activity_details")], ["Made-up course", false]);
  const check = (date: string) => checkDraft({ title: "Made-up course", date, ea_hours: 1, notes: "" } as any, { today: "2027-01-02" }) as any;
  assert.match(check("2027-01-02").how_to_log, /quick_log_link/);
  assert.equal(check("2026-12-31").how_to_log, undefined);
  const m = new MyCpd({} as any, PACK, "UA"); // the made-up pack is the store before the 2027 form
  await assert.rejects(m.save({ title: "Made-up course", date: "2027-01-02", ea_hours: 1, rp_hours: 0, mo_hours: 0, program_levels: [], notes: "" }, null, []), /declaration/);
});

test("the first time a role is saved, the AI is told what to offer next, and only then", async () => {
  const c = { kv: memoryKv({ "rules:live": { failed: true } }), origin: "https://x.test", ua: "UA", memberId: "M1" } as any;
  const save = (a: any) => TOOLS.find((t) => t.name === "set_profile")!.run(a, c) as Promise<any>;
  const first = await save({ role: "AVMO" });
  assert.match(first.first_use, /backup_all.*tag_avmo/);
  assert.equal((await save({ role: "MO" })).first_use, undefined);
});
