// ACAsM registrar forms on Cloudflare: the page and script that make hands over.
// The checks on what's typed are in shared-cases.json, and filling the PDFs is
// covered by tests_ha/test_acasm_form.py (the same Python code).
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { TOOLS, type Ctx } from "../src/tools";
import { getDownload } from "../src/store";
import { fillRoutes } from "../src/fill-page";
import { ACASM_FORMS } from "../src/acasm-forms";
import { ACASM_REFERENCE } from "../src/rules";
import { memoryKv } from "./memory-kv";

async function make({ acasm = "registrar", store = true } = {}) {
  const asked: string[] = [], kv = memoryKv({ "profile:M1": { role: "RAVMO", acasm }, "store:forms_pass": "forms_one" });
  globalThis.fetch = (async (u: any) => {
    asked.push(new URL(String(u)).pathname);
    return store ? new Response("BLANK", { headers: { "Content-Type": "application/pdf" } }) : new Response("", { status: 404 });
  }) as typeof fetch;
  const c: Ctx = { kv, origin: "https://x.test", ua: "UA", memberId: "M1", session: async () => ({ accessToken: "AT", memberId: "M1", expiresAt: 9e12 }) };
  const r = await TOOLS.find((t) => t.name === "acasm_form")!.run({ form: "mini_cex", mode: "make", registrar: "Dr Made Up", semester: 2, year: 2026, fields: { scenario: 'Invented "case" \\n 😀' } }, c) as any;
  return { kv, asked, r, saved: await kv.get("fill:" + r.fill.page.split("/fill/")[1], "json") as any };
}
const file = async (kv: KVNamespace, link: string) => new Uint8Array((await getDownload(kv, link.split("/files/")[1].split("/")[0]))!.data as ArrayBuffer);

test("make gives a page for one form, and says what was and wasn't filled", async () => {
  const { kv, r } = await make();
  assert.deepEqual([r.made, r.given, r.not_given], [true, ["registrar", "scenario", "term"], []]);
  const html = await (await fillRoutes(new Request(r.fill.page), kv, (b, status = 200, headers) => new Response(b, { status, headers })))!.text();
  assert.match(html, /<h1>ACAsM mini-CEX<\/h1>/);
  assert.match(html, /accept="\.pdf"/);
  assert.match(html, /Use a blank form/);
  assert.doesNotMatch(html, /Invented|Made Up/); // what was drafted stays in the script, fetched by the page
});

test("a blank is asked for only when the profile says registrar, and the page works without one", async () => {
  const reg = await make();
  assert.deepEqual(reg.asked, ["/v1/templates/acasm_mini_cex/2026"]);
  assert.equal(new TextDecoder().decode(await file(reg.kv, reg.saved.blanks[0].link)), "BLANK");
  const fellow = await make({ acasm: "fellow" });
  assert.deepEqual([fellow.asked, fellow.saved.blanks], [[], []]);
  const none = await make({ store: false });
  assert.deepEqual([none.r.made, none.saved.blanks], [true, []]);
  assert.match(none.r.fill.no_blank, /own copy from ACAsM/);
});

test("the script runs, and changes nothing without the right form", async () => {
  const { kv, saved } = await make(), dir = mkdtempSync(join(tmpdir(), "form-"));
  writeFileSync(join(dir, "fill_forms.py"), await file(kv, saved.script));
  writeFileSync(join(dir, "other.txt"), "not a form"); // no PDF, so this runs without pypdf; wrong PDFs are tested in tests_ha
  const out = spawnSync(process.env.PYTHON ?? "python3", ["fill_forms.py"], { cwd: dir, encoding: "utf8" });
  assert.equal(out.status, 1, out.stderr);
  assert.match(out.stdout, /Nothing was filled/);
});

test("no form offers a field for a rating, comment, signature or date", () => {
  for (const [k, f] of Object.entries(ACASM_FORMS.forms)) for (const n of [...Object.keys(f.fields), ...Object.keys(ACASM_FORMS.people)])
    assert.doesNotMatch(n, /rating|competence|comment|suggest|sign|date|discussion$/, `${k}: ${n}`);
  assert.match(ACASM_REFERENCE.training, /never draft ratings/);
});
