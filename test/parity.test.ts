// Keeps the Cloudflare tools and the Home Assistant actions in step. Adding or
// changing one without the other fails here until the other is done too, or the
// difference is written down in parity.json with a reason.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { TOOLS } from "../src/tools";

const known = JSON.parse(readFileSync(new URL("./parity.json", import.meta.url), "utf8"));
type Shape = Record<string, Record<string, string[] | null>>; // action -> option -> choices

/** services.yaml is generated with fixed indents, so no YAML library is needed. */
function haActions(): Shape {
  const out: Shape = {};
  const anchors: Record<string, string[] | null> = {}; // repeated selectors are written as &id001 / *id001
  let action = "", option = "", anchor = "", inOptions = false;
  for (const line of readFileSync(new URL("../custom_components/mycpd/services.yaml", import.meta.url), "utf8").split("\n")) {
    let m;
    if ((m = /^(\w+):/.exec(line))) { action = m[1]; out[action] = {}; inOptions = false; }
    else if ((m = /^    (\w+):/.exec(line))) { option = m[1]; out[action][option] = null; anchor = ""; inOptions = false; }
    else if ((m = /^      selector: ([&*])(\w+)/.exec(line))) {
      if (m[1] === "*") out[action][option] = anchors[m[2]]; else { anchor = m[2]; anchors[anchor] = null; }
      inOptions = false;
    }
    else if (/^ {10}options:\s*$/.test(line)) { out[action][option] = []; if (anchor) anchors[anchor] = out[action][option]; inOptions = true; }
    else if (inOptions && (m = /^\s+- '?([^']+?)'?\s*$/.exec(line))) out[action][option]!.push(m[1]);
    else inOptions = false;
  }
  for (const a of Object.values(out)) delete a.config_entry_id; // which account; Home Assistant can hold several
  return out;
}
const cfTools = (): Shape => Object.fromEntries(TOOLS.map((t: any) => [t.name,
  Object.fromEntries(Object.entries(t.inputSchema.properties ?? {}).map(([k, v]: any) => [k, v.enum ?? null]))]));

const minus = (a: string[], b: string[]) => a.filter((x) => !b.includes(x)).sort();
const cf = cfTools(), ha = haActions();
const haName = (n: string) => known.renamed[n] ?? n;
const shared = Object.keys(cf).filter((n) => ha[haName(n)]);
const HELP = "Make the same change in the other version, or record it in test/parity.json with a reason.";

test("both versions have the same tools", () => {
  assert.deepEqual(minus(Object.keys(cf), shared), Object.keys(known.cloudflare_only).sort(), `Only on Cloudflare. ${HELP}`);
  assert.deepEqual(minus(Object.keys(ha), shared.map(haName)), Object.keys(known.home_assistant_only).sort(), `Only on Home Assistant. ${HELP}`);
});

test("shared tools take the same options", () => {
  const found: any = {}, listed: any = {};
  for (const n of shared) {
    const c = minus(Object.keys(cf[n]), Object.keys(ha[haName(n)])), h = minus(Object.keys(ha[haName(n)]), Object.keys(cf[n]));
    if (c.length || h.length) found[n] = { cloudflare: c, home_assistant: h };
  }
  for (const [n, d] of Object.entries<any>(known.options)) listed[n] = { cloudflare: [...(d.cloudflare_only ?? [])].sort(), home_assistant: [...(d.home_assistant_only ?? [])].sort() };
  assert.deepEqual(found, listed, HELP);
});

test("shared options offer the same choices", () => {
  const found: any = {}, listed: any = {};
  for (const n of shared) for (const [k, c] of Object.entries(cf[n])) {
    const h = ha[haName(n)][k];
    if (c && h && [...c].sort().join() !== [...h].sort().join()) found[`${n}.${k}`] = { cloudflare: [...c].sort(), home_assistant: [...h].sort() };
  }
  for (const [n, d] of Object.entries<any>(known.choices)) listed[n] = { cloudflare: d.cloudflare, home_assistant: d.home_assistant };
  assert.deepEqual(found, listed, HELP);
});

test("every recorded difference says why and whether it stays", () => {
  for (const group of ["cloudflare_only", "home_assistant_only", "options", "choices"])
    for (const [n, d] of Object.entries<any>(known[group])) assert.ok(["by design", "gap"].includes(d.kind) && d.why, `${group}.${n}`);
});
