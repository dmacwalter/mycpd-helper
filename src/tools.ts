// The helper's tools. Read tools are marked read-only; write tools are marked
// so Claude asks first, and the rules text tells Claude to show a draft and
// wait for a clear yes.

import { MyCpd, getPack, StoreError, type Activity } from "./mycpd";
import { findNewKey, isProvisionalKey, type PendingKey } from "./keys";
import { SignInError, type Session } from "./racgp-auth";
import {
  checkDraft, rulesFor, pickRules, isAviation, hasAvmoPrefix, withAvmoPrefix, withoutAvmoPrefix, aviationLikelihood,
  iamMinimums, RACGP_MIN, acasmMinimums, inAcasm, ACASM_STATUSES, quickLogLink, todayBrisbane, LIMITS, PLRS, RULES_VERSION,
  isOptionalRequirement, OPTIONAL_NOTE, EMAIL_HINTS,
  type Profile, type Role, type Draft, type AcasmStatus,
  YEAR_END_GUIDE,
} from "./rules";
import { shapeActivities } from "./reply";
import { getProfile, setProfile, getTags, setTags, getPendingKey, setPendingKey, putDownload, newUploadSlot, getUploadSlot, takeUploadFiles, clearUploadSlot } from "./store";
import { textPdf, wordCount } from "./pdf";
import { iamPdf, ahsPdf, totalsOf, acasmPdf, acasmCsv, type LogRow, type AcasmRow } from "./logbook";
import { zip } from "./zip";
import { blankForms, type FormSet } from "./forms";
import { formFillerScript } from "./form-filler";
import { VERSION, UPSTREAM } from "./version";

export interface Ctx {
  kv: KVNamespace;
  origin: string;
  ua: string;
  memberId: string;
  session: () => Promise<Session>; // signs in (or reuses) only when called
}

type Json = Record<string, unknown>;
const RO = { readOnlyHint: true, openWorldHint: true };
const WRITE = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true };
const DESTRUCTIVE = { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: true };
const obj = (properties: Json, required: string[] = []) => ({ type: "object", properties, required, additionalProperties: false });
const year = { type: "integer", description: "CPD year, default this year" };
const draftProps = {
  title: { type: "string" },
  date: { type: "string", description: "YYYY-MM-DD (Australia/Brisbane)" },
  ea_hours: { type: "number", description: "0.5 h steps" },
  rp_hours: { type: "number", description: "0.5 h steps" },
  mo_hours: { type: "number", description: "0.5 h steps" },
  program_levels: { type: "array", items: { type: "string", enum: [...PLRS] } },
  notes: { type: "string", description: `At most ${LIMITS.notes} characters` },
};

interface Tool { name: string; description: string; inputSchema: Json; annotations: Json; avmo?: boolean; acasm?: boolean; run: (a: any, c: Ctx) => Promise<unknown> }

async function api(c: Ctx) {
  const s = await c.session();
  const m: MyCpd = new MyCpd(s, await getPack(c.kv), c.ua, async (key) => {
    // A temporary key from quick_log: find the entry's real key (waits up to about 10 s).
    const p = await getPendingKey(c.kv, c.memberId, key);
    if (p && !p.real) {
      p.real = (await waitForKey(m, p)) ?? undefined;
      if (p.real) await setPendingKey(c.kv, c.memberId, key, p); // later calls with the same temporary key skip the wait
    }
    return p?.real || key;
  });
  return m;
}
/** Links to the official blank forms, or a note saying where else to get them. */
async function blankFormLinks(c: Ctx, set: FormSet, y: number) {
  const links = [];
  for (const f of await blankForms(c.kv, c.session, set, y)) {
    const file = `${f.title} ${y} (blank).${f.ext}`;
    links.push({ form: f.title, link: `${c.origin}/files/${await putDownload(c.kv, file, f.type, f.data)}/${encodeURIComponent(file)}` });
  }
  return links.length ? { official_blank_forms: links, forms_expire: "in 1 hour" }
    : { official_blank_forms: [], forms_note: `No blank ${set === "iam" ? "IAM" : "Serco"} forms for ${y} here. ${set === "iam" ? "IAM emails them to AVMOs each November" : "Serco posts them in the MyCred CPD - AVMO milestone"}.` };
}
const thisYear = () => Number(todayBrisbane().slice(0, 4));

function summarise(acts: Activity[], include: (a: Activity) => boolean) {
  const t = { EA: 0, RP: 0, MO: 0 };
  for (const a of acts) if (include(a)) for (const k of ["EA", "RP", "MO"] as const) t[k] += a.types[k] ?? 0;
  return { ...t, total: t.EA + t.RP + t.MO };
}

function draftFrom(a: any): Draft {
  return {
    title: String(a.title ?? "").trim(), date: String(a.date ?? todayBrisbane()),
    ea_hours: Number(a.ea_hours ?? 0), rp_hours: Number(a.rp_hours ?? 0), mo_hours: Number(a.mo_hours ?? 0),
    program_levels: a.program_levels ?? [], notes: String(a.notes ?? ""),
  };
}
const normaliseTitle = (t: string) => (hasAvmoPrefix(t) ? withAvmoPrefix(t) : t.trim());

