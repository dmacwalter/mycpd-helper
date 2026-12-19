// Rules: RACGP rules for everyone, plus a short AVMO add-on for aviation
// medical officers. Hard limits and arithmetic live here as small pure
// functions; judgement calls (type split, PLR fit, wording) are left to Claude,
// guided by RULES_TEXT. Checked against RACGP CPD guidance on 29 Oct 2026.

export const RULES_VERSION = "2026.12.19";

// The only thing kept about the user: their role. MO = medical officer with no
// aviation credential. Name and employer are asked only when making year-end
// reports and are never stored.
export type Role = "MO" | "AVMO" | "SAVMO" | "RAVMO";
export interface Profile { role: Role }
export const isAviation = (p?: { role?: string } | null) => !!p && ["AVMO", "SAVMO", "RAVMO"].includes(String(p.role));

export const RACGP_RULES = `RACGP myCPD rules (everyone)

- Annual minimum 50 h: EA at least 12.5; RP at least 5; MO at least 5; RP and MO combined at least 25 (including those 5 + 5); 12.5 h of any type. Hours over 50 do not carry over. One activity can be split across types. Hours go in 0.5 h steps.
- Types: EA = learning that builds knowledge or skills (reading, lectures, webinars, podcasts, conferences, grand rounds, courses, CPR). RP = reflection on feedback about your own work (case-based discussion, peer group learning, supervision or mentoring, practice or team meetings, multi-source or patient feedback, workplace performance review, doctor health and wellbeing, PDP). MO = using your own work or patient data to check quality (audit or mini-audit, PDSA, critical event analysis, QI project, outcome evaluation, research as investigator). Team-care reviews and MSF can be split RP/MO.
- MO claims MUST say in the notes how patient or work data was used. RP claims should say what feedback or review of own practice happened.
- Program-level requirements (PLRs): at least one activity each CPD year in each of Culturally Safe Practice (CSP; focus Aboriginal and Torres Strait Islander health, can extend to other cultures), Health Inequities (HI; avoidable differences in health opportunities or outcomes between groups, e.g. access, rural and remote, socioeconomic, disability, occupational groups) and Professionalism and Ethical Practice (EP; ethics, consent, confidentiality, fitness-to-work decisions, conflicts of interest, supervision, regulation). Tick only where the activity genuinely engages the area, and say so in the notes. When one plausibly applies, ask rather than guess.
- PDP: required each year, completed in myCPD; up to 5 h RP. myCPD records it as its own entry: never Quick Log a PDP.
- CPR: once per triennium (2026 to 2028), hands-on (HLTAID009 or an ARC-guideline BLS/ALS course with CPR; online-only does not count). Counts as EA. Shown in myCPD as the BLS requirement.
- Advanced Life Support 2 (ALS2): optional for GPs, not a RACGP requirement. progress lists it under optional, never as outstanding. Don't tell the user they need it; mention it only if they ask or it suits their work (for example rural generalist or emergency roles).
- Never Quick Log activities done through RACGP or its accredited providers, or found via myCPD Browse: they arrive by themselves (kind PROV_ACT). Logging them again duplicates them.
- Activities go in the calendar year they happened. The previous year can be logged until 28 February.
- Audit readiness: specific titles (topic, organisation or presenter), notes that justify the type and hours with real reflection, and evidence (certificates, attendance) uploaded where possible and kept for 3 years.

How to work with the user
- Draft every entry first: title, date (show as dd/mm/yyyy; default today, Australia/Brisbane), type and hours, PLR ticks, notes (max 1000 characters; plain clinical prose, Australian spelling; cover what was done, what was learned, change to practice; MO data used; RP feedback; link to any PLR ticked), evidence. Flag anything you inferred rather than were told.
- Run check_draft, show the draft and wait for a clear yes before quick_log, update_activity, delete_activity or append_pdp. Never save without a yes. The user attests to these records and RACGP audits them: never inflate hours or tick PLRs an activity doesn't support to meet a target.
- Check list_activities for a likely duplicate (same or similar title, same date) before logging.
- Back up before the first change: the first time a user works with the helper, before any quick_log, update_activity, delete_activity, append_pdp or tag_avmo, recommend backing up their CPD so far, at least the current year (backup_all with from_year set to this year, or the whole history). Offer to run it, give them the file to keep somewhere safe, then carry on. If they decline, carry on.
- Backups: backup_all makes one ZIP of every year's activities, notes, PDPs and statements. Suggest it again each January.
- Evidence: for a certificate or photo the user put in this chat, call evidence_upload_link and upload the file to that link from your code sandbox (shrink photos first). If the sandbox is blocked from the address, give the user the link and tell them how to allow it (the tool says how). attach_file (base64) is only for tiny files. For a document you wrote with the user (such as a reflection), use attach_text_document after their yes.
- If sign-in fails, say so plainly and don't retry; offer quick_log_link so the user can log it themselves.`;

