// Approval pages, for chat apps that run tools without asking the user first, or
// that say they ask but haven't been seen to (redirects.ts names them).
// Joey also leaves out the instructions a helper sends on connecting, so "wait
// for a clear yes" can't be relied on there. Anything that would change myCPD is
// held until the user has read it on a page of their own helper and tapped the
// button. What then runs is what the page showed, not what the AI sends next.
// Claude asks by itself and never comes through here.

import { COLLEGES, type College } from "./colleges";
import { isAviation, isNewForm, NEW_FORM, DECLARATION, DECLARATION_LINE, EVIDENCE_NEEDED, TYPE_NEEDED, todayBrisbane } from "./rules";
import { getProfile, declared, getUploadSlot, newApproval, getApproval, decide, decision, dropApproval, type Approval } from "./store";
import { canSaveNewForm, getPack } from "./mycpd";
import { INSTRUCTIONS, type Ctx, type Tool } from "./tools";

type Row = [label: string, value: string, more?: string];
type Shown = (Pick<Approval, "heading" | "button" | "rows"> & { args?: unknown }) | { answer: unknown };
type Run = (name: string, args: any) => Promise<any>;

const hours = (x: any) => (["EA", "RP", "MO"] as const).map((k) => [k, Number(x[`${k.toLowerCase()}_hours`] ?? x.types?.[k] ?? 0)] as const).filter(([, h]) => h).map(([k, h]) => `${k} ${h} h`).join(", ") || "none";
const list = (v: unknown) => (Array.isArray(v) && v.length ? v.join(", ") : "none");
const daysAgo = (d: string) => { const n = Math.round((Date.parse(todayBrisbane()) - Date.parse(d)) / 86400_000); return n === 0 ? " (today)" : n === 1 ? " (yesterday)" : n > 1 ? ` (${n} days ago)` : ""; };
const entry = (x: any): Row => ["Entry", `${x.title} (${x.date})`];

async function uploads(c: Ctx, id: unknown): Promise<string> {
  const slot = await getUploadSlot(c.kv, String(id));
  if (slot && slot.member !== c.memberId) throw new Error("That upload link isn't yours. Make a new one with evidence_upload_link.");
  if (!slot?.files.length) throw new Error("The uploaded files aren't showing yet, which can take a minute. Ask the user to check the upload page lists them, then try again.");
  return list(slot.files.map((f) => f.name));
}

