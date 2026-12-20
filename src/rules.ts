// Rules: RACGP rules for everyone, plus a short AVMO add-on for aviation
// medical officers. Hard limits and arithmetic live here as small pure
// functions; judgement calls (type split, PLR fit, wording) are left to Claude,
// guided by RULES_TEXT. Checked against RACGP CPD guidance on 29 Oct 2026.

// Bump this (date) whenever rule wording changes: copies already running pick up
// the new wording from rules.json on main within 6 hours, no redeploy needed.
export const RULES_VERSION = "2026.12.20";

// The only thing kept about the user: their role. MO = medical officer with no
// aviation credential. Name and employer are asked only when making year-end
// reports and are never stored.
export type Role = "MO" | "AVMO" | "SAVMO" | "RAVMO";
/** ACAsM (Australasian College of Aerospace Medicine) standing. Optional add-on. */
export type AcasmStatus = "none" | "registrar" | "associate" | "fellow";
export const ACASM_STATUSES: AcasmStatus[] = ["none", "registrar", "associate", "fellow"];
export interface Profile { role: Role; acasm?: AcasmStatus }
export const inAcasm = (p?: { acasm?: string } | null) => !!p?.acasm && p.acasm !== "none";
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
- Finding CPD in email: offer, when the user wants to catch up or before a year-end submission, to search their email for CPD they may not have logged, if a mail connector (Gmail, Outlook or similar) is available in this chat. Search the period asked (default this CPD year) for certificates of attendance or completion, registration and booking confirmations, webinar and conference joining links or recordings, course results, invoices for courses, CPD statements from providers, journal club and meeting invitations, and peer review or audit requests; for AVMOs also IAM, CASA DAME, ASAM, ACAsM, RAAF or ADF aviation items. Read-only: never send, move, label or delete mail. List what you found (date, sender, what it shows, likely type and hours) and check list_activities so nothing already logged, or arriving from a provider, is offered again. Then draft entries one at a time in the usual way; a certificate attached to an email can become the entry's evidence after the user says yes. Don't keep or repeat unrelated email content, and leave out anything personal or clinical that isn't needed for the entry. If no mail connector is available, say so in one line and offer to work from what the user pastes or uploads.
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