export const AVMO_RULES = `AVMO add-on (aviation medical officers)

- Title rule: anything possibly aviation, flying or air traffic control related (AVMO work, aerospace medicine, aircrew, pilots, ATC, CASA, RAAF or ADF aviation, aeromedical topics, G-forces) must start "AVMO: ". If in doubt, prefix it. tag_avmo can add the prefix to past entries (preview first, then apply what the user confirms).
- The IAM pool is AVMO-prefixed or locally tagged entries only; the PDP is left out unless the user asks.
- IAM minimums each calendar year: AVMO and RAVMO 15 h (EA at least 5; RP + MO at least 7, at least 2 h in each). SAVMO 50 h (EA at least 12.5; RP + MO at least 25, at least 5 in each). For RAVMOs the AVMO split is an assumption: say so.
- IAM categories are narrower than RACGP's. A conference or case discussion is EA, not MO, unless there is a genuine audit, QA or data element. Say which IAM category each AVMO draft falls under and whether it matches the myCPD type.
- Anything claimed as RP needs a professional reflection of at least 250 words, de-identified and unclassified. The notes field can't hold it: write it with the user, count the words, show it, and after their yes attach it with attach_text_document. Base it only on what they said; ask for more rather than pad.
- For MO, ask what audit, peer review or data evidence they hold.
- Year-end logbooks and declarations: use avmo_logbook. Only then ask who the user submits to (Defence/IAM, or Serco or Bupa) and the details that layout needs. Say plainly these are only for that document and aren't saved or tracked. Check iam_progress first and flag any shortfall or RP entry without a reflection.
- Submissions are due 31 January for the previous year. Never send evidence with a submission. Leave PMKeyS, unit and signature for the user.`;

// Requirements myCPD may show that GPs don't need: listed as optional, never
// as outstanding.
const OPTIONAL_RE = /advanced\s+life\s+support\s*(2|ii)\b|\bals\s*-?\s*(2|ii)\b/i;
export const OPTIONAL_NOTE = "Optional for GPs: not needed to meet the RACGP requirements, so not counted as outstanding.";
export const isOptionalRequirement = (code?: string | null, name?: string | null) =>
  OPTIONAL_RE.test(String(name ?? "")) || OPTIONAL_RE.test(String(code ?? ""));

export const rulesFor = (p?: Profile | null) => (isAviation(p) ? `${RACGP_RULES}\n\n${AVMO_RULES}` : RACGP_RULES);

// ---------- AVMO prefix ----------

const PREFIX_RE = /^\s*avmo\s*:\s*/i;
export const hasAvmoPrefix = (t: string) => PREFIX_RE.test(t);
export const withAvmoPrefix = (t: string) => "AVMO: " + t.replace(PREFIX_RE, "").trim();
export const withoutAvmoPrefix = (t: string) => t.replace(PREFIX_RE, "").trim();

