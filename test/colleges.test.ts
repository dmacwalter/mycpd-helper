// Title flags for other colleges: only for members, in a fixed order, and
// readable again when the year is pulled out. Entries here are made up.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { TOOLS, toolsFor, type Ctx } from "../src/tools";
import { NEEDS_APPROVAL } from "../src/approve";
import { COLLEGES, COLLEGE_IDS, hasCollege, normaliseTitle, setCollege, splitFlags } from "../src/colleges";
import { rulesFor, withAvmoPrefix, hasAvmoPrefix } from "../src/rules";
import { collegeCsv, collegePdf } from "../src/logbook";
import { memoryKv } from "./memory-kv";

const ctx = (profile?: any): Ctx => ({ kv: memoryKv(profile ? { "profile:M1": profile } : {}), origin: "https://x.test", ua: "UA", memberId: "M1", session: async () => assert.fail("signed in") });
const run = async (name: string, a: any, c: Ctx): Promise<any> => (await toolsFor(c)).find((t) => t.name === name)!.run(a, c);

test("flags are read and written in one order, whatever was typed", () => {
  const all = [...COLLEGE_IDS];
  assert.equal(normaliseTitle("legal:consent talk", all), "LEGAL: consent talk");
  assert.equal(normaliseTitle("Skin  cancer : LEGAL: avmo: Talk", all), "AVMO: LEGAL: SKIN CANCER: Talk");
  assert.equal(setCollege("AVMO: Talk", "legal", true), "AVMO: LEGAL: Talk");
  assert.equal(setCollege("AVMO: LEGAL: Talk", "legal", false), "AVMO: Talk");
  assert.equal(setCollege("LEGAL: Talk", "legal", true), "LEGAL: Talk");
  assert.ok(hasAvmoPrefix(withAvmoPrefix("LEGAL: Talk")) && hasCollege(withAvmoPrefix("LEGAL: Talk"), "legal"));
  assert.deepEqual(splitFlags("LEGAL: Talk: part 2"), { avmo: false, colleges: ["legal"], rest: "Talk: part 2" });
});

test("other people's titles are left as they wrote them", () => {
  assert.equal(normaliseTitle(" Skin cancer: a GP update "), "Skin cancer: a GP update");
  assert.equal(normaliseTitle("Legal: a GP update", ["skin_cancer"]), "Legal: a GP update");
  assert.equal(normaliseTitle("avmo:x"), "AVMO: x");
});

test("nothing about colleges reaches someone who hasn't said they're a member", async () => {
  assert.ok(!rulesFor({ role: "MO" }).includes("College flags"));
  for (const t of TOOLS.filter((x) => x.college)) assert.match((await run(t.name, { college: "legal" }, ctx({ role: "MO" }))).note, /Only if the user says they're a member/);
  assert.match((await run("college_cpd", { college: "legal" }, ctx({ role: "MO", colleges: ["skin_cancer"] }))).note, /doesn't list one/);
  await assert.rejects(run("college_cpd", { college: "dental" }, ctx({ role: "MO" })), /college is one of/);
});

test("the profile keeps colleges, adds their rules once, and can drop them", async () => {
  const c = ctx({ role: "MO" });
  const first = await run("set_profile", { colleges: ["skin_cancer", "legal"] }, c);
  assert.deepEqual(first.saved.colleges, ["legal", "skin_cancer"]);
  assert.match(first.rules_added, /College flags/);
  assert.equal((await run("set_profile", { colleges: ["legal"] }, c)).rules_added, undefined);
  assert.deepEqual((await run("set_profile", { role: "AVMO" }, c)).saved.colleges, ["legal"]); // left out, so kept
  assert.match((await run("get_rules", {}, c)).rules, /College flags/);
  assert.equal((await run("set_profile", { colleges: ["navy"] }, c)).saved, false);
  assert.deepEqual((await run("set_profile", { colleges: [] }, c)).saved.colleges, undefined);
});

test("apps that don't ask first get an approval page for college flags too", () => assert.ok(NEEDS_APPROVAL.includes("tag_college")));

test("the files add up and only a published minimum is a target", () => {
  const rows = [{ date: "2026-03-02", title: 'A "quoted" talk', EA: 1.5, RP: 0, MO: 0 }, { date: "2026-04-02", title: "Audit", EA: 0, RP: 1, MO: 2 }];
  assert.equal(collegeCsv(rows).split("\r\n")[1], '"02/03/2026","A ""quoted"" talk","1.5","0","0","1.5"');
  assert.match(collegeCsv(rows), /"","Total","1.5","1","2","4.5"/);
  assert.equal(new TextDecoder("latin1").decode(collegePdf(2026, "legal and forensic medicine", "", rows)).slice(0, 5), "%PDF-");
  assert.deepEqual(COLLEGE_IDS.filter((c) => COLLEGES[c].minimum), ["legal"]);
});

test("Home Assistant gets the same college lists", () => {
  const r = JSON.parse(readFileSync(new URL("../custom_components/mycpd/rules.json", import.meta.url), "utf8"));
  assert.deepEqual(r.college_data, JSON.parse(JSON.stringify(COLLEGES)));
});
