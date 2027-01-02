// Joey (and MCP Agent), start to finish through the whole Worker: it registers, signs in, and
// can change nothing in myCPD until the user taps yes on a page. Claude's side
// of the same Worker is checked to be as it was. Nothing real is contacted.
import { mock, test } from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { TOOLS, setKeyWaitMs } from "../src/tools";
import { NEEDS_APPROVAL, setApprovalWaitMs } from "../src/approve";
import { JOEY_REDIRECT, MCP_AGENT_REDIRECT } from "../src/redirects";
import { memoryKv } from "./memory-kv";
import { fakeRacgp, LOGIN, START_KV } from "./fake-racgp";

// The OAuth library is made for Workers; this is the one piece of them it needs here.
registerHooks({
  resolve: (s, c, next) => (s === "cloudflare:workers" ? { url: "data:text/javascript,export class WorkerEntrypoint {}; export const env = {};", shortCircuit: true } : next(s, c)),
});
const worker = (await import("../src/index")).default as any;
setKeyWaitMs(0); setApprovalWaitMs(0);

mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-12-31T02:00:00Z") }); // a day on myCPD's old form
const HOST = "https://cpd.test", CLAUDE = "https://claude.ai/api/mcp/auth_callback", D = "2026-12-31";
const s256 = async (v: string) => Buffer.from(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(v))).toString("base64url");