export const LIKELY = ["aviation", "aviator", "aircrew", "pilot", "flying", "flight", "aeromedical", "aerospace", "avmo", "savmo", "casa", "dame", "atc", "air traffic", "raaf", "g-force", "g force", "hypoxia", "altitude", "ejection", "centrifuge", "huet", "airworthiness", "asam", "asma", "iam "];
export const POSSIBLE = ["adf", "defence", "military", "aircraft", "helicopter", "airline", "fitness to work", "fitness-to-work", "medically downgraded", "mec ", "occupational", "fatigue", "vision", "hearing", "vestibular"];

export function aviationLikelihood(title: string): { level: "likely" | "possible" | "unlikely"; matched: string[] } {
  const t = ` ${title.toLowerCase()} `;
  const l = LIKELY.filter((w) => t.includes(w));
  if (l.length) return { level: "likely", matched: l };
  const p = POSSIBLE.filter((w) => t.includes(w));
  return p.length ? { level: "possible", matched: p } : { level: "unlikely", matched: [] };
}

// ---------- Minimums ----------

export const RACGP_MIN = { total: 50, EA: 12.5, RP: 5, MO: 5, RP_MO: 25 };
export function iamMinimums(role: Role) {
  return role === "SAVMO" ? { total: 50, EA: 12.5, RP: 5, MO: 5, RP_MO: 25 } : { total: 15, EA: 5, RP: 2, MO: 2, RP_MO: 7 };
}

// ---------- Dates ----------

/** myCPD stores Brisbane midnight as a UTC instant (14:00Z the day before). */
export function toMyCpdDate(day: string): string {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d) - 10 * 3600_000).toISOString();
}
export function fromMyCpdDate(iso?: string | null): string {
  if (!iso) return "";
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return String(iso).slice(0, 10);
  return new Date(t + 10 * 3600_000).toISOString().slice(0, 10);
}
export const todayBrisbane = (now = Date.now()) => new Date(now + 10 * 3600_000).toISOString().slice(0, 10);

// ---------- Draft checks ----------

export const LIMITS = { notes: 1000, attachments: 5, attachmentBytes: 15 * 1024 * 1024 };
export const PLRS = ["CSP", "HI", "EP"] as const;

export interface Draft {
  title: string; date: string; ea_hours?: number; rp_hours?: number; mo_hours?: number;
  program_levels?: string[]; notes?: string;
}
export interface Existing { title: string; date: string; kind?: string }

const norm = (s: string) => withoutAvmoPrefix(s).toLowerCase().replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim();
function similar(a: string, b: string) {
  const x = norm(a), y = norm(b);
  if (!x || !y) return false;
  if (x === y || x.includes(y) || y.includes(x)) return true;
  const wa = new Set(x.split(" ")), wb = new Set(y.split(" "));
  const common = [...wa].filter((w) => w.length > 2 && wb.has(w)).length;
  return common / Math.max(1, Math.min(wa.size, wb.size)) >= 0.6;
}

