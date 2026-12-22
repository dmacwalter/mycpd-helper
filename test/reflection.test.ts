// A reflection attached as a PDF gets a name iam_progress recognises, and its
// length is remembered so a few-word one can be queried. Made-up entry only.
import { test } from "node:test";
import assert from "node:assert/strict";
import { TOOLS, type Ctx } from "../src/tools";
import { getSettings } from "../src/store";
import { PACK } from "./racgp-calls";
import { memoryKv } from "./memory-kv";

function setup() {
  const kv = memoryKv({ "racgp:query_pack:v2": PACK, "profile:M1": { role: "AVMO" } });
  const entry: any = { activitykey: "k1", date: "2026-03-31T14:00:00.000Z", title: "AVMO: Hypoxia discussion", hours: 1, cpd_types: [{ type: "RP", hours: 1 }],
    history_record_type: "QUICK_LOG", description: "Discussed a made-up case with a peer.", program_levels: [], attachments: [] };
  globalThis.fetch = (async (_u: any, init: any = {}) => {
    if (init.method === "PUT") return new Response("");
    const { operationName: op, variables: v } = JSON.parse(init.body);
    if (op === "uploadUrls") return Response.json({ data: { getGeneratedUrlToUploadMemberAttachments: v.attachments.map((a: any) => ({ ...a, retrieval_key: "r", url: "https://files.test/up" })) } });
    if (op === "listActivities") return Response.json({ data: { getMemberActivities: { items: [entry], nextToken: null } } });
    if (op === "batchActivities") return Response.json({ data: { a0: entry } });
    if (op === "activityByKey") return Response.json({ data: { getMemberActivityByKey: entry } });
    const files = JSON.stringify(v).match(/"attachments":(\[.*?\])/);
    if (files) entry.attachments = JSON.parse(files[1]);
    return Response.json({ data: { saveQuickLogActivity: { activitykey: "k1" } } });
  }) as typeof fetch;
  const c: Ctx = { kv, origin: "https://x.test", ua: "UA", memberId: "M1", session: async () => ({ accessToken: "AT", memberId: "M1", expiresAt: 9e12 }) };
  return { kv, run: (name: string, a: any) => TOOLS.find((t) => t.name === name)!.run(a, c) as Promise<any> };
}

test("a short reflection is attached under a clear name, then queried as too thin", async () => {
  const { kv, run } = setup();
  const r = await run("attach_text_document", { key: "k1", title: "My reflection", text: "I will check sooner." });
  assert.deepEqual([r.files, r.words, r.document_type], [["Reflection - Hypoxia discussion.pdf"], 4, "reflection"]);
  assert.deepEqual((await getSettings(kv, "M1")).reflections, { k1: { file: "Reflection - Hypoxia discussion.pdf", words: 4 } });
  const p = await run("iam_progress", { year: 2026 });
  assert.deepEqual(p.iam_flags, []);
  assert.deepEqual(p.rp_entries_needing_reflection.map((x: any) => [x.key, x.words]), [["k1", 4]]);
});

test("any other document keeps its own name", async () => {
  const { kv, run } = setup();
  const r = await run("attach_text_document", { key: "k1", title: "Talk outline", text: "Three points." });
  assert.deepEqual([r.files, r.document_type], [["Talk outline.pdf"], "other"]);
  assert.equal((await getSettings(kv, "M1")).reflections, undefined);
});
