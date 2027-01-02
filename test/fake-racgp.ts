// A made-up RACGP: sign-in and a myCPD that remembers what was saved. Nothing real is contacted.
import { toMyCpdDate, todayBrisbane } from "../src/rules";
import { PACK } from "./racgp-calls";

const b64 = (o: object) => btoa(JSON.stringify(o)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
export const LOGIN = { username: "made.up", password: "made-up-password" };
export const START_KV = { "racgp:query_pack:v2": PACK, "profile:12345": { role: "AVMO" }, "rules:live": { failed: true } };

export function fakeRacgp() {
  const rows = new Map<string, any>([["old", { activitykey: "old", date: toMyCpdDate(todayBrisbane()), title: "Made-up asthma talk", hours: 1, cpd_types: [{ type: "EA", hours: 1 }], history_record_type: "QUICK_LOG", description: "Made-up notes.", program_levels: [], attachments: [] }]]);
  const ops: string[] = [];
  let n = 0;
  const answer = async (request: Request): Promise<Response> => {
    const url = new URL(request.url);
    if (url.pathname === "/api/v1/authn") {
      const b: any = await request.json();
      return b.username === LOGIN.username && b.password === LOGIN.password ? Response.json({ status: "SUCCESS", sessionToken: "s" }) : Response.json({}, { status: 401 });
    }
    if (url.pathname.endsWith("/v1/authorize")) return new Response(null, { status: 302, headers: { Location: "https://mycpd.racgp.org.au/implicit/callback?code=c" } });
    if (url.pathname.endsWith("/v1/token")) return Response.json({ access_token: "AT", expires_in: 3600, id_token: `x.${b64({ memberid: "12345" })}.x` });
    if (url.pathname !== "/graphql") return new Response("", { status: 404 }); // release checks and the like
    const { operationName: op, variables: v } = (await request.json()) as any;
    ops.push(op);
    if (op === "listActivities") return Response.json({ data: { getMemberActivities: { items: [...rows.values()], nextToken: null } } });
    if (op === "activityByKey") return Response.json({ data: { getMemberActivityByKey: rows.get(v.activitykey) ?? null } });
    if (op === "saveQuickLog") {
      const { activitykey, memberid: _m, ...rest } = v, key = activitykey ?? `new${++n}`;
      rows.set(key, { ...rest, activitykey: key, history_record_type: "QUICK_LOG" });
      return Response.json({ data: { saveQuickLogActivity: { activitykey: key, title: v.title } } });
    }
    if (op === "deleteQuickLog") { rows.delete(v.activitykey); return Response.json({ data: {} }); }
    return new Response("", { status: 500 });
  };
  return { rows, ops, answer };
}