function setup() {
  const kv: any = memoryKv(START_KV), racgp = fakeRacgp();
  kv.list = async ({ prefix = "" } = {}) => ({ keys: [...kv.m.keys()].filter((k: string) => k.startsWith(prefix)).map((name: string) => ({ name })), list_complete: true });
  globalThis.fetch = (async (u: any, i: any) => racgp.answer(new Request(u, i))) as typeof fetch;
  const env = { OAUTH_KV: kv, RACGP_CLIENT_ID: "made-up" };
  const ask = (path: string, init?: RequestInit): Promise<Response> => worker.fetch(new Request(path.startsWith("http") ? path : HOST + path, init), env, { waitUntil() {}, passThroughOnException() {}, props: {} });
  const json = (body: unknown, more = {}) => ({ method: "POST", headers: { "Content-Type": "application/json", ...more }, body: JSON.stringify(body) });
  const form = (o: Record<string, string>, more = {}) => ({ method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded", Origin: HOST, ...more }, body: new URLSearchParams(o).toString() });
  const register = (redirect_uris: string[], name = "Joey") => ask("/oauth/register", json({ client_name: name, redirect_uris, grant_types: ["authorization_code", "refresh_token"], response_types: ["code"], token_endpoint_auth_method: "none", scope: "mcp" }));
  const authorize = async (client_id: string, redirect_uri: string, verifier = "v".repeat(64)) =>
    ask("/authorize?" + new URLSearchParams({ response_type: "code", client_id, redirect_uri, state: "st", code_challenge: await s256(verifier), code_challenge_method: "S256", scope: "mcp" }));
  const connect = async (redirect: string, name: string) => {
    const { client_id } = (await (await register([redirect], name)).json()) as any;
    const signIn = await authorize(client_id, redirect), html = await signIn.text();
    assert.equal(signIn.status, 200, html);
    const cookie = signIn.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");
    const done = await ask("/authorize", form({ handle: /name="handle" value="([^"]+)"/.exec(html)![1], ...LOGIN, decision: "approve" }, { Cookie: cookie }));
    assert.equal(done.status, 302, await done.clone().text());
    const to = new URL(done.headers.get("Location")!);
    assert.ok(to.href.startsWith(redirect) && to.searchParams.get("state") === "st", to.href);
    const token: any = await (await ask("/oauth/token", form({ grant_type: "authorization_code", code: to.searchParams.get("code")!, redirect_uri: redirect, client_id, code_verifier: "v".repeat(64) }))).json();
    assert.ok(token.access_token && token.refresh_token, JSON.stringify(token));
    const rpc = async (method: string, params: any = {}) => ((await (await ask("/mcp", json({ jsonrpc: "2.0", id: 1, method, params }, { Authorization: `Bearer ${token.access_token}` }))).json()) as any).result;
    const call = async (tool: string, args: any = {}) => { const r = await rpc("tools/call", { name: tool, arguments: args }); return r.isError ? { failed: r.content[0].text } : JSON.parse(r.content[0].text); };
    return { html, rpc, call };
  };
  const tap = async (link: string, said: string) => (await ask(link, form({ decision: said }))).text();
  return { ...racgp, kv, ask, register, authorize, connect, tap };
}
const DRAFT = { title: "Made-up <b>hypoxia</b> lecture", date: D, ea_hours: 1, notes: "Made-up notes about a lecture." };

test("only the named apps' own addresses get past sign-in, not every app's", async () => {
  const { register, authorize } = setup();
  for (const bad of ["evil://mcp-oauth/callback", "joey://other/callback", "joey://mcp-oauth/callback/x", "joey:/mcp-oauth/callback", "com.thinkdefinecreate.mcpagent://oauth/callback", "com.thinkdefinecreate.mcpagent:/oauth/callback/x", "com.thinkdefinecreate.other:/oauth/callback", "http://example.com/cb"]) assert.equal((await register([bad])).status, 400, bad);
  for (const good of [JOEY_REDIRECT, MCP_AGENT_REDIRECT]) assert.equal((await register([good])).status, 201, good);
  // An app may list its own address beside an https one, as Cursor does, but can't use it.
  const both = await register(["cursor://made-up/callback", "https://made-up.example/cb"], "Cursor");
  assert.equal(both.status, 201);
  const { client_id } = (await both.json()) as any;
  const no = await authorize(client_id, "cursor://made-up/callback");
  assert.equal(no.status, 400);
  assert.doesNotMatch(await no.text(), /password/);
  assert.equal((await authorize(client_id, "https://made-up.example/cb")).status, 200);
});

test("Joey saves only what the user approved on the page, once", async () => {
  const { rows, ask, connect, tap } = setup();
  const { html, rpc, call } = await connect(JOEY_REDIRECT, "Joey");
  assert.match(html, /just started signing in from Joey/);
  assert.match(html, /OpenRouter/);
  const { tools } = await rpc("tools/list");
  assert.deepEqual(tools.map((t: any) => t.name), [...TOOLS.map((t) => t.name), "finish_approved"]);
  assert.match(tools.find((t: any) => t.name === "get_rules").description, /Never inflate hours/);

  const held = await call("quick_log", DRAFT);
  assert.deepEqual([held.saved, held.needs_approval, rows.size], [false, true, 1]);
  const early = await call("finish_approved", { approval_id: held.approval_id });
  assert.deepEqual([early.done, rows.size], [false, 1]);

  const seen = await ask(held.link), text = await seen.text();
  assert.match(text, /Made-up &#60;b&#62;hypoxia/); // shown as typed, never run as a page
  assert.match(text, /EA 1 h[\s\S]*Made-up notes about a lecture/);
  assert.match(text, /\((today|yesterday|\d+ days ago)\)/);
  assert.match(text, /notes are short for an audit/);
  assert.match(seen.headers.get("Content-Security-Policy")!, /frame-ancestors 'none'/);
  assert.equal((await call("finish_approved", { approval_id: held.approval_id })).done, false); // looking isn't approving

  assert.match(await tap(held.link, "yes"), /say <strong>done/);
  assert.equal(rows.size, 1);
  const both = await Promise.all([1, 2].map(() => call("finish_approved", { approval_id: held.approval_id })));
  assert.deepEqual([both.filter((r) => r.saved).length, rows.size], [1, 2]);
  assert.equal((await call("finish_approved", { approval_id: held.approval_id })).done, false);
  assert.equal((await ask(held.link)).status, 404);
});

test("MCP Agent signs in, and its changes wait for the page too", async () => {
  const { rows, connect, tap } = setup();
  const { html, call } = await connect(MCP_AGENT_REDIRECT, "MCP Agent");
  assert.match(html, /just started signing in from MCP Agent/);
  assert.doesNotMatch(html, /Joey|OpenRouter/);
  const held = await call("quick_log", DRAFT);
  assert.deepEqual([held.saved, held.needs_approval, rows.size], [false, true, 1]);
  await tap(held.link, "yes");
  assert.equal((await call("finish_approved", { approval_id: held.approval_id })).saved, true);
  assert.equal(rows.size, 2);
});

test("Fred and YamabikoChat come back to the phone itself, and their changes wait for the page too", async () => {
  for (const [name, redirect, ai] of [["Free MCP Client", "http://127.0.0.1:54321/callback", /Apple's|Apple&#39;s/], ["YamabikoChat", "http://127.0.0.1:50000/callback", /the AI you chose in YamabikoChat/]] as const) {
    const { rows, connect, tap } = setup();
    const { html, call } = await connect(redirect, name);
    assert.match(html, /the app on this phone or tablet/);
    assert.match(html, ai);
    assert.doesNotMatch(html, /app on your computer/);
    const held = await call("quick_log", DRAFT);
    assert.deepEqual([held.saved, held.needs_approval, rows.size], [false, true, 1], name);
    await tap(held.link, "yes");
    assert.equal((await call("finish_approved", { approval_id: held.approval_id })).saved, true);
  }
});

test("Fred gets year-end forms as a page link, however it writes the set's name", async () => {
  const { rows, connect } = setup(), year = D.slice(0, 4);
  const { call } = await connect("http://127.0.0.1:54321/callback", "Free MCP Client");
  const none = await call("year_end_forms", { sets: "serco_ahs", year });
  assert.equal(none.sets[0].made, false);
  rows.get("old").title = "AVMO: Made-up hypoxia talk";
  for (const sets of ["serco_ahs", "Serco", "Serco AVMO summary", '["serco_ahs"]', "['serco_ahs']", ["Serco_AHS"]]) {
    const r = await call("year_end_forms", { sets, year, include_pdp: "false", name: "Dr Made Up", descriptions: "" });
    assert.ok(!r.failed, JSON.stringify([sets, r.failed]));
    assert.deepEqual([r.sets.length, r.sets[0].set, r.sets[0].entries], [1, "serco_ahs", 1]);
    assert.match(r.sets[0].page, /^https:\/\/cpd\.test\/fill\//);
    assert.ok(!r.sets[0].fill && !/sandbox|curl/.test(JSON.stringify(r)) && !r.sets[0].name_blank);
  }
  assert.ok((await call("avmo_logbook", { layout: "IAM", year })).name_blank);
  assert.match((await call("avmo_logbook", { layout: "navy", year })).failed, /Use iam, serco_ahs, generic/);
});

test("Claude Code and other apps on a computer work as before", async () => {
  const { rows, connect } = setup();
  const { html, call } = await connect("http://127.0.0.1:54321/callback", "Claude Code");
  assert.match(html, /app on your computer/);
  assert.equal((await call("quick_log", DRAFT)).saved, true);
  assert.equal(rows.size, 2);
});

test("asking an ACAsM tool for hours points back to progress, not to a question", async () => {
  const { connect } = setup();
  const { rpc, call } = await connect(MCP_AGENT_REDIRECT, "MCP Agent");
  assert.match((await call("acasm_progress", { year: 2026 })).note, /call progress now instead/);
  const says = Object.fromEntries((await rpc("tools/list")).tools.map((t: any) => [t.name, t.description]));
  assert.match(says.progress, /^How many CPD hours/);
  for (const t of ["acasm_progress", "iam_progress", "casa_progress"]) assert.match(says[t], /Not for RACGP hours: use progress/);
});

test("no on the page, a bad draft or a wrong title changes nothing", async () => {
  const { rows, ops, connect, tap } = setup();
  const { call } = await connect(JOEY_REDIRECT, "Joey");
  const del = await call("delete_activity", { key: "old", title: "Made-up asthma talk" });
  await tap(del.link, "no");
  assert.equal((await call("finish_approved", { approval_id: del.approval_id })).declined, true);
  assert.equal((await call("quick_log", { ...DRAFT, date: "2999-01-01" })).errors.length > 0, true);
  assert.equal((await call("delete_activity", { key: "old", title: "Something else" })).deleted, false);
  assert.match((await call("update_activity", { key: "old", upload_id: "x" })).failed, /aren't showing yet/);
  assert.deepEqual([rows.size, ops.filter((o) => /save|delete/i.test(o))], [1, []]);
});

test("the page shows what an edit, a delete and a tag would do", async () => {
  const { rows, ask, connect, tap } = setup();
  const { call } = await connect(JOEY_REDIRECT, "Joey");
  const through = async (tool: string, args: any, ...expect: RegExp[]) => {
    const h = await call(tool, args), text = await (await ask(h.link)).text();
    for (const e of expect) assert.match(text, e);
    await tap(h.link, "yes");
    return call("finish_approved", { approval_id: h.approval_id });
  };
  assert.equal((await through("update_activity", { key: "old", title: "Made-up asthma update", append_notes: "One more line." }, /Made-up asthma update\n\(was: Made-up asthma talk\)/, /Add to the notes[\s\S]*One more line/)).saved, true);
  assert.equal((await call("tag_avmo", { mode: "preview" })).changes_nothing, true); // previews aren't held
  assert.equal((await through("tag_avmo", { mode: "apply", year: 2026, keys: ["old"] }, /Made-up asthma update/)).results[0].result, "done");
  assert.equal(rows.get("old").title, "AVMO: Made-up asthma update");
  await call("set_profile", { colleges: ["legal"] });
  assert.equal((await through("tag_college", { college: "legal", mode: "apply", year: 2026, keys: ["old"] }, /Mark these as legal and forensic medicine CPD/)).results[0].result, "done");
  assert.equal(rows.get("old").title, "AVMO: LEGAL: Made-up asthma update");
  const made = await call("college_cpd", { college: "legal", year: 2026, make: true }); // only reads, so it isn't held
  assert.deepEqual([made.made, made.entries.length, /LEGAL%20CPD%202026\.pdf$/.test(made.pdf)], [true, 1, true]);
  assert.match(await (await ask(made.csv)).text(), /"Made-up asthma update"/);
  assert.equal((await through("tag_college", { college: "legal", mode: "apply", year: 2026, keys: ["old"], remove: true }, /Take the legal and forensic medicine mark off/)).results[0].result, "done");
  assert.equal((await through("delete_activity", { key: "old", title: "AVMO: Made-up asthma update" }, /can&#39;t be undone/)).deleted, true);
  assert.equal(rows.size, 0);
});

test("Claude works as before: same tools, same words, no extra step", async () => {
  const { rows, connect } = setup();
  const { rpc, call } = await connect(CLAUDE, "Claude");
  assert.deepEqual((await rpc("tools/list")).tools.map((t: any) => [t.name, t.description]).filter(([n]: any) => NEEDS_APPROVAL.includes(n) && !/^(un)?tag_/.test(n)),
    TOOLS.filter((t) => NEEDS_APPROVAL.includes(t.name) && !t.avmo && !t.college).map((t) => [t.name, t.description]));
  assert.ok(!(await rpc("tools/list")).tools.some((t: any) => t.name === "finish_approved"));
  assert.equal((await call("quick_log", DRAFT)).saved, true);
  assert.equal(rows.size, 2);
});

test("every tool that isn't read-only is either held for approval or known to leave myCPD alone", () => {
  const keepsToItself = ["casa_progress", "evidence_upload_link", "iam_flag", "set_profile", "set_requirements"]; // settings in the helper, or a link
  assert.deepEqual(TOOLS.filter((t) => !t.annotations.readOnlyHint).map((t) => t.name).sort(), [...NEEDS_APPROVAL, ...keepsToItself].sort());
});

test("until the store knows the 2027 form, a phone app gets the myCPD link, not an approval page that can't save it", async () => {
  mock.timers.setTime(Date.parse("2027-01-02T02:00:00Z"));
  const { rows, connect } = setup();
  const { call } = await connect(JOEY_REDIRECT, "Joey");
  const r = await call("quick_log", { ...DRAFT, date: "2027-01-01" });
  assert.deepEqual([r.saved, r.needs_approval, rows.size], [false, undefined, 1]);
  assert.match(r.link, /^https:\/\/mycpd\.racgp\.org\.au\/log\?activity_details=/);
});
