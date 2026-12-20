import { test } from "node:test";
import assert from "node:assert/strict";
import { acasmMinimums, rulesFor, inAcasm, ACASM_RULES } from "../src/rules";
import { acasmCsv, acasmPdf, type AcasmRow } from "../src/logbook";

test("ACAsM minimums: Fellow 50 h, Associate and registrar 25 h", () => {
  assert.equal(acasmMinimums("fellow").total, 50);
  assert.equal(acasmMinimums("associate").total, 25);
  assert.equal(acasmMinimums("registrar").RP_MO, 12.5);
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
