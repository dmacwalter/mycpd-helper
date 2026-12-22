// Records every request MyCpd sends to RACGP for a fixed set of calls, with a
// fake fetch. Used to prove a change leaves what goes to RACGP untouched.
import { MyCpd, type Pack } from "../src/mycpd";

const q = (name: string, field: string) => `query ${name}($memberid: String) { ${field}(memberid: $memberid) { x } }`;
export const PACK: Pack = {
  version: "test", graphql_url: "https://api.racgp.org.au/graphql", attachment_type: "ATT",
  queries: {
    saveQuickLog: "mutation saveQuickLog { saveQuickLogActivity { activitykey title } }",
    deleteQuickLog: "mutation deleteQuickLog { deleteQuickLogActivity }",
    activityByKey: "query activityByKey($memberid: String, $activitykey: String) {\n  getMemberActivityByKey(memberid: $memberid, activitykey: $activitykey) { activitykey title }\n}",
    listActivities: q("listActivities", "getMemberActivities"),
    uploadUrls: q("uploadUrls", "getGeneratedUrlToUploadMemberAttachments"),
    requirements: q("requirements", "getRequirementsSummary"),
    pdp: q("pdp", "getPdpDetails"), savePdp: "mutation savePdp { savePdpDetails { pdp_status } }",
    statement: q("statement", "getCpdStatement"),
  },
};

const ANSWERS: Record<string, unknown> = {
  listActivities: { getMemberActivities: { items: [
    { activitykey: "k1", date: "2026-03-04T00:00:00", title: "Asthma update", hours: 1, cpd_types: [{ type: "EA", hours: 1 }], history_record_type: "QUICK_LOG", provider_name: null },
  ], nextToken: null } },
  activityByKey: { getMemberActivityByKey: { activitykey: "k1", date: "2026-03-04T00:00:00", title: "Asthma update", hours: 1, cpd_types: [], description: "n", program_levels: [], attachments: [] } },
  batchActivities: { a0: { activitykey: "k1" }, a1: { activitykey: "k2" } },
  saveQuickLog: { saveQuickLogActivity: { activitykey: "k9", title: "Diabetes audit" } },
  deleteQuickLog: {}, requirements: { getRequirementsSummary: { cycle: "2026" } },
  pdp: { getPdpDetails: { pdp_status: "Complete" } }, savePdp: { savePdpDetails: { pdp_status: "Complete" } },
};

export async function recordRacgpCalls() {
  const sent: unknown[] = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async (url: any, init: any = {}) => {
    const body = init.body ? JSON.parse(init.body) : null;
    sent.push({ url: String(url), method: init.method ?? "GET", headers: init.headers ?? {}, body });
    return new Response(JSON.stringify({ data: ANSWERS[body?.operationName] ?? {} }), { status: 200 });
  }) as typeof fetch;
  try {
    const m = new MyCpd({ accessToken: "AT", memberId: "M1", expiresAt: 9e12 }, PACK, "UA/1");
    await m.list(2026);
    await m.get("k1");
    await m.details(["k1", "k2"]);
    await m.save({ title: "Diabetes audit", date: "2026-05-06", ea_hours: 0, rp_hours: 1.5, mo_hours: 2, program_levels: ["HI"], notes: "Audited 40 records. “Quotes”, émigré, new\nline." }, null, []);
    await m.save({ title: "Diabetes audit", date: "2026-05-06", ea_hours: 1, rp_hours: 0, mo_hours: 0, program_levels: [], notes: "x".repeat(1200) }, "k9", [{ attachment_name: "a.pdf" }], "RAW");
    await m.remove("k9");
    await m.requirements(2026);
    await m.pdp(2026);
    await m.savePdp(2026, { annual_review_and_reflection: "Reflection." });
  } finally { globalThis.fetch = realFetch; }
  return sent;
}