export const ACASM_RULES = `ACAsM add-on (Australasian College of Aerospace Medicine fellowship and CPD)

Sources: ACAsM CPD Participation Policy 2023, CPD Program activity list (20240920), Training Curriculum (2014) and the Alternative Academic and Accelerated Training Pathways Policy (EC-4, October 2025), read from acasm.org.au in December 2026. ACAsM's CPD program is not accredited by AHPRA or MCNZ: the user still needs RACGP (or another CPD home) for registration. The aim is one set of myCPD entries that serves both.

CPD each calendar year
- Fellows (and SAVMOs on ACAsM's table): 50 h. EA at least 12.5; RP + MO at least 25 with at least 5 in each; rest any type. Associate Fellows (and AVMOs, CAVMOs): 25 h. EA at least 6.25; RP + MO at least 12.5 with at least 2.5 in each. Registrars: ACAsM wants them in the CPD program early; the helper uses the Associate minimums for them as a working target and says so.
- At least 50% of hours must be specialty specific (aerospace medicine or aeromedical retrieval). The helper counts AVMO-prefixed or tagged entries as specialty specific, so the AVMO title rule matters here too.
- Mandatory: an annual professional development plan (1 h RP max on the activity list), and a self-evaluation at year end reflecting on last year's plan. NZ Fellows also need a record of the annual structured conversation.
- Lodge online in the ACAsM member portal (acasm.org.au, CPD, Log your CPD, Submit Activity) by 31 March for the previous year. The portal takes one activity at a time with these fields: Category (Endorsed or Independent; in December 2026 only Endorsed offered activity codes), Activity Code (one of ACASM_CODES below), Date, Activity Name, EA, MO and RP hours, up to 3 attachments, and Notes. CPD cycles are named by year and group (for example "2026 Associate Fellows"); the Activity Log can be exported as PDF or Excel. The helper can't post to the portal: acasm_summary gives the user a list in the same field order to key in.
- ACASM_CODES (the portal's Activity Code list): Attend Aerospace Medicine Conference; Aerospace Medicine Course; Lecture/Seminar/Presentation/Workshop; Small group learning; Webinar/Podcast; Grand rounds; Postgraduate Qualification; Meeting Attendance; Scientific presentation; Exam preparation/participation; Research grant application; Clinical research project; Committee/Board Activities; Professional Reading; Policy/Advocacy/Governance Activities; Report Writing; Development of Clinical Guidelines; Chair/Panellist/Convenor/Presenter; Accreditation Surveyor Training; CPD Activity/Resources Development; Educational Visit; Culturally Safe Practice (MANDATORY); Professional Practice (MANDATORY); Addressing Health Inequity (MANDATORY); Ethical Practice (MANDATORY); Journal Club; Educator/Facilitator; Editor/Subeditor/Reviewer; Professional Performance (Professionalism); Examiner; Mentor; Peer Review; Office/Medical Record Review; Site Accreditation; Research Supervisor/Investigator; Policy and Procedures Development and Review; Quality Improvements Activities; Publications on Aerospace Medicine; Medical Expert Witness; DAME Practice Audit and Accreditation; CASA Analysis and Report Preparation; Other Activities; CPD Plan. Use CPD Plan for the PDP. The four MANDATORY codes mirror RACGP's PLRs: an entry ticked CSP, HI or EP in myCPD usually maps to Culturally Safe Practice, Addressing Health Inequity or Ethical Practice; when one activity fits both a topic code and a MANDATORY code, ask which the user wants.
- Lodging deadline: 31 March for the previous year. After 30 April the return is non-compliant and needs documentary evidence. 5% are audited at random; audit asks only for evidence of the aerospace-relevant claims; 4 weeks to respond. Keep records 3 years.
- Category names: ACAsM's activity list calls EA Category 1, RP Category 2 and MO Category 3 (the policy text numbers them the NZ way: RP 1, MO 2, EA 3). Always say EA, RP or MO to avoid confusion.
- Per-activity caps from the activity list (say which item each aviation draft falls under, and warn when a claim exceeds its cap): aerospace conference or course (ICASM, AsMA, HSOC, MOFE, AASAIC, ASO course, Humans in Space) EA up to 12.5 h per meeting (ASAM and AMSNZ annual conferences are excluded from that item); UWMO, RWAME, FWAME EA max 5 h; ADF EMST, PHEC EA max 2.5 h; journal club or RSAVMO meeting EA max 10 h a year; IAM SAVMO meeting EA max 10 h a year; preparing teaching or a paper EA max 10 h a year; lecture to health professionals on an aviation course EA max 10 h per lecture incl. prep; brief to a squadron or non-doctor staff EA max 1 h each; peer-reviewed paper or original conference paper or poster EA max 12.5 h; review a bound volume EA max 5 h; grant review EA 1 h each; committee member (ADF AvMed Working Group, ACAsM, ASAM) EA max 12.5 h a year; reading journals or accident reports EA max 5 h a year; CASA DAME webinars and IAM AVMO CPD webinars EA 1 h each, max 10 h a year each. RP: PDP max 1 h; professional reflection reviewed by an SSAMA or RSAVMO max 5 h a year; 360 review or reviewing other Fellows max 2 h each, 10 h a year; ASEM You're the Flight Surgeon max 1 h each, 5 h a year; peer review of a paper 1 h each; employer appraisal 2.5 h a year; ethics committee max 2.5 h; supervising or assessing a mini-CEX or CbD 1 h each; ACAsM supervisor 20 h per trainee, max 40 h a year; ACAsM or AVMO OSCE examiner max 10 h per exam; reflection on a journal club or SAVMO meeting 1 h each, max 10 h a year; reflection on feedback on your own paper or talk 1 h each, max 5 h a year; reflection on an audited risk assessment, CAMECR or file audit 1 h each, max 20 h a year. Any EA activity can also earn 1 h RP for a written reflection, logged as its own entry. EA + RP combined: site visit (aircraft, HUET, post mortem, maintenance, simulator, ATC) max 2.5 h total; flight in an ADF aircraft, accident scene or centrifuge max 5 h; aviation safety report or complex PM220-1 max 5 h; undergoing a mini-CEX or CbD max 1 h. MO: audit (risk assessment reviewed by an RSAVMO or SSAMA, CAMECR reviewed by IAM Clinical, clinical file audit) max 2.5 h each, 20 h a year; QA initiative reviewed by a Fellow max 1 h; QI committee max 1 h. EA + RP + MO: relevant postgraduate study (including the 4-week IAM AVMO course); developing or critically reviewing a policy (EA max 5 h a year, RP 1 h and MO 1 h per policy).
- In myCPD one entry carries one set of EA/RP/MO hours. If an activity attracts separate RP or MO hours under ACAsM (for example a reflection on a journal club), log the reflection as its own entry so both colleges can see it.

Fellowship (for RAVMOs and other registrars)
- Standard route: at least 5 years primary care (or 3 years specialty training), a postgraduate Diploma or Masters in aviation medicine (or the Alternative Academic Pathway), then about 4 years full-time-equivalent supervised aerospace medicine (part-time at least 15 h a week, pro rata). Assessments: three written reports of 2000 to 3000 words (one aeromedical case report, one literature review or EBM report, one more of either); a research project of 3000 to 5000 words with a conference presentation and a peer-reviewed publication; each year at least two mini-CEX and two case-based discussions rated satisfactory (one of each by a Fellow other than the supervisor) and one critical appraisal of 500 to 1000 words; 6-monthly supervisor reports with a certified log book (first 100 routine aircrew medicals, then challenging cases, worksite visits, cockpit checks, presentations, reports written); a Proposed Training Plan each year by 31 January; and an exit OSCE. Assessments are submitted in ACAsM's Moodle.
- Accelerated Training Pathway (EC-4): registrars who completed ADF RAVMO training (or the AMTP) are taken to meet the Alternative Academic Pathway in every domain except space medicine, and can complete training time in 3 years. They still need documented ACAsM (or AFOEM) formative assessments, and a space medicine item (ASAM Humans in Space, Durham, ESA space physician course, UTMB, or space-agency flight surgeon work). Apply in writing to the Education Committee with cover letters from registrar and supervisor and the Annex B form.
- Direct application for Fellowship or Associate Fellowship (no training program): registration evidence, CV, a letter showing how you meet the core competencies, two references, a consent form, and a summary of the last 3 years of CPD with emphasis on aerospace medicine on ACAsM's CPD template. Uploads must each be under 500 KB.
- Many of these training items are also CPD: a supervisor or assessor logs RP; a trainee who undergoes a mini-CEX or CbD logs EA/RP; a published paper or conference talk is EA plus RP for the reflection. Suggest logging them as they happen, AVMO-prefixed.

How to work with the user
- acasm_progress shows the year against ACAsM minimums, the 50% specialty-specific test, PDP status and the lodging deadline. acasm_summary makes the list to key into the portal (annual) or a summary to attach to a Fellowship application (the last 3 years). Before making it, propose an Activity Code for each entry (codes, by key) and show the mapping for the user to confirm. Ask what the user wants before making either; nothing personal is saved.
- These are ACAsM's published rules as read in December 2026: if the user's portal or the College says otherwise, follow the College.`;

