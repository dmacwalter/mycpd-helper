// The helper's tools. Read tools are marked read-only; write tools are marked
// so Claude asks first, and the rules text tells Claude to show a draft and
// wait for a clear yes.

import { fileName, MyCpd, getPack, canSaveNewForm, fieldsOf, StoreError, type Activity } from "./mycpd";
import { findNewKey, isProvisionalKey, type PendingKey } from "./keys";
import { SignInError, type Session } from "./racgp-auth";
import {
  checkDraft, rulesFor, pickRules, isAviation, hasAvmoPrefix, withAvmoPrefix, withoutAvmoPrefix, aviationLikelihood,
  acasmMinimums, ACASM_REGISTRAR_NOTE, inAcasm, ACASM_STATUSES, quickLogLink, isNewForm, NEW_FORM, NEW_FORM_NEXT, DECLARATION, DECLARATION_LINE, DECLARATION_NEEDED, EVIDENCE_NEEDED, TYPE_NEEDED, todayBrisbane, todayInWords, LIMITS, PLRS, RULES_VERSION, isRealDate,
  isOptionalRequirement, OPTIONAL_NOTE, EMAIL_HINTS,
  type Profile, type Role, type Draft, type AcasmStatus,
  YEAR_END_GUIDE, EMPLOYERS, AVMO_PATTERNS,
} from "./rules";
import { COLLEGES, COLLEGE_IDS, collegeLikelihood, hasCollege, normaliseTitle, setCollege, splitFlags, COLLEGE_RULES, type College } from "./colleges";
import { shapeActivities } from "./reply";
import { getProfile, setProfile, getSettings, setSettings, declared, rememberDeclared, getTags, setTags, getPendingKey, setPendingKey, putDownload, newUploadSlot, getUploadSlot, takeUploadFiles, clearUploadSlot, putFillPage } from "./store";
import { textPdf, wordCount } from "./pdf";
import { totalsOf, acasmPdf, acasmCsv, collegePdf, collegeCsv, type AcasmRow } from "./logbook";
import { ACASM_LOG, sortLog } from "./acasm-log";
import { ACASM_FORMS, formValues } from "./acasm-forms";
import { acasmFormScript, logFillerScript } from "./form-filler";
import { blankAcasmForm, blankLog } from "./forms";
import { zip } from "./zip";
import { BODIES, BODY_FIELDS, type Layer } from "./bodies";
import { casaReport, margins, poolOf, requirementsFor, review, shortOf, sumHours } from "./avmo";
import { LAYOUTS, blankFormLinks, formsYear, layoutName, makeSet, setsFor, submitsToIam } from "./year-end";
import { VERSION, UPSTREAM } from "./version";
import { releaseCheck } from "./release";

export interface Ctx {
  kv: KVNamespace;
  origin: string;
  ua: string;
  memberId: string;
  session: () => Promise<Session>; // signs in (or reuses) only when called
  approvals?: boolean; // connected from a phone app whose changes go through approval pages (see approve.ts)
}

type Json = Record<string, unknown>;
const RO = { readOnlyHint: true, openWorldHint: true };
const WRITE = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true };
const DESTRUCTIVE = { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: true };
const obj = (properties: Json, required: string[] = []) => ({ type: "object", properties, required, additionalProperties: false });
const year = { type: "integer", description: "CPD year. Always pass the year the user names; default this year" };
const formYear = { type: "integer", description: "CPD year. Always pass the year the user names; default last year in January to April, otherwise this year" };
const draftProps = {
  title: { type: "string" },
  activity_type: { type: "string", description: "Needed from 2027: kind of activity in a few words, such as Course or Practice meeting" },
  date: { type: "string", description: "YYYY-MM-DD (Australia/Brisbane)" },
  ea_hours: { type: "number", description: "0.5 h steps" },
  rp_hours: { type: "number", description: "0.5 h steps" },
  mo_hours: { type: "number", description: "0.5 h steps" },
  program_levels: { type: "array", items: { type: "string", enum: [...PLRS] } },
  notes: { type: "string", description: `At most ${LIMITS.notes} characters` },
};

const declaredProp = { type: "boolean", description: "From 2027: true only after the user said yes to \"Declare and save?\"" };

const IAM_FLAGS = ["mo_no_audit", "rp_no_reflection", "vague_title", "notes_may_be_cut"] as const;
/** What the year-end forms print, and which entries go on them. */
const formProps = {
      name: { type: "string", description: "Serco: name as it should appear" }, family_name: { type: "string" }, given_names: { type: "string" }, title: { type: "string", description: "Rank or title" },
      role: { type: "string", description: "AVMO, RAVMO or SAVMO; default the profile's" }, unit: { type: "string" }, pmkeys: { type: "string" },
      descriptions: { type: "object", additionalProperties: { type: "string" }, description: "Activity key to short description" },
      include_pdp: { type: "boolean", description: "Default from the body's rules: Serco yes, IAM no" }, signed_on: { type: "string", description: "YYYY-MM-DD, optional" },
      pool: { type: "string", enum: ["iam", "serco_ahs"], description: "generic only: whose entries to use" },
};

export interface Tool { name: string; description: string; inputSchema: Json; annotations: Json; avmo?: boolean; acasm?: boolean; college?: boolean; run: (a: any, c: Ctx) => Promise<unknown> }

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
const thisYear = () => Number(todayBrisbane().slice(0, 4));

/** The profile as saved, with the defaults spelled out. */
const profileOut = (p: Profile) => ({ role: p.role, iam: submitsToIam(p), employer_submission: p.employer_submission ?? "none", acasm: p.acasm ?? "none", ...(p.colleges?.length ? { colleges: p.colleges } : {}), ...(p.submission_email ? { submission_email: p.submission_email } : {}) });

function draftFrom(a: any): Draft {
  return {
    title: String(a.title ?? "").trim(), date: String(a.date ?? todayBrisbane()),
    ea_hours: Number(a.ea_hours ?? 0), rp_hours: Number(a.rp_hours ?? 0), mo_hours: Number(a.mo_hours ?? 0),
    program_levels: a.program_levels ?? [], notes: String(a.notes ?? ""), ...(a.activity_type ? { activity_type: String(a.activity_type).trim() } : {}),
  };
}
const HOURS_NOTE = "total_hours and hours_by_type count every entry: quote these. groups is how myCPD shares those same hours out between its minimums, so no single group is the total.";