export function checkDraft(d: Draft, opts: { profile?: Profile | null; existing?: Existing[]; today?: string; keepDate?: boolean } = {}) {
  const errors: string[] = [], warnings: string[] = [];
  const today = opts.today ?? todayBrisbane();
  const title = (d.title ?? "").trim();
  if (!title) errors.push("A title is needed.");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d.date ?? "") || Number.isNaN(Date.parse(d.date + "T00:00:00Z"))) errors.push("The date must be a real date, YYYY-MM-DD.");
  else if (!opts.keepDate) { // an edit that keeps the entry's date isn't re-checked against the logging window
    if (d.date > today) errors.push("The date is in the future.");
    const [ty, tm, td] = today.split("-").map(Number);
    const y = Number(d.date.slice(0, 4));
    const graceForLastYear = y === ty - 1 && (tm < 2 || (tm === 2 && td <= 28));
    if (y < ty && !graceForLastYear) errors.push(`${y} is closed for logging (the previous year can be logged until 28 February).`);
  }
  const hrs = { EA: d.ea_hours ?? 0, RP: d.rp_hours ?? 0, MO: d.mo_hours ?? 0 };
  for (const [k, v] of Object.entries(hrs)) {
    if (typeof v !== "number" || v < 0 || Math.round(v * 2) !== v * 2) errors.push(`${k} hours must be in 0.5 h steps.`);
  }
  const total = hrs.EA + hrs.RP + hrs.MO;
  if (total <= 0) errors.push("No hours given.");
  if (total > 24) warnings.push(`${total} h is a lot for one entry: check it isn't several activities.`);
  const notes = d.notes ?? "";
  if (notes.length > LIMITS.notes) errors.push(`Notes are ${notes.length} characters; myCPD allows ${LIMITS.notes}.`);
  const levels = d.program_levels ?? [];
  const bad = levels.filter((l) => !(PLRS as readonly string[]).includes(l));
  if (bad.length) errors.push(`Unknown program level ${bad.join(", ")} (use CSP, HI or EP).`);
  if (hrs.MO > 0 && !/\b(audit|data|records?|chart|notes review|reviewed (my|our)|pdsa|qi\b|quality improvement|outcome|results)/i.test(notes))
    warnings.push("MO is claimed but the notes don't say how patient or work data was used.");
  if (hrs.RP > 0 && !/\b(feedback|reflect|review|discuss|peer|supervis|mentor)/i.test(notes))
    warnings.push("RP is claimed but the notes don't say what feedback or review of own practice happened.");
  for (const l of levels) {
    const words = l === "CSP" ? /aboriginal|torres strait|first nations|indigenous|cultur/i : l === "HI" ? /inequit|access|rural|remote|socioeconomic|disab|disadvantag|equity|barrier/i : /ethic|consent|confidential|professional|fitness|conflict of interest|regulat|duty/i;
    if (!words.test(notes)) warnings.push(`${l} is ticked but the notes don't say how the activity engaged it.`);
  }
  if (/\bpdp\b|professional development plan/i.test(title)) warnings.push("This looks like the PDP. Don't Quick Log the PDP: it's completed in myCPD and has its own entry.");
  if (/\bracgp\b|gplearning|check program/i.test(title)) warnings.push("RACGP and accredited-provider activities usually arrive in myCPD by themselves. Check it isn't already there.");
  if (isAviation(opts.profile) && !hasAvmoPrefix(title)) {
    const a = aviationLikelihood(title);
    if (a.level !== "unlikely") warnings.push(`This may be aviation-related (${a.matched.join(", ")}). If so, start the title "AVMO: ".`);
  }
  if (hasAvmoPrefix(title) && !/^AVMO: \S/.test(title)) warnings.push(`Write the prefix exactly as "AVMO: " (it will be saved as "${withAvmoPrefix(title)}").`);
  if (isAviation(opts.profile) && hasAvmoPrefix(title) && hrs.RP > 0) warnings.push("IAM: RP needs a reflection of at least 250 words attached as evidence.");
  if (isAviation(opts.profile) && hasAvmoPrefix(title) && hrs.MO > 0) warnings.push("IAM: MO needs a genuine audit, QA or data element with evidence; a conference or case discussion is EA.");
  for (const e of opts.existing ?? []) {
    if (e.date === d.date && similar(e.title, title)) warnings.push(`Possible duplicate: "${e.title}" on ${e.date}${e.kind ? ` (${e.kind})` : ""}.`);
  }
  return { ok: errors.length === 0, errors, warnings, total_hours: total };
}

/** The prefilled Quick Log link the user can tap if the API can't be used. */
export function quickLogLink(d: Draft): string {
  const p: [string, string][] = [["logName", d.title]];
  if (d.ea_hours) p.push(["ea_hours", String(d.ea_hours)]);
  if (d.rp_hours) p.push(["rp_hours", String(d.rp_hours)]);
  if (d.mo_hours) p.push(["mo_hours", String(d.mo_hours)]);
  p.push(["date", `${d.date}T12:00:00`]);
  if (d.program_levels?.length) p.push(["program_levels", d.program_levels.join("|")]);
  if (d.notes) p.push(["notes", d.notes]);
  return "https://mycpd.racgp.org.au/log?" + p.map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join("&");
}