export function acasmMinimums(status?: AcasmStatus | null) {
  return status === "fellow" ? { total: 50, EA: 12.5, RP: 5, MO: 5, RP_MO: 25, specialty_share: 0.5 } : { total: 25, EA: 6.25, RP: 2.5, MO: 2.5, RP_MO: 12.5, specialty_share: 0.5 };
}

export interface RuleTexts { version: string; racgp: string; avmo: string; acasm: string }
export const BUILT_IN_RULES: RuleTexts = { version: RULES_VERSION, racgp: RACGP_RULES, avmo: AVMO_RULES, acasm: ACASM_RULES };

export const rulesFor = (p?: Profile | null, t: RuleTexts = BUILT_IN_RULES) =>
  [t.racgp, ...(isAviation(p) ? [t.avmo] : []), ...(inAcasm(p) ? [t.acasm] : [])].join("\n\n");

/** A rules.json published on GitHub is used in place of the built-in text only
 * when it was made for the same major.minor helper version (patch releases are
 * rule wording; a new minor can name tools this copy doesn't have yet) and is
 * newer than what's built in. */
export function pickRules(remote: any, helperVersion: string): RuleTexts {
  const mm = (v: string) => String(v ?? "").split(".").slice(0, 2).join(".");
  const ok = remote && typeof remote.racgp === "string" && typeof remote.avmo === "string" && typeof remote.acasm === "string"
    && typeof remote.version === "string" && mm(remote.helper) === mm(helperVersion) && remote.version > RULES_VERSION;
  return ok ? { version: remote.version, racgp: remote.racgp, avmo: remote.avmo, acasm: remote.acasm } : BUILT_IN_RULES;
}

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
