// What Claude is told on connecting, what version says when the release lookup
// fails, and HEAD on download links. Nothing real is contacted.
import { test } from "node:test";
import assert from "node:assert/strict";
import { INSTRUCTIONS, TOOLS, type Ctx } from "../src/tools";
import { fileRoute } from "../src/files";
import { getDownload, putDownload } from "../src/store";
import { VERSION } from "../src/version";
import { memoryKv } from "./memory-kv";

const ctx = (profile?: object): Ctx => ({ kv: memoryKv(profile ? { "profile:M1": profile } : {}), origin: "https://x.test", ua: "UA", memberId: "M1", session: async () => ({ accessToken: "AT", memberId: "M1", expiresAt: 9e12 }) });
const run = (name: string, c: Ctx, a: any = {}) => TOOLS.find((t) => t.name === name)!.run(a, c) as Promise<any>;
const offline = () => { globalThis.fetch = (async () => new Response("", { status: 404 })) as typeof fetch; };

test("the instructions are short enough to arrive whole, and send Claude to get_rules", () => {
  assert.ok(INSTRUCTIONS.length < 1000, `${INSTRUCTIONS.length} characters`); // Duncan's app cut them at under 4,000
  assert.match(INSTRUCTIONS, /call get_rules once/);
  assert.match(INSTRUCTIONS, /clear yes/);
  assert.match(TOOLS.find((t) => t.name === "get_rules")!.description, /Call once per chat, before any other CPD tool/);
});

test("get_rules carries everything the instructions used to", async () => {
  offline();
  const avmo = await run("get_rules", ctx({ role: "AVMO" }));
  assert.match(avmo.today, /^\d{4}-\d\d-\d\d \(\w+day, Brisbane\)$/); // some AIs don't know the date
  assert.equal(Object.keys(avmo)[0], "today");
  assert.match(avmo.rules, /RACGP myCPD rules[\s\S]*AVMO add-on/);
  assert.equal(avmo.setup, undefined);
  const c = ctx(), fresh = await run("get_rules", c);
  assert.match(fresh.setup, /ask one setup question/);
  assert.match(fresh.rules, /RACGP myCPD rules/);
  const saved = await run("set_profile", c, { role: "AVMO" });
  assert.match(saved.rules_added, /^AVMO add-on/); // only what get_rules didn't already give
});

const API = "https://api.github.com/", SITE = "https://github.com/";
const github = (api: () => Response, site: () => Response) => {
  globalThis.fetch = (async (u: any) => (String(u).startsWith(API) ? api() : String(u).startsWith(SITE) ? site() : new Response("", { status: 404 }))) as typeof fetch;
};
const redirect = (tag: string) => () => new Response(null, { status: 302, headers: { Location: `${SITE}dmacwalter/mycpd-helper/releases/tag/${tag}` } });
const release = async () => { const { latest_release, update_waiting, update_check, how_to_update } = await run("version", ctx({ role: "MO" })); return { latest_release, update_waiting, update_check, how: !!how_to_update }; };

test("a failed release lookup is not reported as up to date", async () => {
  github(() => new Response("", { status: 403 }), () => new Response("", { status: 429 }));
  const r = await release();
  assert.deepEqual([r.latest_release, r.update_waiting, r.how], ["unknown", null, false]);
  assert.match(r.update_check, /API answered HTTP 403.*website answered HTTP 429/);
  github(() => { throw new TypeError("no network"); }, () => { throw new TypeError("no network"); });
  assert.match((await release()).update_check, /couldn't be reached/);
});

test("the website's latest-release link is used when the API refuses", async () => {
  const no = () => new Response("", { status: 403 });
  github(no, redirect("v99.0.0"));
  assert.deepEqual(await release(), { latest_release: "99.0.0", update_waiting: true, update_check: undefined, how: true });
  github(no, redirect(`v${VERSION}`));
  assert.equal((await release()).update_waiting, false);
  github(() => Response.json({ tag_name: "v0.0.1" }), () => assert.fail("not needed"));
  assert.deepEqual(await release(), { latest_release: "0.0.1", update_waiting: false, update_check: undefined, how: false });
});

test("HEAD on a download link matches GET, has no body and doesn't use the link up", async () => {
  const kv = memoryKv(), page = (b: string, status = 200) => new Response(b, { status, headers: { "Content-Type": "text/html" } });
  const id = await putDownload(kv, "Made-up form.pdf", "application/pdf", new TextEncoder().encode("%PDF-made-up").buffer as ArrayBuffer);
  const ask = async (method: string, path: string) => {
    const r = await fileRoute(new Request(`https://x.test${path}`, { method }), kv, page);
    return r && { status: r.status, headers: Object.fromEntries(r.headers), body: await r.text() };
  };
  const path = `/files/${id}/Made-up%20form.pdf`;
  const head = (await ask("HEAD", path))!, get = (await ask("GET", path))!;
  assert.deepEqual([head.status, head.body, get.body], [200, "", "%PDF-made-up"]);
  assert.deepEqual(head.headers, get.headers);
  assert.equal(head.headers["content-length"], "12");
  assert.ok(await getDownload(kv, id));
  const gone = `/files/${"x".repeat(24)}/a.pdf`, goneHead = (await ask("HEAD", gone))!, goneGet = (await ask("GET", gone))!;
  assert.deepEqual([goneHead.status, goneHead.body, goneHead.headers], [404, "", goneGet.headers]);
  assert.equal(await ask("POST", path), null);
});