export const TOOLS: Tool[] = [
  // ---------- profile and rules ----------
  {
    name: "get_profile", description: "The user's role (MO, AVMO, SAVMO or RAVMO) and ACAsM standing (none, registrar, associate or fellow). Nothing else about them is kept.",
    inputSchema: obj({}), annotations: { ...RO, openWorldHint: false },
    run: async (_a, c) => (await getProfile(c.kv, c.memberId)) ?? { note: "No profile yet. Ask the three setup questions and call set_profile." },
  },
  {
    name: "set_profile",
    description: "Saves the role (MO, AVMO, SAVMO, RAVMO) and/or ACAsM standing (none, registrar, associate, fellow); the other is kept. Ask ACAsM only of RAVMOs (registrar if in training) and SAVMOs (usually fellow). Returns only the rules newly added.",
    inputSchema: obj({ role: { type: "string", enum: ["MO", "AVMO", "SAVMO", "RAVMO"] }, acasm: { type: "string", enum: [...ACASM_STATUSES] } }),
    annotations: { ...WRITE, openWorldHint: false, idempotentHint: true },
    run: async (a, c) => {
      const cur = await getProfile(c.kv, c.memberId);
      if (!a.role && !cur) return { saved: false, error: "Give a role the first time." };
      const acasm = (a.acasm ?? cur?.acasm) as AcasmStatus | undefined;
      const p: Profile = { role: (a.role ?? cur!.role) as Role, ...(acasm && acasm !== "none" ? { acasm } : {}) };
      await setProfile(c.kv, c.memberId, p);
      const t = await liveRules(c.kv);
      const added = [...(isAviation(p) && !isAviation(cur) ? [t.avmo] : []), ...(inAcasm(p) && !inAcasm(cur) ? [t.acasm] : [])];
      return { saved: p, ...(cur ? (added.length ? { rules_added: added.join("\n\n") } : {}) : { rules: rulesFor(p, t) }), note: "Saved. Follow these rules from now on in this chat; no new chat is needed." };
    },
  },
  {
    name: "get_rules", description: "The CPD rules for this user. Only if they aren't already in your instructions (they normally are).",
    inputSchema: obj({}), annotations: { ...RO, openWorldHint: false },
    run: async (_a, c) => { const t = await liveRules(c.kv); return { version: t.version, rules: rulesFor(await getProfile(c.kv, c.memberId), t) }; },
  },
  {
    name: "email_search_hints", description: "Where CPD turns up in email (senders, search terms) and what to skip. Call before searching the user's mail for unlogged CPD.",
    inputSchema: obj({}), annotations: { ...RO, openWorldHint: false },
    run: async (_a, c) => {
      const aviation = isAviation(await getProfile(c.kv, c.memberId));
      const { search_senders_aviation, ...h } = EMAIL_HINTS;
      return { ...h, search_senders: [...h.search_senders, ...(aviation ? search_senders_aviation : [])] };
    },
  },
  {
    name: "version", description: "Helper version, latest release, update steps if one is waiting, and whether RACGP sign-in works.",
    inputSchema: obj({}), annotations: RO,
    run: async (_a, c) => {
      let latest: string | null = null;
      try {
        const r = await fetch(`https://api.github.com/repos/${UPSTREAM}/releases/latest`, { headers: { "User-Agent": "mycpd-helper", Accept: "application/vnd.github+json" } });
        if (r.ok) latest = String(((await r.json()) as any).tag_name ?? "").replace(/^v/, "") || null;
      } catch { /* unknown */ }
      const newer = !!latest && latest.split(".").map(Number).some((n, i, arr) => {
        const mine = VERSION.split(".").map(Number);
        return arr.slice(0, i).every((m, j) => m === mine[j]) && n > (mine[i] ?? 0);
      });
      let sign_in = "works";
      try { await c.session(); } catch (e) { sign_in = (e as Error).message; }
      return {
        version: VERSION, latest_release: latest ?? "unknown", update_waiting: newer, racgp_sign_in: sign_in, profile_set: !!(await getProfile(c.kv, c.memberId)),
        rules_version: (await liveRules(c.kv)).version,
        ...(newer ? { how_to_update: "Updates install by themselves each morning (Mondays only for copies set up before 21 December 2026). To update now: on github.com open your copy of mycpd-helper, tap Actions, then Weekly update, then Run workflow and the green Run workflow button (on a phone, switch GitHub to desktop view first; if GitHub asks to enable workflows, enable them). Cloudflare redeploys in about 3 minutes; then ask again to check." } : {}),
      };
    },
  },

  // ---------- reading ----------
  {
    name: "progress", description: "RACGP progress for a year: hours against minimums, PLRs, CPR, PDP and what's outstanding.",
    inputSchema: obj({ year }), annotations: RO,
    run: async (a, c) => {
      const y = Number(a.year) || thisYear();
      const m = await api(c);
      const sum: any = await m.requirements(y);
      const groups: any[] = [], outstanding: string[] = [], optional: string[] = [];
      for (const req of sum.requirements ?? []) for (const g of req.category_group_requirements ?? []) {
        const opt = isOptionalRequirement(g.category_group_code, g.description);
        const parts = (g.category_requirements ?? []).map((x: any) => {
          const o = isOptionalRequirement(x.category_code, x.description);
          if (o && !opt) optional.push(x.description || x.category_code);
          return { code: x.category_code, name: x.description, hours: x.hours, minimum: x.minimum, completed: x.completed, ...(o ? { optional: true } : {}) };
        });
        groups.push({ code: g.category_group_code, name: g.description, hours: g.hours, minimum: g.minimum, completed: g.completed, ...(opt ? { optional: true } : {}), parts });
        if (opt) optional.push(g.description || g.category_group_code);
        else if (!g.completed) outstanding.push(g.description || g.category_group_code);
      }
      let pdp_status: string | null = null;
      try { pdp_status = (await m.pdp(y))?.pdp_status ?? null; } catch { /* left unknown */ }
      return { year: y, cycle: sum.cycle, state: outstanding.length ? `${outstanding.length} outstanding` : "complete", outstanding, ...(optional.length ? { optional, optional_note: OPTIONAL_NOTE } : {}), pdp_status, minimums: RACGP_MIN, groups };
    },
  },
  {
    name: "list_activities", description: "A year's activities, newest first: date, title, key, hours, types, kind. Optional title filter, since (YYYY-MM-DD) and limit (count covers all matches).",
    inputSchema: obj({ year, title_contains: { type: "string" }, since: { type: "string", description: "YYYY-MM-DD" }, limit: { type: "integer", minimum: 1 } }), annotations: RO,
    run: async (a, c) => {
      const y = Number(a.year) || thisYear();
      return shapeActivities(y, await (await api(c)).list(y), { title_contains: a.title_contains, since: a.since, limit: a.limit });
    },
  },
  {
    name: "get_activity", description: "One Quick Log activity in full: notes, PLR ticks and attachment names.",
    inputSchema: obj({ key: { type: "string" } }, ["key"]), annotations: RO,
    run: async (a, c) => {
      const x = await (await api(c)).get(String(a.key));
      if (!x) throw new Error("No Quick Log entry with that key. Only Quick Log entries can be opened this way.");
      const { raw_date: _r, ...rest } = x;
      return { ...rest, attachments: x.attachments.map((f) => decodeURIComponent(f.attachment_name)) };
    },
  },
  {
    name: "check_draft", description: "Checks a draft entry against the rules and looks for duplicates. Never saves. Run before showing a draft. Give key to check an edit of that entry.",
    inputSchema: obj({ ...draftProps, key: { type: "string", description: "When rechecking an edit: the entry's key (left out of the duplicate check)" } }, ["title", "date"]), annotations: RO,
    run: async (a, c) => {
      const d = draftFrom(a);
      let cur: Awaited<ReturnType<MyCpd["get"]>> = null;
      if (a.key) {
        cur = await (await api(c)).get(String(a.key));
        if (!cur) throw new Error("No Quick Log entry with that key.");
      }
      let existing: Activity[] = [];
      try { existing = await (await api(c)).list(Number(d.date.slice(0, 4)) || thisYear()); } catch { /* checked without duplicates */ }
      if (cur) existing = existing.filter((x) => x.key !== cur!.key && x.key !== a.key);
      const check = checkDraft(d, { profile: await getProfile(c.kv, c.memberId), existing, keepDate: !!cur && d.date === cur.date });
      return { ...check, title_as_saved: normaliseTitle(d.title), ...(cur ? { checked_as: "edit", key: cur.key } : {}) };
    },
  },
  {
    name: "quick_log_link", description: "Prefilled myCPD Quick Log link for the user to log it themselves (fallback).",
    inputSchema: obj(draftProps, ["title", "date"]), annotations: { ...RO, openWorldHint: false },
    run: async (a) => ({ link: quickLogLink(draftFrom(a)) }),
  },

  // ---------- writing ----------
  {
    name: "quick_log", description: "Saves a new Quick Log entry after the user's yes. Refuses on check_draft errors. Optional upload_id attaches files.",
    inputSchema: obj({ ...draftProps, upload_id: { type: "string" } }, ["title", "date"]), annotations: WRITE,
    run: async (a, c) => {
      const d = draftFrom(a);
      d.title = normaliseTitle(d.title);
      const m = await api(c);
      const existing = await m.list(Number(d.date.slice(0, 4)));
      const check = checkDraft(d, { profile: await getProfile(c.kv, c.memberId), existing });
      if (!check.ok) return { saved: false, errors: check.errors };
      const files = a.upload_id ? await uploadedFiles(c, String(a.upload_id)) : null;
      if (files && files.files.length > LIMITS.attachments) return { saved: false, errors: [`At most ${LIMITS.attachments} files per entry.`] };
      const attachments = files ? await m.upload(files.files) : [];
      const res = await m.save({ ...d, ea_hours: d.ea_hours!, rp_hours: d.rp_hours!, mo_hours: d.mo_hours!, program_levels: d.program_levels!, notes: d.notes! }, null, attachments);
      if (files) await files.clear();
      const pending: PendingKey = { date: d.date, title: res.title || d.title, before: existing.map((x) => x.key) };
      const real = await waitForKey(m, pending);
      const temporary = !real && isProvisionalKey(res.key);
      if (temporary) await setPendingKey(c.kv, c.memberId, res.key!, pending);
      const key = real ?? res.key ?? undefined;
      return { saved: true, key, ...(temporary ? { key_note: TEMP_KEY_NOTE } : key ? {} : { key_note: "Couldn't find the new entry's key yet; call list_activities before attaching anything." }), title: res.title, date: d.date, hours: check.total_hours, evidence: files?.files.map((f) => f.name) ?? [], warnings: check.warnings, note: "Shows in the CPD statement within about 5 minutes." };
    },
  },
  {
    name: "update_activity",
    description: "Changes a Quick Log entry after the user's yes. Omitted fields are kept; prefer add_program_levels and append_notes to replacing. Returns before and after.",
    inputSchema: obj({ key: { type: "string" }, ...draftProps, add_program_levels: { type: "array", items: { type: "string", enum: [...PLRS] } }, append_notes: { type: "string" }, upload_id: { type: "string" } }, ["key"]),
    annotations: WRITE,
    run: async (a, c) => {
      const m = await api(c);
      const cur = await m.get(String(a.key));
      if (!cur) throw new Error("No Quick Log entry with that key. Only Quick Log entries can be changed.");
      const before = { title: cur.title, date: cur.date, ea_hours: cur.types.EA ?? 0, rp_hours: cur.types.RP ?? 0, mo_hours: cur.types.MO ?? 0, program_levels: cur.program_levels, notes: cur.notes };
      const after = { ...before };
      for (const k of ["title", "date", "ea_hours", "rp_hours", "mo_hours", "program_levels", "notes"] as const) if (a[k] !== undefined) (after as any)[k] = a[k];
      after.title = normaliseTitle(after.title);
      if (a.add_program_levels?.length) after.program_levels = [...new Set([...after.program_levels, ...a.add_program_levels])];
      if (a.append_notes) {
        const extra = String(a.append_notes).trim();
        if (after.notes.includes(extra)) return { saved: false, errors: ["That text is already in the notes."] };
        after.notes = after.notes.trim() ? `${after.notes.trimEnd()}\n\n${extra}` : extra;
      }
      const check = checkDraft(after, { profile: await getProfile(c.kv, c.memberId), keepDate: after.date === before.date });
      if (!check.ok) return { saved: false, errors: check.errors };
      const files = a.upload_id ? await uploadedFiles(c, String(a.upload_id)) : null;
      if (cur.attachments.length + (files?.files.length ?? 0) > LIMITS.attachments) return { saved: false, errors: [`At most ${LIMITS.attachments} files per entry.`] };
      const attachments = [...cur.attachments, ...(files ? await m.upload(files.files) : [])];
      await m.save(after, cur.key, attachments, after.date === before.date ? cur.raw_date : undefined);
      if (files) await files.clear();
      const check2 = await m.get(cur.key);
      return { saved: true, key: cur.key, before, after: check2 ? { title: check2.title, date: check2.date, types: check2.types, program_levels: check2.program_levels, notes: check2.notes, attachments: check2.attachments.map((f) => decodeURIComponent(f.attachment_name)) } : after, warnings: check.warnings };
    },
  },
  {
    name: "delete_activity", description: "Deletes a Quick Log entry after the user confirmed; title must match exactly.",
    inputSchema: obj({ key: { type: "string" }, title: { type: "string" } }, ["key", "title"]), annotations: DESTRUCTIVE,
    run: async (a, c) => {
      const m = await api(c);
      const cur = await m.get(String(a.key));
      if (!cur) throw new Error("No Quick Log entry with that key.");
      if (cur.title.trim() !== String(a.title).trim()) return { deleted: false, error: `The title doesn't match the entry ("${cur.title}"). Nothing deleted.` };
      await m.remove(cur.key);
      return { deleted: true, title: cur.title, date: cur.date };
    },
  },
  {
    name: "evidence_upload_link",
    description: "Upload link (1 h) for certificates or photos. Then pass its upload_id to quick_log or update_activity, or call attach_uploads.",
    inputSchema: obj({}), annotations: { ...WRITE, openWorldHint: false },
    run: async (_a, c) => {
      const id = await newUploadSlot(c.kv, c.memberId);
      return { upload_id: id, link: `${c.origin}/upload/${id}`, note: `If the file is in this chat and your code sandbox can reach this address, upload it yourself: POST multipart/form-data with field "files" to the link. Otherwise ask the user to open the link, add up to ${LIMITS.attachments} files (15 MB each), and tell you when done. If your sandbox is blocked, the user can allow this address once: claude.ai > Settings > Capabilities > Allowed websites, add ${new URL(c.origin).host}.` };
    },
  },
  {
    name: "attach_uploads", description: "Attaches the files the user uploaded through an evidence_upload_link to an existing Quick Log entry.",
    inputSchema: obj({ key: { type: "string" }, upload_id: { type: "string" } }, ["key", "upload_id"]), annotations: WRITE,
    run: async (a, c) => attachFiles(c, String(a.key), (await uploadedFiles(c, String(a.upload_id)))),
  },
  {
    name: "attach_file",
    description: "Attaches a tiny file (under about 100 KB, as base64) from the chat to a Quick Log entry. Shrink photos first. Bigger files: evidence_upload_link.",
    inputSchema: obj({
      key: { type: "string" },
      name: { type: "string", description: "File name with extension, e.g. certificate.pdf" },
      base64: { type: "string", description: "The file's contents, base64" },
    }, ["key", "name", "base64"]),
    annotations: WRITE,
    run: async (a, c) => {
      let bin: string;
      try { bin = atob(String(a.base64).replace(/[\s]/g, "").replace(/-/g, "+").replace(/_/g, "/")); }
      catch { throw new Error("That isn't valid base64. Use evidence_upload_link instead."); }
      if (bin.length > 3 * 1024 * 1024) throw new Error("That file is over 3 MB. Use evidence_upload_link instead.");
      const data = Uint8Array.from(bin, (ch) => ch.charCodeAt(0)).buffer;
      const name = String(a.name).replace(/[^\w .()-]/g, "_").slice(0, 100) || "evidence";
      const ext = name.split(".").pop()?.toLowerCase() ?? "";
      const type = ({ pdf: "application/pdf", jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", heic: "image/heic", docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", doc: "application/msword" } as Record<string, string>)[ext] ?? "application/octet-stream";
      return attachFiles(c, String(a.key), { files: [{ name, type, data }], clear: async () => {} });
    },
  },
  {
    name: "attach_text_document",
    description: "Attaches approved text (e.g. a reflection) to a Quick Log entry as a PDF.",
    inputSchema: obj({ key: { type: "string" }, title: { type: "string", description: "Heading and file name" }, text: { type: "string" } }, ["key", "title", "text"]),
    annotations: WRITE,
    run: async (a, c) => {
      const name = String(a.title).replace(/[^\w .()-]/g, "").slice(0, 80).trim() || "Document";
      const data = textPdf(String(a.title), String(a.text));
      const res: any = await attachFiles(c, String(a.key), { files: [{ name: `${name}.pdf`, type: "application/pdf", data }], clear: async () => {} });
      return { ...res, words: wordCount(String(a.text)) };
    },
  },
  {
    name: "get_pdp", description: "Reads the PDP for a year: status, goals, planned activities and the annual review and reflection.",
    inputSchema: obj({ year }), annotations: RO,
    run: async (a, c) => {
      const p: any = await (await api(c)).pdp(Number(a.year) || thisYear());
      if (!p) return { found: false };
      const { attachments, ...rest } = p;
      return { found: true, ...rest, attachments: (attachments ?? []).map((x: any) => x.attachment_name) };
    },
  },
  {
    name: "append_pdp", description: "Adds text to the PDP's annual review and reflection after the user's yes. Refuses uploaded or attachment PDPs.",
    inputSchema: obj({ text: { type: "string" }, year }, ["text"]), annotations: WRITE,
    run: async (a, c) => {
      const y = Number(a.year) || thisYear();
      const text = String(a.text).trim();
      const m = await api(c);
      const cur: any = await m.pdp(y);
      if (!cur) return { saved: false, error: `No PDP found for ${y}.` };
      if (cur.pdp_type !== "template") return { saved: false, error: "This PDP is an uploaded document. Edit it in myCPD." };
      if (cur.attachments?.length) return { saved: false, error: "This PDP has attachments that saving would drop. Edit it in myCPD." };
      const review = cur.annual_review_and_reflection ?? "";
      if (review.includes(text)) return { saved: false, error: "That text is already in the annual review." };
      // Mirrors the myCPD PDP editor's save payload.
      const details = {
        scope_of_practice: "", goals: cur.goals ?? "", general_comments: "", quick_log_reflection_comments: "",
        annual_review_and_reflection: review.trim() ? `${review.trimEnd()}\n\n${text}` : text,
        commented_activities: [], cpd_activity_key: "",
        cpdActivityPlans: (cur.cpdActivityPlans ?? []).map((p: any) => ({ type: p.type, tags: p.tags ?? [], hours: p.hours ?? 0 })),
        attachments: [], pdp_type: "template", exempt: false, current_situation: cur.current_situation ?? "",
        reflection_culturally_save_practice: cur.reflection_culturally_save_practice ?? "",
        reflection_professionalism_ethical_practice: cur.reflection_professionalism_ethical_practice ?? "",
        reflection_health_inequities: cur.reflection_health_inequities ?? "",
        hours_spent: cur.hours_spent ?? 0,
      };
      const res: any = await m.savePdp(y, details);
      return { saved: true, year: y, status_before: cur.pdp_status, status_after: res.pdp_status, text_saved: String(res.annual_review_and_reflection ?? "").includes(text) };
    },
  },
  {
    name: "statement", description: "Fetches the RACGP CPD statement PDF for a year and returns a download link valid for 1 hour.",
    inputSchema: obj({ year }), annotations: RO,
    run: async (a, c) => {
      const y = Number(a.year) || thisYear();
      const asAt = y === thisYear() ? todayBrisbane() : `${y}-12-30`;
      const st = await (await api(c)).statement(asAt);
      const name = `myCPD statement ${y} as at ${asAt}.pdf`;
      const id = await putDownload(c.kv, name, "application/pdf", st.data);
      return { year: y, as_at: asAt, link: `${c.origin}/files/${id}/${encodeURIComponent(name)}`, expires: "in 1 hour" };
    },
  },

  {
    name: "backup_all",
    description: "One ZIP (link 1 h) of all myCPD from from_year (default 2023): activities with notes as CSV and JSON, PDPs and statements. Attachment names only. Read-only.",
    inputSchema: obj({ from_year: { type: "integer" }, statements: { type: "boolean", description: "Include statement PDFs (default true)" } }), annotations: RO,
    run: async (a, c) => {
      const m = await api(c);
      const to = thisYear(), from = Math.max(2023, Math.min(to, Number(a.from_year) || 2023));
      const files: { name: string; data: ArrayBuffer | string }[] = [];
      const summary: any[] = [];
      const csvCell = (v: unknown) => { const t = String(v ?? ""); return /[",\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; };
      for (let y = from; y <= to; y++) {
        const acts = await m.list(y);
        const det = await m.details(acts.filter((x) => x.kind === "QUICK_LOG").map((x) => x.key));
        const rows = acts.map((x) => {
          const d = det[x.key];
          return { ...x, notes: d?.description ?? "", program_levels: d?.program_levels ?? [], attachments: (d?.attachments ?? []).map((f: any) => decodeURIComponent(f.attachment_name ?? "")) };
        });
        files.push({ name: `${y}/activities.json`, data: JSON.stringify(rows, null, 2) });
        files.push({ name: `${y}/activities.csv`, data: ["date,title,kind,provider,EA,RP,MO,total,PLRs,notes,attachments,key",
          ...rows.map((r) => [r.date, r.title, r.kind, r.provider, r.types.EA ?? 0, r.types.RP ?? 0, r.types.MO ?? 0, r.hours, r.program_levels.join(" "), r.notes, r.attachments.join("; "), r.key].map(csvCell).join(","))].join("\r\n") });
        try { files.push({ name: `${y}/pdp.json`, data: JSON.stringify(await m.pdp(y), null, 2) }); } catch { /* none */ }
        let statement = false;
        if (a.statements !== false) {
          try { const st = await m.statement(y === to ? todayBrisbane() : `${y}-12-30`); files.push({ name: `${y}/myCPD statement ${y}.pdf`, data: st.data }); statement = true; } catch { /* none */ }
        }
        const missing = rows.filter((r) => r.kind === "QUICK_LOG" && det[r.key] === undefined).length;
        summary.push({ year: y, activities: rows.length, statement, ...(missing ? { details_missing: missing } : {}) });
      }
      files.unshift({ name: "README.txt", data: `myCPD backup made ${todayBrisbane()} by the CPD helper.\r\nOne folder per year: activities.csv (opens in Excel), activities.json, pdp.json and the CPD statement PDF.\r\nAttachments themselves are not included; their names are listed. Keep CPD records for at least 3 years.\r\n` });
      files.push({ name: "helper-settings.json", data: JSON.stringify({ profile: await getProfile(c.kv, c.memberId), avmo_tags: await getTags(c.kv, c.memberId) }, null, 2) });
      const name = `myCPD backup ${from}-${to} (${todayBrisbane()}).zip`;
      const id = await putDownload(c.kv, name, "application/zip", zip(files));
      return { years: summary, link: `${c.origin}/files/${id}/${encodeURIComponent(name)}`, expires: "in 1 hour", note: "Suggest saving it somewhere safe; RACGP asks you to keep CPD records for 3 years." };
    },
  },

  // ---------- AVMO add-on ----------
  {
    name: "iam_progress", avmo: true,
    description: "IAM AVMO totals for a year from AVMO entries against the role's minimums, RP entries still needing a written reflection, and unprefixed maybe-aviation entries.",
    inputSchema: obj({ year, include_pdp: { type: "boolean" } }), annotations: RO,
    run: async (a, c) => {
      const y = Number(a.year) || thisYear();
      const profile = await getProfile(c.kv, c.memberId);
      const tags = new Set(await getTags(c.kv, c.memberId));
      const acts = await (await api(c)).list(y);
      // The PDP is never titled "AVMO: ", so it is counted only when asked for (it used to be dropped either way).
      const isAvmo = (x: Activity) => (x.kind === "PDP" ? !!a.include_pdp : hasAvmoPrefix(x.title ?? "") || tags.has(x.key));
      const totals = summarise(acts, isAvmo);
      const min = iamMinimums(profile?.role ?? "AVMO");
      const gaps = [
        totals.total < min.total && `total ${totals.total}/${min.total} h`, totals.EA < min.EA && `EA ${totals.EA}/${min.EA} h`,
        totals.RP < min.RP && `RP ${totals.RP}/${min.RP} h`, totals.MO < min.MO && `MO ${totals.MO}/${min.MO} h`,
        totals.RP + totals.MO < min.RP_MO && `RP + MO ${totals.RP + totals.MO}/${min.RP_MO} h`,
      ].filter(Boolean);
      return {
        year: y, role: profile?.role ?? "unknown (assumed AVMO)", minimums: min, totals, met: gaps.length === 0, short_of: gaps,
        ...(profile?.role === "RAVMO" ? { assumption: "RAVMOs share the AVMO 15 h minimum; the AVMO split is assumed." } : {}),
        avmo_entries: acts.filter(isAvmo).map((x) => ({ date: x.date, title: x.title, key: x.key, types: x.types, kind: x.kind, tagged_locally: tags.has(x.key) && !hasAvmoPrefix(x.title ?? "") })),
        rp_entries_needing_reflection: acts.filter((x) => isAvmo(x) && (x.types.RP ?? 0) > 0).map((x) => ({ title: x.title, key: x.key })),
        maybe_aviation_unprefixed: acts.filter((x) => !isAvmo(x) && x.kind !== "PDP").map((x) => ({ ...x, ...aviationLikelihood(x.title ?? "") })).filter((x) => x.level !== "unlikely").map((x) => ({ date: x.date, title: x.title, key: x.key, level: x.level, matched: x.matched })),
      };
    },
  },
  {
    name: "blank_forms", avmo: true,
    description: "Links (1 h) to the official blank year-end coversheet and log: iam or ahs (Serco).",
    inputSchema: obj({ year, layout: { type: "string", enum: ["iam", "ahs"] } }, ["layout"]),
    annotations: RO,
    run: async (a, c) => { const y = Number(a.year) || thisYear(); return { year: y, layout: a.layout, ...(await blankFormLinks(c, a.layout === "iam" ? "iam" : "ahs", y)) }; },
  },
  {
    name: "avmo_logbook", avmo: true,
    description: "Year-end AVMO coversheet and log on the official IAM or Serco forms: gives you the blank forms and a script to fill them in your code sandbox (links 1 h). layout iam (Defence IAM; no PDP) or ahs (Serco/Bupa; with PDP). Ask the printed details only now; never saved. Reply includes the year-end checklist.",
    inputSchema: obj({
      year, layout: { type: "string", enum: ["iam", "ahs"] },
      family_name: { type: "string" }, given_names: { type: "string" }, pmkeys: { type: "string" }, rank: { type: "string" }, unit: { type: "string" },
      name: { type: "string", description: "AHS layout: name as it should appear" },
      descriptions: { type: "object", additionalProperties: { type: "string" }, description: "Activity key to short description" },
      include_pdp: { type: "boolean" }, signed_on: { type: "string", description: "YYYY-MM-DD, optional" },
    }, ["layout"]),
    annotations: { ...RO, openWorldHint: true },
    run: async (a, c) => {
      const y = Number(a.year) || thisYear();
      const profile = await getProfile(c.kv, c.memberId);
      const role = profile?.role ?? "AVMO";
      const tags = new Set(await getTags(c.kv, c.memberId));
      const acts = await (await api(c)).list(y);
      // Serco and Bupa (ahs) take the PDP by default; IAM's pool is aviation entries only.
      const withPdp = a.include_pdp ?? a.layout === "ahs";
      const pick = acts.filter((x) => (x.kind === "PDP" ? !!withPdp : hasAvmoPrefix(x.title ?? "") || tags.has(x.key)));
      const sorted = pick.slice().sort((p, q) => p.date.localeCompare(q.date));
      const rows: LogRow[] = sorted.map((x) => ({
        date: x.date, title: withoutAvmoPrefix(x.title ?? ""), description: a.descriptions?.[x.key],
        EA: x.types.EA ?? 0, RP: x.types.RP ?? 0, MO: x.types.MO ?? 0,
      }));
      if (!rows.length) return { made: false, note: `No AVMO entries in ${y}. Use iam_progress or tag_avmo first.` };
      const t = totalsOf(rows), min = iamMinimums(role === "MO" ? "AVMO" : role);
      const short = [t.total < min.total && `total ${t.total}/${min.total}`, t.EA < min.EA && `EA ${t.EA}/${min.EA}`, t.RP < min.RP && `RP ${t.RP}/${min.RP}`, t.MO < min.MO && `MO ${t.MO}/${min.MO}`, t.RP_MO < min.RP_MO && `RP+MO ${t.RP_MO}/${min.RP_MO}`].filter(Boolean);
      const person = { family_name: a.family_name, given_names: a.given_names, pmkeys: a.pmkeys, rank: a.rank, unit: a.unit };
      const displayName = String(a.name ?? [a.rank, a.given_names, a.family_name].filter(Boolean).join(" ")).trim();
      const data = a.layout === "iam" ? iamPdf(y, role, person, rows, a.signed_on) : ahsPdf(y, displayName, rows, a.signed_on);
      const file = `AVMO CPD ${y} ${a.layout === "iam" ? "IAM" : "Serco-Bupa"} coversheet and log.pdf`;
      const id = await putDownload(c.kv, file, "application/pdf", data);
      // The official forms are filled by the user's own Claude, with the same code
      // the Home Assistant version uses: a Worker can't run it.
      const blank = await blankFormLinks(c, a.layout === "iam" ? "iam" : "ahs", y).catch(() => ({ official_blank_forms: [] as { form: string; link: string }[], forms_note: "The official blank forms couldn't be fetched. Try again later." }));
      const script = formFillerScript({
        set: a.layout === "iam" ? "iam" : "serco_ahs", year: y, role: role === "MO" ? "AVMO" : role, totals: t, minimums: min, signed_on: a.signed_on ?? "",
        person: a.layout === "iam" ? { family_name: a.family_name, given_names: a.given_names, title: a.rank, unit: a.unit, pmkeys: a.pmkeys } : { name: displayName, family_name: a.family_name },
        rows: rows.map((r, i) => ({ ...r, title: sorted[i].title ?? "" })), // the official forms keep the AVMO prefix
      });
      const scriptLink = `${c.origin}/files/${await putDownload(c.kv, "fill_forms.py", "text/x-python", new TextEncoder().encode(script).buffer as ArrayBuffer)}/fill_forms.py`;
      const gets = [scriptLink, ...blank.official_blank_forms.map((f) => f.link)].map((l) => `curl -fsSO '${l.replaceAll("'", "%27")}'`);
      const fill = {
        script: scriptLink,
        ...(blank.official_blank_forms.length ? { run: `mkdir -p forms && cd forms && ${gets.join(" && ")} && python3 fill_forms.py` } : {}),
        how: "In your code sandbox, run the command. The script is the helper's own form filler: it works offline, holds the user's entries, and writes to forms/filled. Report any Check lines it prints. If the download is blocked, the helper's address isn't under Allowed websites (claude.ai, Settings, Capabilities): ask the user to add it, or to open the script and blank form links and attach the files here, then run python3 fill_forms.py with the folder they're in. A blank form the user already has works too.",
      };
      return {
        year: y, layout: a.layout, entries: rows.length, pdp_included: !!withPdp && pick.some((x) => x.kind === "PDP"), totals: t, minimums: min, meets_minimums: short.length === 0, short_of: short,
        ...blank, fill,
        own_layout_pdf: `${c.origin}/files/${id}/${encodeURIComponent(file)}`, links_expire: "in 1 hour",
        note: "Fill the official forms yourself now (see fill), check them, and give the user the filled files. own_layout_pdf isn't the official form: give it only if the user asks or the forms can't be filled. Personal details were used for these files only and not saved. The user signs and dates it. Never attach evidence to the submission.",
        guide: YEAR_END_GUIDE,
      };
    },
  },
  // ---------- ACAsM add-on ----------
  {
    name: "acasm_reference", acasm: true,
    description: "ACAsM reference text: caps (per-activity hour caps from the activity list), codes (the portal's Activity Codes), training (fellowship training and the RAVMO accelerated pathway; registrars only).",
    inputSchema: obj({ section: { type: "string", enum: ["caps", "codes", "training"] } }, ["section"]), annotations: { ...RO, openWorldHint: false },
    run: async (a, c) => ({ section: a.section, text: (await liveRules(c.kv)).acasm_reference[a.section as "caps" | "codes" | "training"] }),
  },
  {
    name: "acasm_progress", acasm: true,
    description: "ACAsM CPD for a year: EA/RP/MO from all entries against the user's ACAsM minimums, aerospace-specific share (50% needed), PDP, unprefixed maybe-aviation entries, lodging deadline.",
    inputSchema: obj({ year }), annotations: RO,
    run: async (a, c) => {
      const y = Number(a.year) || thisYear();
      const profile = await getProfile(c.kv, c.memberId);
      const tags = new Set(await getTags(c.kv, c.memberId));
      const m = await api(c);
      const acts = await m.list(y);
      const aero = (x: Activity) => hasAvmoPrefix(x.title ?? "") || tags.has(x.key);
      const totals = summarise(acts, () => true), aeroT = summarise(acts, aero);
      const min = acasmMinimums(profile?.acasm);
      const share = totals.total ? aeroT.total / totals.total : 0;
      const gaps = [
        totals.total < min.total && `total ${totals.total}/${min.total} h`, totals.EA < min.EA && `EA ${totals.EA}/${min.EA} h`,
        totals.RP < min.RP && `RP ${totals.RP}/${min.RP} h`, totals.MO < min.MO && `MO ${totals.MO}/${min.MO} h`,
        totals.RP + totals.MO < min.RP_MO && `RP + MO ${totals.RP + totals.MO}/${min.RP_MO} h`,
        share < min.specialty_share && `aerospace-specific ${aeroT.total} of ${totals.total} h (${Math.round(share * 100)}%, needs 50%)`,
      ].filter(Boolean);
      let pdp_status: string | null = null;
      try { pdp_status = (await m.pdp(y))?.pdp_status ?? null; } catch { /* left unknown */ }
      return {
        year: y, acasm: profile?.acasm ?? "not set", minimums: min, totals, aerospace_specific: { ...aeroT, share: Math.round(share * 100) / 100 },
        met: gaps.length === 0, short_of: gaps, pdp_status,
        ...(profile?.acasm === "registrar" ? { assumption: "Registrars use the Associate Fellow minimums as a working target; ACAsM sets no separate registrar figure." } : {}),
        maybe_aviation_unprefixed: acts.filter((x) => !aero(x) && x.kind !== "PDP").map((x) => ({ ...x, ...aviationLikelihood(x.title ?? "") })).filter((x) => x.level !== "unlikely").map((x) => ({ date: x.date, title: x.title, key: x.key, level: x.level, matched: x.matched })),
        lodge: `In the ACAsM member portal (CPD, Log your CPD) by 31 March ${y + 1}. After 30 April it is non-compliant and needs evidence. Also needs the PDP and a year-end self-evaluation.`,
      };
    },
  },
  {
    name: "acasm_summary", acasm: true,
    description: "ACAsM CPD summary as PDF + CSV (links 1 h). layout annual: one year in the portal's Submit Activity order; application: last 3 years. codes and notes by key fill the portal columns (get the user's OK on codes first); descriptions by key add text after the title. Name only for this document.",
    inputSchema: obj({
      layout: { type: "string", enum: ["annual", "application"] }, year: { type: "integer", description: "Annual: the CPD year (default last year before April, else this year). Application: the latest of the 3 years (default last year)." },
      name: { type: "string" }, aerospace_only: { type: "boolean" },
      codes: { type: "object", additionalProperties: { type: "string" }, description: "Activity key to ACAsM portal Activity Code" },
      notes: { type: "object", additionalProperties: { type: "string" }, description: "Activity key to Notes text for the portal" },
      descriptions: { type: "object", additionalProperties: { type: "string" }, description: "Activity key to short description" },
      signed_on: { type: "string", description: "YYYY-MM-DD, optional" },
    }, ["layout"]),
    annotations: RO,
    run: async (a, c) => {
      const now = todayBrisbane(), ty = Number(now.slice(0, 4)), early = Number(now.slice(5, 7)) <= 4;
      const last = Number(a.year) || (a.layout === "annual" && !early ? ty : ty - 1);
      const years = a.layout === "application" ? [last - 2, last - 1, last] : [last];
      const profile = await getProfile(c.kv, c.memberId);
      const tags = new Set(await getTags(c.kv, c.memberId));
      const m = await api(c);
      const rows: AcasmRow[] = [], pdp: Record<number, string | null> = {};
      for (const y of years) {
        const acts = await m.list(y);
        try { pdp[y] = (await m.pdp(y))?.pdp_status ?? null; } catch { pdp[y] = null; }
        for (const x of acts.slice().sort((p, q) => p.date.localeCompare(q.date))) {
          const aerospace = hasAvmoPrefix(x.title ?? "") || tags.has(x.key);
          if (a.aerospace_only && !aerospace) continue;
          let notes: string | undefined = a.notes?.[x.key];
          if (notes === undefined && x.kind === "QUICK_LOG") { try { notes = (await m.get(x.key))?.notes || undefined; } catch { /* left blank */ } }
          rows.push({ year: y, date: x.date, title: withoutAvmoPrefix(x.title ?? ""), description: a.descriptions?.[x.key], code: a.codes?.[x.key] ?? (x.kind === "PDP" ? "CPD Plan" : undefined), notes, aerospace, EA: x.types.EA ?? 0, RP: x.types.RP ?? 0, MO: x.types.MO ?? 0 });
        }
      }
      if (!rows.length) return { made: false, note: `No entries in ${years.join(", ")}.` };
      const min = acasmMinimums(profile?.acasm);
      const status = ({ registrar: "Registrar", associate: "Associate Fellow", fellow: "Fellow" } as Record<string, string>)[profile?.acasm ?? ""] ?? "";
      const byYear = years.map((y) => {
        const r = rows.filter((x) => x.year === y), t = totalsOf(r), ae = totalsOf(r.filter((x) => x.aerospace)).total;
        return { year: y, ...t, aerospace_specific: ae, share: t.total ? Math.round((ae / t.total) * 100) / 100 : 0, pdp: pdp[y] ?? "none found" };
      });
      const span = years.length > 1 ? `${years[0]}-${years[years.length - 1]}` : String(years[0]);
      const pdfName = `ACAsM CPD summary ${span}.pdf`, csvName = `ACAsM CPD summary ${span}.csv`;
      const pdfId = await putDownload(c.kv, pdfName, "application/pdf", acasmPdf(years, status, String(a.name ?? ""), rows, min, pdp, a.signed_on));
      const csvId = await putDownload(c.kv, csvName, "text/csv", new TextEncoder().encode(acasmCsv(rows)).buffer as ArrayBuffer);
      return {
        layout: a.layout, years: byYear, minimums: min, entries: rows.length,
        ...(rows.some((r) => !r.code) ? { without_code: rows.filter((r) => !r.code).length } : {}),
        pdf: `${c.origin}/files/${pdfId}/${encodeURIComponent(pdfName)}`, csv: `${c.origin}/files/${csvId}/${encodeURIComponent(csvName)}`, expires: "in 1 hour",
        note: a.layout === "application"
          ? "ACAsM's application asks for its own CPD template (a points-based spreadsheet). This summary gives the same activities in hours; ask the secretariat whether it can be attached as is. Each upload must be under 500 KB."
          : "Key these into the ACAsM member portal (CPD, Log your CPD) by 31 March. The name was used for this document only and isn't saved.",
      };
    },
  },
  {
    name: "tag_avmo", avmo: true,
    description: "Adds the AVMO prefix to past entries. preview (default) lists candidates with likelihood and changes nothing; apply takes the keys the user confirmed (Quick Log titles renamed; provider, PDP and self-directed entries tagged locally).",
    inputSchema: obj({ mode: { type: "string", enum: ["preview", "apply"] }, year, keys: { type: "array", items: { type: "string" } } }),
    annotations: WRITE,
    run: async (a, c) => tagRun(a, c, true),
  },
  {
    name: "untag_avmo", avmo: true,
    description: "Removes the AVMO prefix or tag. preview lists; apply takes confirmed keys.",
    inputSchema: obj({ mode: { type: "string", enum: ["preview", "apply"] }, year, keys: { type: "array", items: { type: "string" } } }),
    annotations: WRITE,
    run: async (a, c) => tagRun(a, c, false),
  },
];

// Rule wording is fetched from the published rules.json (at most every 6 hours,
// cached in KV), so wording fixes reach every copy within hours without a
// redeploy. Anything unusable falls back to the built-in rules.
const RULES_URL = `https://raw.githubusercontent.com/${UPSTREAM}/main/custom_components/mycpd/rules.json`;
async function liveRules(kv: KVNamespace) {
  let remote: any = null;
  try {
    remote = await kv.get("rules:live", "json");
    if (!remote) {
      const r = await fetch(RULES_URL, { headers: { "User-Agent": "mycpd-helper" } });
      remote = r.ok ? await r.json() : { failed: true };
      await kv.put("rules:live", JSON.stringify(remote), { expirationTtl: 6 * 3600 });
    }
  } catch { /* built-in rules */ }
  return pickRules(remote, VERSION);
}

// saveQuickLogActivity answers with a temporary key ("...#self_recorded").
// The real key shows in the activity list a moment later: find the new entry
// there, trying for about 10 s. The temporary key itself never counts (see keys.ts).
const TEMP_KEY_NOTE = "Temporary key: myCPD hasn't shown the real one yet. The other tools accept it and look the real key up; if one says it can't, call list_activities.";
export let KEY_WAIT_MS = 2000;
export const setKeyWaitMs = (ms: number) => { KEY_WAIT_MS = ms; }; // tests
async function waitForKey(m: MyCpd, p: PendingKey): Promise<string | null> {
  for (let i = 0; i < 6; i++) {
    const hit = findNewKey(await m.list(Number(p.date.slice(0, 4))), p);
    if (hit) return hit;
    if (i < 5) await sleep(KEY_WAIT_MS);
  }
  return null;
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// Uploads land in KV, which can take up to a minute to show a new write in
// another location. Wait for the files rather than calling the link empty.
async function uploadedFiles(c: Ctx, id: string) {
  let slot = await getUploadSlot(c.kv, id);
  let files: Awaited<ReturnType<typeof takeUploadFiles>> = [];
  for (let i = 0; i < 14; i++) {
    if (slot && slot.member !== c.memberId) break;
    if (slot?.files.length) { files = await takeUploadFiles(c.kv, id, slot); if (files.length === slot.files.length) break; }
    await sleep(5000);
    slot = await getUploadSlot(c.kv, id);
  }
  if (!slot || slot.member !== c.memberId) throw new Error("That upload link has expired or isn't yours. Make a new one with evidence_upload_link.");
  if (!files.length) throw new Error("Nothing has arrived on that link yet (waited about a minute). Ask the user to check the page says the file is ready, then try again. The link still works.");
  return { files, clear: () => clearUploadSlot(c.kv, id, slot) };
}

async function attachFiles(c: Ctx, key: string, f: { files: { name: string; type: string; data: ArrayBuffer }[]; clear: () => Promise<void> }) {
  const m = await api(c);
  const cur = await m.get(key);
  if (!cur) throw new Error("No Quick Log entry with that key.");
  if (cur.attachments.length + f.files.length > LIMITS.attachments) return { attached: false, error: `That would make ${cur.attachments.length + f.files.length} files; myCPD allows ${LIMITS.attachments}.` };
  const added = await m.upload(f.files);
  await m.save({ title: cur.title, date: cur.date, ea_hours: cur.types.EA ?? 0, rp_hours: cur.types.RP ?? 0, mo_hours: cur.types.MO ?? 0, program_levels: cur.program_levels, notes: cur.notes }, cur.key, [...cur.attachments, ...added], cur.raw_date);
  await f.clear();
  const after = await m.get(cur.key);
  return { attached: true, title: cur.title, files: f.files.map((x) => x.name), attachments_now: after?.attachments.map((x) => decodeURIComponent(x.attachment_name)) };
}

async function tagRun(a: any, c: Ctx, adding: boolean) {
  const y = Number(a.year) || thisYear();
  const m = await api(c);
  const acts = await m.list(y);
  const tags = new Set(await getTags(c.kv, c.memberId));
  const tagged = (x: Activity) => hasAvmoPrefix(x.title ?? "") || tags.has(x.key);
  if ((a.mode ?? "preview") === "preview") {
    if (adding) {
      const items = acts.filter((x) => !tagged(x) && x.kind !== "PDP").map((x) => ({ date: x.date, title: x.title, key: x.key, kind: x.kind, ...aviationLikelihood(x.title ?? ""), how: x.kind === "QUICK_LOG" ? "rename" : "local tag" }));
      const order = { likely: 0, possible: 1, unlikely: 2 } as const;
      items.sort((p, q) => order[p.level] - order[q.level]);
      return { year: y, changes_nothing: true, already_avmo: acts.filter(tagged).length, candidates: items };
    }
    return { year: y, changes_nothing: true, avmo_entries: acts.filter(tagged).map((x) => ({ date: x.date, title: x.title, key: x.key, kind: x.kind, how: hasAvmoPrefix(x.title ?? "") ? (x.kind === "QUICK_LOG" ? "rename" : "can't rename (title from provider)") : "local tag" })) };
  }
  const keys: string[] = a.keys ?? [];
  if (!keys.length) return { error: "Give the keys the user confirmed." };
  const results = [];
  for (const key of keys) {
    const x = acts.find((q) => q.key === key);
    if (!x) { results.push({ key, result: "skipped", reason: `not found in ${y}` }); continue; }
    if (adding && tagged(x)) { results.push({ key, title: x.title, result: "skipped", reason: "already AVMO" }); continue; }
    if (!adding && !tagged(x)) { results.push({ key, title: x.title, result: "skipped", reason: "not AVMO" }); continue; }
    if (x.kind !== "QUICK_LOG" || (!adding && tags.has(key) && !hasAvmoPrefix(x.title ?? ""))) {
      if (adding) tags.add(key); else tags.delete(key);
      if (!adding && hasAvmoPrefix(x.title ?? "") && x.kind !== "QUICK_LOG") { results.push({ key, title: x.title, result: "failed", reason: "title comes from the provider and can't be changed" }); continue; }
      results.push({ key, title: x.title, result: "done", how: adding ? "tagged locally" : "local tag removed" });
      continue;
    }
    try {
      const cur = await m.get(key);
      if (!cur) throw new Error("couldn't read the entry");
      const title = adding ? withAvmoPrefix(cur.title) : withoutAvmoPrefix(cur.title);
      await m.save({ title, date: cur.date, ea_hours: cur.types.EA ?? 0, rp_hours: cur.types.RP ?? 0, mo_hours: cur.types.MO ?? 0, program_levels: cur.program_levels, notes: cur.notes }, key, cur.attachments, cur.raw_date);
      const back = await m.get(key);
      const intact = !!back && back.title === title && back.notes === cur.notes && back.hours === cur.hours && back.attachments.length === cur.attachments.length && back.program_levels.join() === cur.program_levels.join();
      results.push({ key, title_before: cur.title, title_after: back?.title, result: intact ? "done" : "check", ...(intact ? {} : { reason: "read-back differs; check the entry" }) });
    } catch (e) {
      if (e instanceof SignInError) { results.push({ key, result: "failed", reason: e.message }); break; } // stop at the first sign-in error
      results.push({ key, result: "failed", reason: (e as Error).message });
    }
  }
  await setTags(c.kv, c.memberId, [...tags]);
  return { year: y, results };
}

// Every tool is always listed, so a profile change never needs a new chat.
// AVMO tools explain themselves if the profile has no aviation role.
export async function toolsFor(_c: Ctx) {
  return TOOLS.map((t) => t.acasm ? { ...t, description: `${t.description} For ACAsM members and registrars only.`, run: async (a: any, c: Ctx) => {
    if (!inAcasm(await getProfile(c.kv, c.memberId))) return { note: "This is for ACAsM (Australasian College of Aerospace Medicine) members and registrars. Ask the user their ACAsM standing (registrar, associate or fellow) and call set_profile with acasm first." };
    return t.run(a, c);
  } } : (t.avmo ? { ...t, description: `${t.description} For aviation medical officers only.`, run: async (a: any, c: Ctx) => {
    if (!isAviation(await getProfile(c.kv, c.memberId))) return { note: "This is for aviation medical officers. The user's profile has no AVMO role; if they hold one, call set_profile first." };
    return t.run(a, c);
  } } : t));
}

export async function instructionsFor(c: Ctx) {
  const p = await getProfile(c.kv, c.memberId);
  const intro = "CPD helper: logs and manages the user's RACGP myCPD. Follow these rules.";
  const setup = p ? "" : "\n\nNo profile yet: before anything else, ask one setup question: are they an MO, or do they hold an aviation medical officer credential (AVMO, SAVMO or RAVMO)? RAVMOs: also ask if they are in ACAsM (Australasian College of Aerospace Medicine) fellowship training (acasm registrar). SAVMOs: ask if they are an ACAsM Fellow (acasm fellow). Then call set_profile. Don't ask for their name or employer now.";
  return `${intro}${setup}\n\n${rulesFor(p, await liveRules(c.kv))}`;
}

export function friendlyError(e: unknown): string {
  if (e instanceof SignInError) return `${e.message} If your RACGP password changed, tap Reconnect on this connector in Claude's settings.`;
  if (e instanceof StoreError) return e.message;
  return (e as Error)?.message || String(e);
}