/** Stops before the page when the 2027 form can't be sent yet, so nobody approves something that can't be saved. */
const canSave = async (c: Ctx, ...dates: unknown[]) => !dates.some(isNewForm) || canSaveNewForm(await getPack(c.kv));
const changeable = async (c: Ctx, x: any) => { if (!(await canSave(c, x.date))) throw new Error(NEW_FORM); return x; };
/** The line in full on the year's first entry, then a short one. The button is the declaration each time. */
const declaration = async (c: Ctx, date: unknown): Promise<Row> =>
  ["Declaration to myCPD", (await declared(c.kv, c.memberId, String(date))) ? "Tapping the button makes the same declaration as before." : DECLARATION_LINE.replace(/ You'll see this.*$/, " Tapping the button makes that declaration."), DECLARATION];

/** What each tool that changes myCPD would do, in words for the page. answer: nothing to approve, so say this instead. */
const SHOW: Record<string, (a: any, c: Ctx, run: Run) => Promise<Shown>> = {
  quick_log: async (a, c, run) => {
    const isNew = isNewForm(a.date);
    if (!(await canSave(c, a.date))) return { answer: await run("quick_log", a) }; // saves nothing, gives the myCPD link
    const check = await run("check_draft", { ...a, key: undefined });
    if (!check.ok) return { answer: { saved: false, errors: check.errors } };
    if (isNew && !a.upload_id && String(a.notes ?? "").trim().length < 3) return { answer: { saved: false, errors: [EVIDENCE_NEEDED] } };
    return { heading: "Save this to myCPD?", button: isNew ? "Declare and save" : "Save it", ...(isNew ? { args: { ...a, declaration_agreed: true } } : {}), rows: [
      ["Title", check.title_as_saved], ...(isNew ? [["Activity type", String(a.activity_type)] as Row] : []), ["Date", `${a.date}${daysAgo(String(a.date))}`], ["Hours", hours(a)], ["Program-level requirements", list(a.program_levels)], ["Notes", String(a.notes ?? "") || "none"],
      ...(a.upload_id ? [["Evidence", await uploads(c, a.upload_id)] as Row] : []), ...(check.warnings?.length ? [["Worth checking", check.warnings.join("\n")] as Row] : []), ...(isNew ? [await declaration(c, a.date)] : []),
    ] };
  },
  update_activity: async (a, c, run) => {
    const x = await run("get_activity", { key: a.key }), rows: Row[] = [entry(x)];
    const isNew = isNewForm(a.date ?? x.date);
    if (!(await canSave(c, x.date, a.date))) return { answer: { saved: false, errors: [NEW_FORM] } };
    const change = (label: string, was: unknown, now: unknown) => { if (String(was) !== String(now)) rows.push([label, `${now}\n(was: ${was})`]); };
    if (isNew && !a.activity_type && !x.activity_type && !isNewForm(x.date)) return { answer: { saved: false, errors: [TYPE_NEEDED] } };
    if (a.title !== undefined) change("Title", x.title, a.title);
    if (a.activity_type) change("Activity type", x.activity_type ?? "none", a.activity_type);
    if (a.date !== undefined) change("Date", x.date, a.date);
    for (const k of ["EA", "RP", "MO"]) { const v = a[`${k.toLowerCase()}_hours`]; if (v !== undefined) change(`${k} hours`, x.types?.[k] ?? 0, v); }
    if (a.program_levels !== undefined) change("Program-level requirements", list(x.program_levels), list(a.program_levels));
    if (a.add_program_levels?.length) rows.push(["Add program-level requirements", list(a.add_program_levels)]);
    if (a.notes !== undefined) rows.push(["Replace the notes with", String(a.notes) || "nothing"], ["Notes now", x.notes || "none"]);
    if (a.append_notes) rows.push(["Add to the notes", String(a.append_notes)]);
    if (a.upload_id) rows.push(["Add evidence", await uploads(c, a.upload_id)]);
    return rows.length > 1 ? { heading: "Change this entry?", button: isNew ? "Declare and save" : "Change it", ...(isNew ? { args: { ...a, declaration_agreed: true } } : {}), rows: isNew ? [...rows, await declaration(c, a.date ?? x.date)] : rows } : { answer: { saved: false, errors: ["Nothing would change."] } };
  },
  delete_activity: async (a, _c, run) => {
    const x = await run("get_activity", { key: a.key });
    if (x.title.trim() !== String(a.title).trim()) return { answer: { deleted: false, error: `The title doesn't match the entry ("${x.title}"). Nothing deleted.` } };
    return { heading: "Delete this entry?", button: "Delete it", rows: [entry(x), ["Hours", hours(x)], ["Notes", x.notes || "none"], ["Attachments", list(x.attachments)], ["Careful", "This can't be undone."]] };
  },
  attach_uploads: async (a, c, run) => ({ heading: "Attach this to myCPD?", button: "Attach it", rows: [entry(await changeable(c, await run("get_activity", { key: a.key }))), ["Files", await uploads(c, a.upload_id)]] }),
  attach_file: async (a, c, run) => ({ heading: "Attach this to myCPD?", button: "Attach it", rows: [entry(await changeable(c, await run("get_activity", { key: a.key }))), ["File", `${a.name} (about ${Math.max(1, Math.round(String(a.base64).length * 0.75 / 1024))} KB)`]] }),
  attach_text_document: async (a, c, run) => ({ heading: "Attach this to myCPD?", button: "Attach it", rows: [entry(await changeable(c, await run("get_activity", { key: a.key }))), ["Heading", String(a.title)], ["Text", String(a.text)]] }),
  append_pdp: async (a) => ({ heading: "Add this to your PDP?", button: "Add it", rows: [["Year", String(a.year ?? "this year")], ["Added to the annual review and reflection", String(a.text)]] }),
  tag_avmo: (a, c, run) => tagging(a, c, run, true),
  untag_avmo: (a, c, run) => tagging(a, c, run, false),
  tag_college: (a, c, run) => tagging(a, c, run, !a.remove, `${COLLEGES[a.college as College].covers} CPD`),
};

async function tagging(a: any, c: Ctx, run: Run, adding: boolean, what = "aviation CPD"): Promise<Shown> {
  const all = (await run("list_activities", { year: a.year })).activities as any[];
  const picked = all.filter((x) => a.keys.includes(x.key));
  if (!picked.length) return { answer: { error: "None of those keys are in that year." } };
  return { heading: adding ? `Mark these as ${what}?` : `Take the ${what.replace(/ CPD$/, "")} mark off these?`, button: adding ? "Mark them" : "Take it off", rows: picked.map((x) => [x.date, x.title]) };
}

/** True when this call would change myCPD. Previews, and tools that only keep a setting in the helper, don't. */
async function changesMyCpd(name: string, a: any, c: Ctx): Promise<boolean> {
  if (!Object.hasOwn(SHOW, name)) return false;
  if (name === "tag_college") return a.mode === "apply" && !!a.keys?.length && !!(await getProfile(c.kv, c.memberId))?.colleges?.includes(a.college);
  if (!name.endsWith("tag_avmo")) return true;
  return a.mode === "apply" && !!a.keys?.length && isAviation(await getProfile(c.kv, c.memberId)); // otherwise the tool itself says what's missing
}
export const NEEDS_APPROVAL = Object.keys(SHOW);

const HELD = " In this app the user approves it on a web page: calling this saves nothing and returns a link to that page, so call it once the draft is ready instead of waiting for a yes in the chat.";
const HELD_LOG = " In this app, call it once they say yes to check_draft's reply. It saves nothing: it returns a link to the page where they save it.";
const FINISH = "finish_approved";

// The AIs in these apps are smaller and stiffer than Claude, so the helper words the replies people
// see most: the draft, the link and "saved". The declaration is only on the page, where it's exact.
const SEND = "Send the user the text in reply exactly as it is, with nothing before or after it.";
const MANNER = `How to talk in this app: like a friendly colleague, in a few short plain sentences. No headings, bullet points or bold labels. Don't explain how you worked something out, mention hours that are zero, or ask more than one question. When a tool's answer has a reply in it: ${SEND[0].toLowerCase()}${SEND.slice(1)}`;
const TYPE_NAMES = { EA: "educational activities (EA)", RP: "reviewing performance (RP)", MO: "measuring outcomes (MO)" } as const;
const PLR_NAMES: Record<string, string> = { CSP: "Culturally Safe Practice", HI: "Health Inequities", EP: "Professionalism and Ethical Practice" };
const both = (l: string[]) => (l.length > 1 ? `${l.slice(0, -1).join(", ")} and ${l.at(-1)}` : l[0] ?? "");
const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const spoken = (day: string) => { const d = new Date(`${day}T00:00:00Z`); return `${DAYS[d.getUTCDay()]} ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`; };
const spokenHours = (a: any) => both((["EA", "RP", "MO"] as const).map((k) => [k, Number(a[`${k.toLowerCase()}_hours`] ?? 0)] as const).filter(([, h]) => h > 0)
  .map(([k, h]) => `${h} ${h === 1 ? "hour" : "hours"} of ${TYPE_NAMES[k]}`));

/** A new entry's draft as the user reads it. */
function draftReply(a: any, check: any): string {
  const plrs = (a.program_levels ?? []).map((p: string) => PLR_NAMES[p] ?? p), twice = (check.warnings as string[]).find((w) => w.startsWith("Possible duplicate"));
  return [
    `Here's your entry for ${spoken(String(a.date))}:`,
    `**${check.title_as_saved}**\n${spokenHours(a)}${a.activity_type ? `, logged as "${String(a.activity_type).trim()}"` : ""}.${plrs.length ? ` It counts towards ${both(plrs)}.` : ""}`,
    String(a.notes ?? "").trim() || "There are no notes yet.",
    ...(twice ? [`One thing: you already have ${/"(.*)" on /.exec(twice)?.[0].slice(0, -4) ?? "something similar"} on that day, so check it isn't the same one.`] : []),
    ...(String(a.notes ?? "").trim() ? ["I've written the notes up from what you told me. Anything you didn't say is only a suggestion, so change or cut whatever isn't right."] : []),
    "Happy with it? Say yes and I'll give you the link to save it, or tell me what to change.",
  ].join("\n\n");
}
const HOW = `Nothing has changed yet. ${SEND} Stop and wait until they say done. Only then call ${FINISH} with this approval_id.`;

/** The tools as an app that doesn't ask first sees them. */
export function withApproval(tools: Tool[]): Tool[] {
  const run: (c: Ctx) => Run = (c) => (name, args) => tools.find((t) => t.name === name)!.run(args, c);
  return [...tools.map((t): Tool => {
    if (t.name === "get_rules") return { ...t, description: `${t.description}\n\n${INSTRUCTIONS}`, run: async (a, c) => ({ in_this_app: MANNER, ...((await t.run(a, c)) as object) }) }; // this app doesn't pass them on
    if (t.name === "check_draft") return { ...t, run: async (a, c) => {
      const r: any = await t.run(a, c);
      if (!r.ok || r.how_to_log || a.key) return r;
      const { declaration: _d, declaration_next: _n, ...rest } = r; // the page asks for it
      return { reply: draftReply(a, r), next: `If a warning is about the notes, improve them and run this once more first. Then: ${SEND} If they want changes, make them and run this again. Once they say yes, call quick_log with the same details.`, ...rest };
    } };
    if (!Object.hasOwn(SHOW, t.name)) return t;
    return { ...t, description: t.description + (t.name === "quick_log" ? HELD_LOG : HELD), run: async (a, c) => {
      if (!(await changesMyCpd(t.name, a, c))) return t.run(a, c);
      const shown = await SHOW[t.name](a, c, run(c));
      if ("answer" in shown) return shown.answer;
      const id = await newApproval(c.kv, { member: c.memberId, tool: t.name, args: a, ...shown });
      const link = `${c.origin}/approve/${id}`;
      return { reply: `Here's the page to check it over:\n${link}\n\nIf you're happy with it, tap "${shown.button}", then come back here and say done.`, saved: false, needs_approval: true, approval_id: id, link, expires: "in 1 hour", next: HOW };
    } };
  }), {
    name: FINISH,
    description: "Makes a change the user has approved on its web page, exactly as the page showed it. Call only after they say they've approved it. Each approval works once.",
    inputSchema: { type: "object", properties: { approval_id: { type: "string" } }, required: ["approval_id"], additionalProperties: false },
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: true },
    run: async (a, c) => {
      const id = String(a.approval_id), p = await getApproval(c.kv, id);
      if (!p || p.member !== c.memberId || used.has(id)) return { done: false, error: "That approval has expired or was already used. If the change wasn't made, start it again." };
      const said = await waitForDecision(c.kv, id);
      if (!said) return { done: false, error: `The user hasn't tapped the button on the page yet, or it hasn't come through (it can take a minute). Ask them to check ${c.origin}/approve/${id}, then try again. Nothing has changed.` };
      if (used.has(id)) return { done: false, error: "That approval was already used." }; // asked twice at once
      used.add(id); // before the change, so it can't be made twice
      await dropApproval(c.kv, id);
      if (said === "no") return { done: false, declined: true, note: "The user said no on the page. Nothing has changed. Ask what they'd like different." };
      const res: any = await tools.find((t) => t.name === p.tool)!.run(p.args, c);
      if (p.tool !== "quick_log" || !res.saved) return res;
      return { reply: `That's saved in myCPD: ${res.title}, ${spoken(String(res.date))}.${(p.args as any).upload_id ? "" : " If you've got a certificate for it, tell me and I'll give you a link to add it."}`, next: SEND, ...res };
    },
  }];
}

// KV can go on showing an approval for a minute after it is deleted; this stops a second go meanwhile.
const used = new Set<string>();
// The tap is written by a browser and read by the chat's request, and KV can take a little while to show it.
// Joey gives up on a tool after 60 seconds, so this stops well before.
let waitMs = 4000;
export const setApprovalWaitMs = (ms: number) => { waitMs = ms; }; // tests
async function waitForDecision(kv: KVNamespace, id: string) {
  for (let i = 0; ; i++) {
    const d = await decision(kv, id);
    if (d || i === 5) return d;
    await new Promise((r) => setTimeout(r, waitMs));
  }
}

const esc = (v: string) => v.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** Answers /approve/<id>; null for any other address. Opening the page changes nothing: only the button does. */
export async function approveRoute(request: Request, kv: KVNamespace, page: (body: string, status?: number, headers?: Headers) => Response): Promise<Response | null> {
  const id = /^\/approve\/([\w-]+)$/.exec(new URL(request.url).pathname)?.[1];
  if (!id || (request.method !== "GET" && request.method !== "POST")) return null;
  const show = (body: string, status = 200) => page(body, status, new Headers({
    "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'", "Referrer-Policy": "no-referrer",
  }));
  const p = await getApproval(kv, id);
  if (!p) return show("<h1>Link expired</h1><p>This page has expired or was already used. Ask in the chat for a new one.</p>", 404);
  if (request.method === "POST") {
    const said = (await request.formData().catch(() => null))?.get("decision");
    if (said !== "yes" && said !== "no") return show("<h1>That didn't work</h1><p>Go back and tap one of the buttons.</p>", 400);
    await decide(kv, id, said);
    return show(said === "yes"
      ? "<h1>One more step</h1><p>Thanks, that's approved. Go back to the chat and say <strong>done</strong>. It isn't in myCPD until the chat tells you it is.</p>"
      : "<h1>No worries</h1><p>Nothing has changed. Go back to the chat and say what you'd like different.</p>");
  }
  return show(`<h1>${esc(p.heading)}</h1>
<dl>${p.rows.map(([k, v, more]) => `<dt class="note">${esc(k)}</dt><dd style="margin:0 0 1rem;white-space:pre-wrap;overflow-wrap:anywhere">${esc(v)}${more ? `<details><summary>Read it in full</summary>${esc(more)}</details>` : ""}</dd>`).join("")}</dl>
<form method="post"><button name="decision" value="yes">${esc(p.button)}</button><button name="decision" value="no">No, go back</button></form>
<p class="note">Check it's right: this is what will be sent to myCPD. This page works for an hour.</p>`);
}