export const TOOLS: Tool[] = [
  // ---------- profile and rules ----------
  {
    name: "get_profile", description: "The user's role (MO, AVMO, SAVMO or RAVMO), ACAsM standing (none, registrar, associate or fellow) and which year-end sets they send, and their other colleges.",
    inputSchema: obj({}), annotations: { ...RO, openWorldHint: false },
    run: async (_a, c) => { const p = await getProfile(c.kv, c.memberId); return p ? { ...profileOut(p), year_end_sets: setsFor(p) } : { note: SETUP }; },
  },
  {
    name: "set_profile",
    description: "Saves the role, ACAsM standing and/or who gets year-end CPD: iam (default yes for aviation roles), employer_submission (serco_ahs has official forms; bupa and defence not yet) and its submission_email. colleges: the user's other colleges, only if they say they're a member: legal (legal medicine), aesthetic (cosmetic or aesthetic), skin_cancer; the whole list each time, [] for none. Anything left out is kept. Ask ACAsM only of RAVMOs (registrar if in training) and SAVMOs (usually fellow). Returns only the rules newly added.",
    inputSchema: obj({ role: { type: "string", enum: ["MO", "AVMO", "SAVMO", "RAVMO"] }, acasm: { type: "string", enum: [...ACASM_STATUSES] },
      iam: { type: "boolean" }, employer_submission: { type: "string", enum: [...EMPLOYERS] }, submission_email: { type: "string" }, colleges: { type: "array", items: { type: "string", enum: [...COLLEGE_IDS] } } }),
    annotations: { ...WRITE, openWorldHint: false, idempotentHint: true },
    run: async (a, c) => {
      const cur = await getProfile(c.kv, c.memberId);
      if (!a.role && !cur) return { saved: false, error: "Give a role the first time." };
      const acasm = (a.acasm ?? cur?.acasm) as AcasmStatus | undefined;
      const p: Profile = { ...cur, role: (a.role ?? cur!.role) as Role, acasm };
      if (!acasm || acasm === "none") delete p.acasm;
      if (a.iam !== undefined) p.iam = !!a.iam;
      if (a.employer_submission !== undefined) p.employer_submission = a.employer_submission;
      if (a.submission_email !== undefined) p.submission_email = String(a.submission_email).trim() || undefined;
      if (a.colleges !== undefined) {
        const bad = a.colleges.filter((x: any) => !COLLEGE_IDS.includes(x));
        if (bad.length) return { saved: false, error: `colleges takes ${COLLEGE_IDS.join(", ")}.` };
        p.colleges = COLLEGE_IDS.filter((x) => a.colleges.includes(x));
        if (!p.colleges.length) delete p.colleges;
      }
      await setProfile(c.kv, c.memberId, p);
      const t = await liveRules(c.kv);
      const added = [...(isAviation(p) && !isAviation(cur) ? [t.avmo] : []), ...(inAcasm(p) && !inAcasm(cur) ? [t.acasm] : []), ...(p.colleges?.length && !cur?.colleges?.length ? [t.colleges ?? COLLEGE_RULES] : [])];
      return { saved: profileOut(p), year_end_sets: setsFor(p), ...(added.length ? { rules_added: added.join("\n\n") } : {}), note: "Saved. Follow the rules from get_rules, plus any added here, from now on in this chat; no new chat is needed.", ...(cur ? {} : { first_use: firstUse(isAviation(p)) }) };
    },
  },
  {
    name: "set_requirements",
    description: "Saves the user's own requirements for a body and year: uploaded (from a document they gave; wins; needs source) or override (their own target; beats the defaults). clear removes that kind.",
    inputSchema: obj({
      body: { type: "string", enum: [...BODIES] }, year: { type: "integer" }, kind: { type: "string", enum: ["uploaded", "override"], description: "Default uploaded" },
      source: { type: "string", description: "The document and date" }, minimums: { type: "object", additionalProperties: { type: "number" }, description: "Hours: total, EA, RP, MO, RP_MO" },
      include_pdp: { type: "boolean" }, due: { type: "string", description: "MM-DD of the following year" }, submit_to: { type: "string" }, submit_note: { type: "string" }, clear: { type: "boolean" },
    }, ["body", "year"]),
    annotations: { ...WRITE, openWorldHint: false, idempotentHint: true },
    run: async (a, c) => {
      const y = Number(a.year), kind = a.kind === "override" ? "override" as const : "uploaded" as const;
      if (!(BODIES as readonly string[]).includes(a.body) || !y) throw new Error(`Give body (${BODIES.join(", ")}) and year.`);
      if (a.due !== undefined && !/^\d{2}-\d{2}$/.test(a.due)) throw new Error("due is MM-DD.");
      const st = await getSettings(c.kv, c.memberId), slot = { ...st.requirements?.[`${a.body}/${y}`] };
      if (a.clear) delete slot[kind];
      else {
        const val: Layer = { source: String(a.source ?? "") };
        if (a.minimums) {
          const mins = Object.entries(a.minimums).filter(([k, v]) => ["total", "EA", "RP", "MO", "RP_MO"].includes(k) && Number.isFinite(Number(v))).map(([k, v]) => [k, Number(v)]);
          if (!mins.length) throw new Error("minimums takes total, EA, RP, MO and RP_MO (hours).");
          val.minimums_all = Object.fromEntries(mins);
        }
        for (const k of BODY_FIELDS) if (a[k] !== undefined) val[k] = a[k];
        if (kind === "uploaded" && !val.source) throw new Error("Say which document these come from (source), e.g. the directive's name and date.");
        slot[kind] = val;
      }
      st.requirements = { ...st.requirements, [`${a.body}/${y}`]: slot };
      if (!slot.uploaded && !slot.override) delete st.requirements[`${a.body}/${y}`];
      await setSettings(c.kv, c.memberId, st);
      return { saved: !a.clear, now_in_use: requirementsFor(a.body, y, await getProfile(c.kv, c.memberId), st) };
    },
  },
  {
    name: "get_rules", description: "The CPD rules for this user and how to work with them. Call once per chat, before any other CPD tool, and follow them.",
    inputSchema: obj({}), annotations: { ...RO, openWorldHint: false },
    run: async (_a, c) => { const t = await liveRules(c.kv), p = await getProfile(c.kv, c.memberId); return { today: todayInWords(), version: t.version, ...(p ? {} : { setup: SETUP }), rules: rulesFor(p, t) }; },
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
      const release = await releaseCheck();
      let sign_in = "works";
      try { await c.session(); } catch (e) { sign_in = (e as Error).message; }
      return {
        version: VERSION, ...release, racgp_sign_in: sign_in, profile_set: !!(await getProfile(c.kv, c.memberId)),
        rules_version: (await liveRules(c.kv)).version,
        ...(release.update_waiting ? { how_to_update: "Updates install by themselves each morning (Mondays only for copies set up before 21 December 2026). To update now: on github.com open your copy of mycpd-helper, tap Actions, then Weekly update, then Run workflow and the green Run workflow button (on a phone, switch GitHub to desktop view first; if GitHub asks to enable workflows, enable them). Cloudflare redeploys in about 3 minutes; then ask again to check." } : {}),
      };
    },
  },

  // ---------- reading ----------
  {
    name: "progress", description: "How many CPD hours the user has for a year, and what's left to do. RACGP progress: hours against minimums, PLRs, CPR, PDP and what's outstanding.",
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
      const r = requirementsFor("racgp", y, await getProfile(c.kv, c.memberId), await getSettings(c.kv, c.memberId));
      const t = sumHours(await m.list(y)), thin = margins(t, r.minimums); // myCPD splits each type across groups, so sum the entries
      return { year: y, total_hours: t.total, hours_by_type: { EA: t.EA, RP: t.RP, MO: t.MO }, hours_note: HOURS_NOTE, ...(!Number(a.year) && todayBrisbane().slice(5) < "03-01" ? { year_note: `No year was given, so this is ${y}, which has only just started. If they meant last year, call again with year ${y - 1}.` } : {}), cycle: sum.cycle, state: outstanding.length ? `${outstanding.length} outstanding` : "complete", outstanding, ...(optional.length ? { optional, optional_note: OPTIONAL_NOTE } : {}), pdp_status,
        minimums: r.minimums, minimums_source: r.source, standing: r.standing, ...thin, groups };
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
      return { ...rest, attachments: x.attachments.map((f) => fileName(f.attachment_name)) };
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
      if (cur) d.activity_type ??= cur.activity_type;
      const canSaveNew = isNewForm(d.date) && await getPack(c.kv).then(canSaveNewForm, () => false);
      const check = checkDraft(d, { profile: await getProfile(c.kv, c.memberId), existing, canSaveNew, declared: canSaveNew && await declared(c.kv, c.memberId, d.date), keepDate: !!cur && d.date === cur.date });
      return { ...check, title_as_saved: normaliseTitle(d.title, (await getProfile(c.kv, c.memberId))?.colleges), ...(cur ? { checked_as: "edit", key: cur.key } : {}) };
    },
  },
  {
    name: "quick_log_link", description: "Prefilled myCPD Quick Log link for the user to log it themselves. Only when sign-in or quick_log fails, or quick_log or check_draft says to use it: if check_draft finds an error, fix the draft instead. Saves nothing by itself and has no expiry.",
    inputSchema: obj(draftProps, ["title", "date"]), annotations: { ...RO, openWorldHint: false },
    run: async (a) => ({ link: quickLogLink(draftFrom(a)) }),
  },

  // ---------- writing ----------
  {
    name: "quick_log", description: "Saves a new Quick Log entry after the user's yes. Refuses on check_draft errors. Optional upload_id attaches files.",
    inputSchema: obj({ ...draftProps, declaration_agreed: declaredProp, upload_id: { type: "string" } }, ["title", "date"]), annotations: WRITE,
    run: async (a, c) => {
      const d = draftFrom(a);
      const profile = await getProfile(c.kv, c.memberId);
      d.title = normaliseTitle(d.title, profile?.colleges);
      const first = checkDraft(d, { profile });
      if (!first.ok) return { saved: false, errors: first.errors }; // before asking myCPD for a year that may not exist
      const m = await api(c), isNew = isNewForm(d.date);
      if (isNew && !m.savesNewForm) return { saved: false, reason: NEW_FORM, link: quickLogLink(d), next: NEW_FORM_NEXT };
      if (isNew && !d.activity_type) return { saved: false, errors: [TYPE_NEEDED] };
      if (isNew && a.declaration_agreed !== true) return { saved: false, errors: [DECLARATION_NEEDED], declaration_line: DECLARATION_LINE, declaration: DECLARATION };
      if (isNew && !a.upload_id && (d.notes ?? "").trim().length < 3) return { saved: false, errors: [EVIDENCE_NEEDED] };
      const existing = await m.list(Number(d.date.slice(0, 4)));
      const check = checkDraft(d, { profile, existing, canSaveNew: isNew });
      if (!check.ok) return { saved: false, errors: check.errors };
      const files = a.upload_id ? await uploadedFiles(c, String(a.upload_id)) : null;
      if (files && files.files.length > LIMITS.attachments) return { saved: false, errors: [`At most ${LIMITS.attachments} files per entry.`] };
      const attachments = files ? await m.upload(files.files) : [];
      // Once this save works nothing below may fail the call: an error would look like "not saved" and invite a second copy.
      const res = await m.save({ ...d, ea_hours: d.ea_hours!, rp_hours: d.rp_hours!, mo_hours: d.mo_hours!, program_levels: d.program_levels!, notes: d.notes!, declaration_agreed: isNew }, null, attachments);
      if (isNew) await rememberDeclared(c.kv, c.memberId, d.date);
      if (files) await files.clear();
      const pending: PendingKey = { date: d.date, title: res.title || d.title, before: existing.map((x) => x.key) };
      const real = await waitForKey(m, pending);
      const temporary = !real && isProvisionalKey(res.key);
      if (temporary) await setPendingKey(c.kv, c.memberId, res.key!, pending).catch(() => {});
      const key = real ?? res.key ?? undefined;
      return { saved: true, key, ...(temporary ? { key_note: TEMP_KEY_NOTE } : key ? {} : { key_note: "Couldn't find the new entry's key yet; call list_activities before attaching anything." }), title: res.title, date: d.date, hours: check.total_hours, evidence: files?.files.map((f) => f.name) ?? [], warnings: check.warnings, note: "Shows in the CPD statement within about 5 minutes." };
    },
  },
  {
    name: "update_activity",
    description: "Changes a Quick Log entry after the user's yes. Omitted fields are kept; prefer add_program_levels and append_notes to replacing. Returns before and after.",
    inputSchema: obj({ key: { type: "string" }, ...draftProps, add_program_levels: { type: "array", items: { type: "string", enum: [...PLRS] } }, append_notes: { type: "string" }, declaration_agreed: declaredProp, upload_id: { type: "string" } }, ["key"]),
    annotations: WRITE,
    run: async (a, c) => {
      const m = await api(c);
      const cur = await m.get(String(a.key));
      if (!cur) throw new Error("No Quick Log entry with that key. Only Quick Log entries can be changed.");
      const isNew = isNewForm(a.date ?? cur.date);
      if ((isNew || isNewForm(cur.date)) && !m.savesNewForm) return { saved: false, errors: [NEW_FORM], next: "The user can change it in myCPD." };
      const before = fieldsOf(cur);
      const after = { ...before };
      if (a.activity_type) after.activity_type = String(a.activity_type).trim();
      for (const k of ["title", "date", "ea_hours", "rp_hours", "mo_hours", "program_levels", "notes"] as const) if (a[k] !== undefined) (after as any)[k] = a[k];
      const profile = await getProfile(c.kv, c.memberId);
      after.title = normaliseTitle(after.title, profile?.colleges);
      if (a.add_program_levels?.length) after.program_levels = [...new Set([...after.program_levels, ...a.add_program_levels])];
      if (a.append_notes) {
        const extra = String(a.append_notes).trim();
        if (after.notes.includes(extra)) return { saved: false, errors: ["That text is already in the notes."] };
        after.notes = after.notes.trim() ? `${after.notes.trimEnd()}\n\n${extra}` : extra;
      }
      const check = checkDraft(after, { profile, keepDate: after.date === before.date, canSaveNew: true });
      if (!check.ok) return { saved: false, errors: check.errors };
      if (isNew && a.declaration_agreed !== true) return { saved: false, errors: [DECLARATION_NEEDED], declaration_line: DECLARATION_LINE, declaration: DECLARATION };
      if (isNew && !a.upload_id && !cur.attachments.length && after.notes.trim().length < 3) return { saved: false, errors: [EVIDENCE_NEEDED] };
      after.declaration_agreed = isNew ? true : undefined;
      const files = a.upload_id ? await uploadedFiles(c, String(a.upload_id)) : null;
      if (cur.attachments.length + (files?.files.length ?? 0) > LIMITS.attachments) return { saved: false, errors: [`At most ${LIMITS.attachments} files per entry.`] };
      const attachments = [...cur.attachments, ...(files ? await m.upload(files.files) : [])];
      await m.save(after, cur.key, attachments, after.date === before.date ? cur.raw_date : undefined);
      if (isNew) await rememberDeclared(c.kv, c.memberId, after.date);
      if (files) await files.clear();
      const check2 = await readBack(m, cur.key);
      return { saved: true, key: cur.key, before, after: check2 ? { title: check2.title, date: check2.date, types: check2.types, program_levels: check2.program_levels, notes: check2.notes, attachments: check2.attachments.map((f) => fileName(f.attachment_name)) } : after, ...(check2 ? {} : { read_back: NOT_READ_BACK }), warnings: check.warnings };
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
      return { upload_id: id, link: `${c.origin}/upload/${id}`, note: c.approvals ? `Ask the user to open the link, add up to ${LIMITS.attachments} files (15 MB each), then come back and say done.` : `If the file is in this chat and your code sandbox can reach this address, upload it yourself: POST multipart/form-data with field "files" to the link. Otherwise ask the user to open the link, add up to ${LIMITS.attachments} files (15 MB each), and tell you when done. If your sandbox is blocked, the user can allow this address once: claude.ai > Settings > Capabilities > Allowed websites, add ${new URL(c.origin).host}.` };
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
    inputSchema: obj({ key: { type: "string" }, title: { type: "string", description: "Heading (and file name for other documents)" }, text: { type: "string" }, document_type: { type: "string", enum: ["reflection", "other"], description: "Default from the title" } }, ["key", "title", "text"]),
    annotations: WRITE,
    run: async (a, c) => {
      const kind = a.document_type ?? (AVMO_PATTERNS.reflection.test(String(a.title)) ? "reflection" : "other");
      let base = String(a.title), key = String(a.key);
      if (kind === "reflection") { // a recognisable name, so iam_progress can tell the entry has its reflection
        const cur = await (await api(c)).get(key);
        if (!cur) throw new Error("No Quick Log entry with that key.");
        base = `Reflection - ${withoutAvmoPrefix(cur.title)}`; key = cur.key;
      }
      const name = base.replace(/[^\w .()-]/g, "").slice(0, 80).trim() || "Document", words = wordCount(String(a.text));
      const res: any = await attachFiles(c, key, { files: [{ name: `${name}.pdf`, type: "application/pdf", data: textPdf(String(a.title), String(a.text)) }], clear: async () => {} });
      if (res.attached && kind === "reflection") {
        const st = await getSettings(c.kv, c.memberId);
        await setSettings(c.kv, c.memberId, { ...st, reflections: { ...st.reflections, [key]: { file: `${name}.pdf`, words } } });
      }
      return { ...res, words, document_type: kind };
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
      const csvCell = (v: unknown) => { const t = String(v ?? ""); return /[",\r\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; };
      for (let y = from; y <= to; y++) {
        const acts = await m.list(y);
        const det = await m.details(acts.filter((x) => x.kind === "QUICK_LOG").map((x) => x.key));
        const rows = acts.map((x) => {
          const d = det[x.key];
          return { ...x, notes: d?.description ?? "", program_levels: d?.program_levels ?? [], attachments: (d?.attachments ?? []).map((f: any) => fileName(f.attachment_name ?? "")) };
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
      files.push({ name: "helper-settings.json", data: JSON.stringify({ profile: await getProfile(c.kv, c.memberId), avmo_tags: await getTags(c.kv, c.memberId), ...(await getSettings(c.kv, c.memberId)) }, null, 2) });
      const name = `myCPD backup ${from}-${to} (${todayBrisbane()}).zip`;
      const id = await putDownload(c.kv, name, "application/zip", zip(files));
      return { years: summary, link: `${c.origin}/files/${id}/${encodeURIComponent(name)}`, expires: "in 1 hour", note: "Suggest saving it somewhere safe; RACGP asks you to keep CPD records for 3 years." };
    },
  },

  // ---------- AVMO add-on ----------
  {
    name: "iam_progress", avmo: true,
    description: "IAM AVMO totals for a year against the role's minimums, IAM flags to go through with the user, RP entries with no confirmed written reflection, and unprefixed maybe-aviation entries. Not for RACGP hours: use progress.",
    inputSchema: obj({ year, include_pdp: { type: "boolean", description: "Count the PDP (IAM default: no)" } }), annotations: RO,
    run: async (a, c) => {
      const y = Number(a.year) || thisYear();
      const profile = await getProfile(c.kv, c.memberId), settings = await getSettings(c.kv, c.memberId);
      const tags = new Set(await getTags(c.kv, c.memberId));
      const r = requirementsFor("iam", y, profile, settings), m = await api(c), acts = await m.list(y);
      const { pick } = poolOf(acts, tags, r, a.include_pdp);
      const totals = sumHours(pick), short = shortOf(totals, r.minimums), checked = await review(m, pick, settings), keys = new Set(pick.map((x) => x.key));
      return {
        year: y, role: profile?.role, minimums: r.minimums, minimums_source: r.source, standing: r.standing, pdp_included: pick.some((x) => x.kind === "PDP"),
        totals, met: !short.length, short_of: short, ...margins(totals, r.minimums),
        ...(profile?.role === "RAVMO" ? { assumption: "RAVMOs share the AVMO 15 h minimum; the AVMO split is assumed." } : {}),
        avmo_entries: pick.map((x) => ({ date: x.date, title: x.title, key: x.key, types: x.types, kind: x.kind, tagged_locally: tags.has(x.key) && !hasAvmoPrefix(x.title ?? "") })),
        iam_flags: checked.flags, ...(checked.dismissed.length ? { iam_flags_dismissed: checked.dismissed } : {}), rp_entries_needing_reflection: checked.need,
        maybe_aviation_unprefixed: acts.filter((x) => !keys.has(x.key) && x.kind !== "PDP").map((x) => ({ date: x.date, title: x.title, key: x.key, ...aviationLikelihood(x.title ?? "") })).filter((x) => x.level !== "unlikely"),
        ...(r.notes ? { notes: r.notes } : {}),
      };
    },
  },
  {
    name: "iam_flag", avmo: true,
    description: "After the user confirms a flagged entry is fine, dismisses its flag from iam_progress; restore brings it back.",
    inputSchema: obj({ key: { type: "string" }, flag: { type: "string", enum: [...IAM_FLAGS] }, action: { type: "string", enum: ["dismiss", "restore"], description: "Default dismiss" } }, ["key", "flag"]),
    annotations: { ...WRITE, openWorldHint: false, idempotentHint: true },
    run: async (a, c) => {
      if (!(IAM_FLAGS as readonly string[]).includes(a.flag)) throw new Error(`flag is one of ${IAM_FLAGS.join(", ")}.`);
      const st = await getSettings(c.kv, c.memberId), all = { ...st.iam_flags_dismissed }, codes = new Set(all[a.key] ?? []);
      if (a.action === "restore") codes.delete(a.flag); else codes.add(a.flag);
      if (codes.size) all[a.key] = [...codes].sort(); else delete all[a.key];
      await setSettings(c.kv, c.memberId, { ...st, iam_flags_dismissed: all });
      return { key: a.key, dismissed: [...codes].sort() };
    },
  },
  {
    name: "casa_progress", avmo: true,
    description: "DAMEs: entries since the last CASA designation renewal that would count at re-appointment, and the likely next period. renewed and period_years are saved. Not for RACGP hours: use progress.",
    inputSchema: obj({ renewed: { type: "string", description: "Date last renewed, YYYY-MM-DD" }, period_years: { type: "integer", minimum: 1, maximum: 3 } }), annotations: { ...WRITE, idempotentHint: true },
    run: async (a, c) => {
      if (a.renewed !== undefined && !isRealDate(String(a.renewed))) throw new Error("renewed must be a real date, YYYY-MM-DD.");
      if (a.period_years !== undefined && ![1, 2, 3].includes(a.period_years)) throw new Error("period_years is 1, 2 or 3.");
      const st = await getSettings(c.kv, c.memberId), casa = { ...st.casa };
      if (a.renewed !== undefined) casa.renewed = a.renewed;
      if (a.period_years !== undefined) casa.period_years = a.period_years;
      if (casa.renewed !== st.casa?.renewed || casa.period_years !== st.casa?.period_years) await setSettings(c.kv, c.memberId, { ...st, casa });
      const today = todayBrisbane(), r = requirementsFor("casa", Number(today.slice(0, 4)), await getProfile(c.kv, c.memberId), st);
      if (!casa.renewed) return { standing: r.standing, made: false, ask: "When was the designation last renewed (YYYY-MM-DD), and for how many years? Pass renewed and period_years; they are saved." };
      return casaReport(await api(c), r, casa.renewed, casa.period_years ?? 3, today);
    },
  },
  {
    name: "blank_forms", avmo: true,
    description: "Links (1 h) to the official blank year-end coversheet and log: iam or serco_ahs.",
    inputSchema: obj({ year: formYear, layout: { type: "string", enum: ["iam", "serco_ahs"] } }, ["layout"]),
    annotations: RO,
    run: async (a, c) => { const y = formsYear(a.year), set = layoutName(a.layout) === "iam" ? "iam" : "serco_ahs"; return { year: y, layout: set, ...(await blankFormLinks(c, set, y)) }; },
  },
  {
    name: "avmo_logbook", avmo: true,
    description: "One year-end coversheet and log: iam or serco_ahs (official forms, filled by you or by a page the user opens) or generic (the helper's own layout; only if asked). Ask the printed details only now; never saved. Reply includes the year-end checklist.",
    inputSchema: obj({ year: formYear, layout: { type: "string", enum: [...LAYOUTS] }, ...formProps }, ["layout"]), annotations: RO,
    run: async (a, c) => {
      const y = formsYear(a.year), layout = layoutName(a.layout);
      return { ...(await makeSet(c, await api(c), a, y, layout, a.pool ?? setsFor(await getProfile(c.kv, c.memberId))[0])), guide: YEAR_END_GUIDE };
    },
  },
  {
    name: "year_end_forms", avmo: true,
    description: "Every official year-end set the profile needs, each as avmo_logbook makes it. sets overrides the profile: pass it if the user asked for only one, such as serco_ahs.",
    inputSchema: obj({ year: formYear, sets: { type: "array", items: { type: "string", enum: [...LAYOUTS] } }, ...formProps }), annotations: RO,
    run: async (a, c) => {
      const y = formsYear(a.year), profile = await getProfile(c.kv, c.memberId);
      const sets = [...new Set<(typeof LAYOUTS)[number]>(a.sets?.length ? a.sets.map(layoutName) : setsFor(profile))];
      if (!sets.length) return { year: y, sets: [], note: "This profile has no IAM or employer submission. The college's certificate of completion is all that's needed: use statement for the RACGP CPD statement." };
      const m = await api(c), out = [];
      for (const s of sets) out.push(await makeSet(c, m, a, y, s, a.pool ?? setsFor(profile)[0]));
      const e = profile?.employer_submission;
      return { year: y, profile: profileOut(profile!), sets: out, guide: YEAR_END_GUIDE, ...(e === "bupa" || e === "defence" ? { other_employers: `${e}: no official forms are known yet; ask the user for theirs.` } : {}) };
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
    description: "ACAsM CPD for a year: EA/RP/MO from all entries against the user's ACAsM minimums, aerospace-specific share (50% needed), PDP, unprefixed maybe-aviation entries, lodging deadline. Not for RACGP hours: use progress.",
    inputSchema: obj({ year }), annotations: RO,
    run: async (a, c) => {
      const y = Number(a.year) || thisYear();
      const profile = await getProfile(c.kv, c.memberId);
      const tags = new Set(await getTags(c.kv, c.memberId));
      const m = await api(c);
      const acts = await m.list(y);
      const aero = (x: Activity) => hasAvmoPrefix(x.title ?? "") || tags.has(x.key);
      const totals = sumHours(acts), aeroT = sumHours(acts.filter(aero));
      const min = acasmMinimums(profile?.acasm);
      const share = totals.total ? aeroT.total / totals.total : 0;
      const gaps = [
        ...shortOf(totals, min),
        share < min.specialty_share && `aerospace-specific ${aeroT.total} of ${totals.total} h (${Math.round(share * 100)}%, needs 50%)`,
      ].filter(Boolean);
      let pdp_status: string | null = null;
      try { pdp_status = (await m.pdp(y))?.pdp_status ?? null; } catch { /* left unknown */ }
      return {
        year: y, acasm: profile?.acasm ?? "not set", standing: requirementsFor("acasm", y, profile, await getSettings(c.kv, c.memberId)).standing, minimums: min, totals, aerospace_specific: { ...aeroT, share: Math.round(share * 100) / 100 },
        met: gaps.length === 0, short_of: gaps, pdp_status,
        ...(profile?.acasm === "registrar" ? { assumption: ACASM_REGISTRAR_NOTE } : {}),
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
      const picked: { y: number; x: Activity; aerospace: boolean }[] = [], pdp: Record<number, string | null> = {};
      for (const y of years) {
        const acts = await m.list(y);
        try { pdp[y] = (await m.pdp(y))?.pdp_status ?? null; } catch { pdp[y] = null; }
        for (const x of acts.slice().sort((p, q) => p.date.localeCompare(q.date))) {
          const aerospace = hasAvmoPrefix(x.title ?? "") || tags.has(x.key);
          if (!a.aerospace_only || aerospace) picked.push({ y, x, aerospace });
        }
      }
      // Notes come 20 entries to a request: one each could pass the 50 requests Cloudflare's free plan allows.
      const ask = picked.filter(({ x }) => a.notes?.[x.key] === undefined && x.kind === "QUICK_LOG").map(({ x }) => x.key);
      const det = await m.details(ask), unread = ask.filter((k) => det[k] === undefined).length;
      const rows: AcasmRow[] = picked.map(({ y, x, aerospace }) => ({ year: y, date: x.date, title: withoutAvmoPrefix(x.title ?? ""), description: a.descriptions?.[x.key], code: a.codes?.[x.key] ?? (x.kind === "PDP" ? "CPD Plan" : undefined), notes: a.notes?.[x.key] ?? (det[x.key]?.description || undefined), aerospace, EA: x.types.EA ?? 0, RP: x.types.RP ?? 0, MO: x.types.MO ?? 0 }));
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
        layout: a.layout, years: byYear, minimums: min, ...(profile?.acasm === "registrar" ? { assumption: ACASM_REGISTRAR_NOTE } : {}), entries: rows.length,
        ...(rows.some((r) => !r.code) ? { without_code: rows.filter((r) => !r.code).length } : {}), ...(unread ? { notes_missing: unread } : {}),
        pdf: `${c.origin}/files/${pdfId}/${encodeURIComponent(pdfName)}`, csv: `${c.origin}/files/${csvId}/${encodeURIComponent(csvName)}`, expires: "in 1 hour",
        note: a.layout === "application"
          ? "ACAsM's application asks for its own CPD template (a points-based spreadsheet). This summary gives the same activities in hours; ask the secretariat whether it can be attached as is. Each upload must be under 500 KB."
          : "Key these into the ACAsM member portal (CPD, Log your CPD) by 31 March. The name was used for this document only and isn't saved.",
      };
    },
  },
  {
    name: "acasm_logbook", acasm: true,
    description: "ACAsM registrar log book from myCPD. preview (default) sorts aerospace entries by the 'ACAsM log:' line in their notes and lists what's unsorted or blank; make gives a page that adds them to the Excel log book kept on the user's device. Never fills in applicants' details. Read acasm_reference training first.",
    inputSchema: obj({
      mode: { type: "string", enum: ["preview", "make"] }, year,
      from: { type: "string", description: "YYYY-MM-DD, for a term or other period instead of a year" }, to: { type: "string", description: "YYYY-MM-DD" },
      lines: { type: "object", additionalProperties: { type: "string" }, description: "Activity key to the line's text (after 'ACAsM log:'), once the user agrees; used instead of the entry's own" },
    }), annotations: RO,
    run: async (a, c) => {
      const y = Number(a.year) || Number(String(a.to ?? a.from ?? "").slice(0, 4)) || thisYear();
      const from = String(a.from ?? `${y}-01-01`), to = String(a.to ?? `${y}-12-31`);
      if (!isRealDate(from) || !isRealDate(to) || from > to || Number(to.slice(0, 4)) - Number(from.slice(0, 4)) > 5) throw new Error("from and to must be real dates (YYYY-MM-DD), from first, at most 5 years apart.");
      const m = await api(c), acts: Activity[] = [];
      for (let q = Number(from.slice(0, 4)); q <= Number(to.slice(0, 4)); q++) acts.push(...(await m.list(q)).filter((x) => x.date >= from && x.date <= to));
      const ask = acts.filter((x) => x.kind === "QUICK_LOG").map((x) => x.key), det = await m.details(ask), unread = ask.filter((k) => !det[k]).length;
      const read = Object.fromEntries(ask.filter((k) => det[k]).map((k) => [k, { notes: String(det[k].description ?? ""), files: (det[k].attachments ?? []).map((f: any) => fileName(f.attachment_name ?? "")) }]));
      const { rows, ...sorted } = sortLog(acts, read, new Set(await getTags(c.kv, c.memberId)), a.lines ?? {});
      const out = { from, to, ...sorted, ...(unread ? { notes_missing: unread } : {}), medicals: ACASM_LOG.medicals };
      if (a.mode !== "make") return { ...out, made: false };
      if (!rows.length) return { ...out, made: false, note: "Nothing is sorted yet, so there is nothing to add." };
      const name = `ACAsM log book to ${to}.xlsx`, id = await putDownload(c.kv, "fill_forms.py", "text/x-python", new TextEncoder().encode(logFillerScript({ name, rows })).buffer as ArrayBuffer);
      const script = `${c.origin}/files/${id}/fill_forms.py`;
      const blank = (await getProfile(c.kv, c.memberId))?.acasm === "registrar" ? await blankLog(c.kv, c.session) : undefined; // registrars only
      const blanks = blank ? [{ name: "blank.xlsx", link: `${c.origin}/files/${await putDownload(c.kv, "blank.xlsx", blank.type, blank.data)}/blank.xlsx` }] : [];
      const page = await putFillPage(c.kv, { title: "ACAsM registrar log book", script, blanks, own: ACASM_LOG.page });
      return {
        ...out, made: true, rows: rows.length,
        fill: { page: `${c.origin}/fill/${page}`, how: ACASM_LOG.how, ...(blank ? {} : { no_blank: ACASM_LOG.no_blank }) },
        links_expire: "in 1 hour",
      };
    },
  },
  {
    name: "acasm_form", acasm: true,
    description: "ACAsM registrar forms, filled with the registrar's own parts. preview (default) lists what the registrar writes, how much fits and what's left for others, with the myCPD entry if key is given; make gives a page that fills the PDF on the user's device. Never fills ratings, assessors' comments or signatures.",
    inputSchema: obj({
      form: { type: "string", enum: Object.keys(ACASM_FORMS.forms) }, mode: { type: "string", enum: ["preview", "make"] },
      key: { type: "string", description: "The myCPD entry it's about" },
      fields: { type: "object", additionalProperties: { type: "string" }, description: "Field to text, as preview lists them, once the user agrees" },
      registrar: { type: "string", description: "Name; on this form only, not saved" }, supervisor: { type: "string" }, assessor: { type: "string" }, site: { type: "string", description: "Training site" },
      semester: { type: "integer", enum: [1, 2] }, year,
    }, ["form"]), annotations: RO,
    run: async (a, c) => {
      const f = Object.hasOwn(ACASM_FORMS.forms, a.form) ? ACASM_FORMS.forms[a.form] : null;
      if (!f) throw new Error(`form must be one of: ${Object.keys(ACASM_FORMS.forms).join(", ")}.`);
      const x = a.key ? await (await api(c)).get(String(a.key)) : null;
      if (a.key && !x) throw new Error("No Quick Log entry with that key. Only Quick Log entries can be opened this way.");
      const kind = ACASM_FORMS.log[a.form], values = formValues(a.form, a);
      const out = {
        form: a.form, title: f.title, ...(x ? { entry: { key: x.key, date: x.date, title: x.title, notes: x.notes, attachments: x.attachments.map((n) => fileName(n.attachment_name)) } } : {}),
        left_for_others: f.left, ...(kind ? { log_line: `ACAsM log: ${kind}${values.assessor ? `; assessor: ${values.assessor}` : ""}` } : {}),
      };
      if (a.mode !== "make") return { ...out, made: false, fields: f.fields, also: [...Object.keys(ACASM_FORMS.people), "semester", "year"], how: ACASM_FORMS.draft };
      if (!Object.keys(values).length) return { ...out, made: false, note: "Nothing was given to fill in." };
      const name = `ACAsM ${f.title}${x ? ` ${x.date}` : a.year ? ` ${a.year}${a.semester ? ` semester ${a.semester}` : ""}` : ""}.pdf`;
      const id = await putDownload(c.kv, "fill_forms.py", "text/x-python", new TextEncoder().encode(acasmFormScript({ form: a.form, title: f.title, left: f.left, name, values })).buffer as ArrayBuffer);
      const blank = (await getProfile(c.kv, c.memberId))?.acasm === "registrar" ? await blankAcasmForm(c.kv, c.session, a.form) : undefined; // registrars only
      const blanks = blank ? [{ name: "blank.pdf", link: `${c.origin}/files/${await putDownload(c.kv, "blank.pdf", blank.type, blank.data)}/blank.pdf` }] : [];
      const page = await putFillPage(c.kv, { title: `ACAsM ${f.title.toLowerCase()}`.replace("mini-cex", "mini-CEX"), script: `${c.origin}/files/${id}/fill_forms.py`, blanks, own: ACASM_FORMS.page });
      return {
        ...out, made: true, given: Object.keys(values), not_given: Object.keys(f.fields).filter((k) => !values[k]),
        fill: { page: `${c.origin}/fill/${page}`, how: ACASM_FORMS.how, ...(blank ? {} : { no_blank: ACASM_FORMS.no_blank }) }, links_expire: "in 1 hour",
      };
    },
  },
  {
    name: "tag_avmo", avmo: true,
    description: "Adds the AVMO prefix to past entries. preview (default) lists candidates with likelihood and changes nothing; apply takes the keys the user confirmed (Quick Log titles renamed; provider, PDP and self-directed entries tagged locally).",
    inputSchema: obj({ mode: { type: "string", enum: ["preview", "apply"] }, year, keys: { type: "array", items: { type: "string" } } }),
    annotations: WRITE,
    run: async (a, c) => tagRun(a, c, true, await avmoMark(c)),
  },
  {
    name: "untag_avmo", avmo: true,
    description: "Removes the AVMO prefix or tag. preview lists; apply takes confirmed keys.",
    inputSchema: obj({ mode: { type: "string", enum: ["preview", "apply"] }, year, keys: { type: "array", items: { type: "string" } } }),
    annotations: WRITE,
    run: async (a, c) => tagRun(a, c, false, await avmoMark(c)),
  },

  // ---------- other colleges ----------
  {
    name: "tag_college", college: true,
    description: "Flags past entries for one of the user's other colleges (LEGAL, AESTHETIC or SKIN CANCER at the start of the title). preview (default) lists candidates with likelihood and changes nothing; apply takes the keys the user confirmed. remove takes the flag off instead.",
    inputSchema: obj({ college: { type: "string", enum: [...COLLEGE_IDS] }, mode: { type: "string", enum: ["preview", "apply"] }, year, keys: { type: "array", items: { type: "string" } }, remove: { type: "boolean" } }, ["college"]),
    annotations: WRITE,
    run: async (a, c) => tagRun(a, c, !a.remove, await collegeMark(c, a.college)),
  },
  {
    name: "college_cpd", college: true,
    description: "CPD flagged for one of the user's other colleges in a year: entries, hours, that college's minimum if it publishes one, and entries that may be missing the flag. make true also gives a PDF and a spreadsheet (links 1 h). Not for RACGP hours: use progress.",
    inputSchema: obj({ college: { type: "string", enum: [...COLLEGE_IDS] }, year: formYear, make: { type: "boolean" }, name: { type: "string", description: "Printed on the PDF only, never saved" } }, ["college"]), annotations: RO,
    run: async (a, c) => {
      const id = a.college as College, info = COLLEGES[id], y = formsYear(a.year), tags = await collegeTags(c, id);
      const acts = (await (await api(c)).list(y)).filter((x) => x.kind !== "PDP"), flagged = (x: Activity) => hasCollege(x.title ?? "", id) || tags.has(x.key);
      const pick = acts.filter(flagged).sort((p, q) => p.date.localeCompare(q.date)), totals = sumHours(pick);
      const out = {
        year: y, college: id, name: info.bodies, totals,
        ...(info.minimum ? { minimum: info.minimum, hours_met: totals.total >= info.minimum } : {}), rule: info.rule,
        entries: pick.map((x) => ({ date: x.date, title: x.title, key: x.key, types: x.types })),
        maybe_unflagged: acts.filter((x) => !flagged(x)).map((x) => ({ date: x.date, title: x.title, key: x.key, ...collegeLikelihood(x.title ?? "", id) })).filter((x) => x.level !== "unlikely"),
      };
      if (!a.make) return out;
      if (!pick.length) return { ...out, made: false, note: `Nothing is flagged ${info.flag} in ${y}. Use tag_college first.` };
      const rows = pick.map((x) => ({ date: x.date, title: splitFlags(x.title ?? "").rest, EA: x.types.EA ?? 0, RP: x.types.RP ?? 0, MO: x.types.MO ?? 0 }));
      const base = `${info.flag} CPD ${y}`, save = async (name: string, type: string, data: ArrayBuffer) => `${c.origin}/files/${await putDownload(c.kv, name, type, data)}/${encodeURIComponent(name)}`;
      return { ...out, made: true, pdf: await save(`${base}.pdf`, "application/pdf", collegePdf(y, info.covers, String(a.name ?? ""), rows)),
        csv: await save(`${base}.csv`, "text/csv", new TextEncoder().encode(collegeCsv(rows)).buffer as ArrayBuffer), expires: "in 1 hour" };
    },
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
    // A list that fails is tried again like one without the entry: by now it is saved.
    const hit = findNewKey(await m.list(Number(p.date.slice(0, 4))).catch(() => []), p);
    if (hit) return hit;
    if (i < 5) await sleep(KEY_WAIT_MS);
  }
  return null;
}
/** The entry after a save, or null. The save has already worked, so a failed read must not look like a failed save. */
const readBack = (m: MyCpd, key: string) => m.get(key).catch(() => null);
const NOT_READ_BACK = "Saved, but myCPD couldn't be read again to confirm it. Don't save it again; check with get_activity.";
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
  return { files, clear: () => clearUploadSlot(c.kv, id, slot).catch(() => {}) } // left files expire within the hour;
}

async function attachFiles(c: Ctx, key: string, f: { files: { name: string; type: string; data: ArrayBuffer }[]; clear: () => Promise<void> }) {
  const m = await api(c);
  const cur = await m.get(key);
  if (!cur) throw new Error("No Quick Log entry with that key.");
  if (cur.attachments.length + f.files.length > LIMITS.attachments) return { attached: false, error: `That would make ${cur.attachments.length + f.files.length} files; myCPD allows ${LIMITS.attachments}.` };
  if (isNewForm(cur.date) && !m.savesNewForm) return { attached: false, error: NEW_FORM, next: "The user can attach it in myCPD." };
  const added = await m.upload(f.files);
  await m.save(fieldsOf(cur), cur.key, [...cur.attachments, ...added], cur.raw_date);
  await f.clear();
  const after = await readBack(m, cur.key);
  return { attached: true, title: cur.title, files: f.files.map((x) => x.name), attachments_now: after?.attachments.map((x) => fileName(x.attachment_name)), ...(after ? {} : { read_back: NOT_READ_BACK }) };
}

/** A mark on entries: the title's flag, or the helper's own note where the title can't change. */
interface Mark { name: string; already: string; list: string; tags: Set<string>; on: (title: string) => boolean; add: (title: string) => string; remove: (title: string) => string; likelihood: (title: string) => { level: "likely" | "possible" | "unlikely"; matched: string[] }; save: (tags: Set<string>) => Promise<void> }
const avmoMark = async (c: Ctx): Promise<Mark> => ({ name: "AVMO", already: "already_avmo", list: "avmo_entries", tags: new Set(await getTags(c.kv, c.memberId)), on: hasAvmoPrefix, add: withAvmoPrefix, remove: withoutAvmoPrefix, likelihood: aviationLikelihood, save: (t) => setTags(c.kv, c.memberId, [...t]) });
const collegeTags = async (c: Ctx, id: College) => new Set((await getSettings(c.kv, c.memberId)).college_tags?.[id] ?? []);
const collegeMark = async (c: Ctx, id: College): Promise<Mark> => ({ name: COLLEGES[id].flag, already: "already_flagged", list: "flagged_entries", tags: await collegeTags(c, id), on: (t) => hasCollege(t, id), add: (t) => setCollege(t, id, true), remove: (t) => setCollege(t, id, false), likelihood: (t) => collegeLikelihood(t, id),
  save: async (t) => { const st = await getSettings(c.kv, c.memberId); await setSettings(c.kv, c.memberId, { ...st, college_tags: { ...st.college_tags, [id]: [...t].sort() } }); } });

async function tagRun(a: any, c: Ctx, adding: boolean, mark: Mark) {
  const y = Number(a.year) || thisYear();
  const m = await api(c);
  const acts = await m.list(y);
  const tags = mark.tags;
  const tagged = (x: Activity) => mark.on(x.title ?? "") || tags.has(x.key);
  if ((a.mode ?? "preview") === "preview") {
    if (adding) {
      const items = acts.filter((x) => !tagged(x) && x.kind !== "PDP").map((x) => ({ date: x.date, title: x.title, key: x.key, kind: x.kind, ...mark.likelihood(x.title ?? ""), how: x.kind === "QUICK_LOG" ? "rename" : "local tag" }));
      const order = { likely: 0, possible: 1, unlikely: 2 } as const;
      items.sort((p, q) => order[p.level] - order[q.level]);
      return { year: y, changes_nothing: true, [mark.already]: acts.filter(tagged).length, candidates: items };
    }
    return { year: y, changes_nothing: true, [mark.list]: acts.filter(tagged).map((x) => ({ date: x.date, title: x.title, key: x.key, kind: x.kind, how: mark.on(x.title ?? "") ? (x.kind === "QUICK_LOG" ? "rename" : "can't rename (title from provider)") : "local tag" })) };
  }
  const keys: string[] = a.keys ?? [];
  if (!keys.length) return { error: "Give the keys the user confirmed." };
  const results = [];
  for (const key of keys) {
    const x = acts.find((q) => q.key === key);
    if (!x) { results.push({ key, result: "skipped", reason: `not found in ${y}` }); continue; }
    if (adding && tagged(x)) { results.push({ key, title: x.title, result: "skipped", reason: `already ${mark.name}` }); continue; }
    if (!adding && !tagged(x)) { results.push({ key, title: x.title, result: "skipped", reason: `not ${mark.name}` }); continue; }
    if (x.kind !== "QUICK_LOG" || (!adding && tags.has(key) && !mark.on(x.title ?? ""))) {
      if (adding) tags.add(key); else tags.delete(key);
      if (!adding && mark.on(x.title ?? "") && x.kind !== "QUICK_LOG") { results.push({ key, title: x.title, result: "failed", reason: "title comes from the provider and can't be changed" }); continue; }
      results.push({ key, title: x.title, result: "done", how: adding ? "tagged locally" : "local tag removed" });
      continue;
    }
    try {
      const cur = await m.get(key);
      if (!cur) throw new Error("couldn't read the entry");
      const title = adding ? mark.add(cur.title) : mark.remove(cur.title);
      await m.save({ ...fieldsOf(cur), title }, key, cur.attachments, cur.raw_date);
      const back = await readBack(m, key);
      const intact = !!back && back.title === title && back.notes === cur.notes && back.hours === cur.hours && back.attachments.length === cur.attachments.length && back.program_levels.join() === cur.program_levels.join();
      results.push({ key, title_before: cur.title, title_after: back?.title, result: intact ? "done" : "check", ...(intact ? {} : { reason: back ? "read-back differs; check the entry" : NOT_READ_BACK }) });
    } catch (e) {
      if (e instanceof SignInError) { results.push({ key, result: "failed", reason: e.message }); break; } // stop at the first sign-in error
      results.push({ key, result: "failed", reason: (e as Error).message });
    }
  }
  await mark.save(tags);
  return { year: y, results };
}

// Every tool is always listed, so a profile change never needs a new chat.
// AVMO tools explain themselves if the profile has no aviation role.
export async function toolsFor(_c: Ctx) {
  return TOOLS.map((t) => t.acasm ? { ...t, description: `${t.description} For ACAsM members and registrars only.`, run: async (a: any, c: Ctx) => {
    if (!inAcasm(await getProfile(c.kv, c.memberId))) return { note: "This is for ACAsM (Australasian College of Aerospace Medicine) members and registrars, and the profile has no ACAsM standing. For CPD hours or what's left to do, call progress now instead; don't ask about ACAsM. Only if the user asked about ACAsM, ask their ACAsM standing (registrar, associate or fellow) and call set_profile with acasm first." };
    return t.run(a, c);
  } } : (t.avmo ? { ...t, description: `${t.description} For aviation medical officers only.`, run: async (a: any, c: Ctx) => {
    if (!isAviation(await getProfile(c.kv, c.memberId))) return { note: "This is for aviation medical officers. The user's profile has no AVMO role. For CPD hours or what's left to do, call progress instead. If they hold an AVMO role, call set_profile first." };
    return t.run(a, c);
  } } : t.college ? { ...t, description: `${t.description} Only for members of those colleges.`, run: async (a: any, c: Ctx) => {
    if (!COLLEGE_IDS.includes(a.college)) throw new Error(`college is one of ${COLLEGE_IDS.join(", ")}.`);
    if (!(await getProfile(c.kv, c.memberId))?.colleges?.includes(a.college)) return { note: `This is for members of a college for ${COLLEGES[a.college as College].covers}, and the profile doesn't list one. For CPD hours or what's left to do, call progress instead. Only if the user says they're a member, call set_profile with colleges first.` };
    return t.run(a, c);
  } } : t));
}

/** Sent when a chat connects. Apps cut long instructions off without saying so,
 * so this stays short and the rules themselves come from get_rules. */
export const INSTRUCTIONS = `CPD helper: logs and manages the user's RACGP myCPD.

Before any CPD work in a chat, call get_rules once and follow what it returns. The RACGP rules, how to draft and log entries, and this user's aviation (AVMO), year-end, ACAsM and other college rules are only there, not here.

Always: show a draft and wait for a clear yes before saving, changing or deleting anything. Never inflate hours. If sign-in fails, say so and don't retry.`;

/** Given once, when the role is first saved, so apps without Claude's setup prompt get a proper first use. */
const firstUse = (aviation: boolean) => ["Before the first change, offer to back up their CPD (backup_all, from last year).",
  "Offer to show their progress for the year in a few lines.", ...(aviation ? ["Offer to check for aviation entries without the AVMO prefix (tag_avmo, preview)."] : []),
  "Mention once, in a line, that if they're also in a legal medicine, cosmetic or aesthetic, or skin cancer college, you can flag that CPD too (set_profile colleges).",
  "Then ask what they'd like to do. Keep it short: one offer at a time, and skip the rest if they asked for something else."].join(" ");
const SETUP = "No profile yet: before anything else, ask one setup question: are they an MO, or do they hold an aviation medical officer credential (AVMO, SAVMO or RAVMO)? RAVMOs: also ask if they are in ACAsM (Australasian College of Aerospace Medicine) fellowship training (acasm registrar). SAVMOs: ask if they are an ACAsM Fellow (acasm fellow). Then call set_profile, which returns any rules to add. Don't ask for their name or employer now.";

export function friendlyError(e: unknown): string {
  if (e instanceof SignInError) return e.rejected ? `${e.message} If your RACGP password changed, connect the helper again in your app's settings (in Claude, tap Reconnect on this connector).` : e.message;
  if (e instanceof StoreError) return e.message;
  return (e as Error)?.message || String(e);
}
