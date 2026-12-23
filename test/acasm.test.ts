import { test } from "node:test";
import assert from "node:assert/strict";
import { acasmMinimums, rulesFor, inAcasm, ACASM_RULES } from "../src/rules";
import { resolveBody } from "../src/bodies";
import { acasmCsv, acasmPdf, type AcasmRow } from "../src/logbook";

test("ACAsM minimums: Fellow and registrar 50 h, Associate 25 h", () => {
  assert.equal(acasmMinimums("fellow").total, 50);
  assert.equal(acasmMinimums("associate").total, 25);
  assert.deepEqual(acasmMinimums("registrar"), acasmMinimums("fellow"));
});

test("both sets of ACAsM minimums agree: the progress totals and the requirements file", () => {
  for (const s of ["fellow", "associate", "registrar"] as const) {
    const { specialty_share, ...min } = acasmMinimums(s), r = resolveBody("acasm", 2026, "RAVMO", s);
    assert.deepEqual([r.minimums, r.specialty_share], [min, specialty_share], s);
  }
});

test("the ACAsM rules say the registrar figure is an assumption", () => {
  assert.match(ACASM_RULES, /Registrars: Fellow figures, an assumption/);
});

test("ACAsM rules are added only when the profile has an ACAsM standing", () => {
  assert.ok(!rulesFor({ role: "RAVMO" }).includes("ACAsM add-on"));
  assert.ok(rulesFor({ role: "RAVMO", acasm: "registrar" }).includes("ACAsM add-on"));
  assert.ok(rulesFor({ role: "RAVMO", acasm: "registrar" }).includes("AVMO add-on"));
  assert.equal(inAcasm({ acasm: "none" }), false);
  assert.ok(ACASM_RULES.includes("31 March"));
});

const rows: AcasmRow[] = [
  { year: 2026, date: "2026-03-02", title: "ICASM, Sydney", code: "Attend Aerospace Medicine Conference", aerospace: true, EA: 12.5, RP: 0, MO: 0 },
  { year: 2026, date: "2026-05-10", title: "Asthma update", notes: 'Said "hi", then left', aerospace: false, EA: 2, RP: 0, MO: 0 },
];

test("ACAsM CSV follows the portal's field order and escapes quotes", () => {
  const csv = acasmCsv(rows).split("\r\n");
  assert.equal(csv[0], '"Category","Activity Code","Date","Activity Name","EA","MO","RP","Notes","Aerospace-specific","CPD year"');
  assert.ok(csv[1].startsWith('"Endorsed","Attend Aerospace Medicine Conference","02/03/2026","ICASM, Sydney","12.5","0","0"'));
  assert.ok(csv[2].includes('"Said ""hi"", then left"'));
});

test("ACAsM PDF is made for one year and for three", () => {
  const min = acasmMinimums("associate");
  for (const years of [[2026], [2024, 2025, 2026]]) {
    const b = new Uint8Array(acasmPdf(years, "Associate Fellow", "", rows, min, { 2026: "COMPLETE" }));
    assert.equal(new TextDecoder().decode(b.slice(0, 5)), "%PDF-");
  }
});

import { pickRules, BUILT_IN_RULES } from "../src/rules";
test("published rules are used only when newer and made for the same minor version", () => {
  const r = { version: "2999.01.01", helper: "0.3.9", racgp: "R", avmo: "A", acasm: "C", acasm_reference: { caps: "x", codes: "y", training: "z" } };
  assert.equal(pickRules(r, "0.3.0").racgp, "R");
  assert.equal(pickRules({ ...r, helper: "0.4.0" }, "0.3.0"), BUILT_IN_RULES);
  assert.equal(pickRules({ ...r, version: "2000.01.01" }, "0.3.0"), BUILT_IN_RULES);
  assert.equal(pickRules({ failed: true }, "0.3.0"), BUILT_IN_RULES);
  assert.equal(pickRules(null, "0.3.0"), BUILT_IN_RULES);
});

import { ACASM_REFERENCE } from "../src/rules";
test("ACAsM detail lives in the on-demand reference, not the always-loaded rules", () => {
  assert.ok(ACASM_RULES.length < 2500);
  assert.ok(ACASM_REFERENCE.codes.includes("Journal Club") && !ACASM_RULES.includes("DAME Practice Audit"));
  assert.ok(ACASM_REFERENCE.caps.includes("UWMO") && ACASM_REFERENCE.training.includes("Accelerated Training Pathway"));
  // The curriculum's entry rule, yearly schedule, domains and prior learning (0.7.5).
  for (const part of ["at least 2 years full-time-equivalent", "learning needs analysis", "Part-timers do the same number", "Eight domains", "advanced standing", "gives no yearly hours"]) assert.ok(ACASM_REFERENCE.training.includes(part), part);
});
