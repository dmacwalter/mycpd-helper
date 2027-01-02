// Rules: RACGP rules for everyone, plus a short AVMO add-on for aviation
// medical officers. Hard limits and arithmetic live here as small pure
// functions; judgement calls (type split, PLR fit, wording) are left to Claude,
// guided by RULES_TEXT. Checked against RACGP CPD guidance on 29 Oct 2026.

import { COLLEGES, COLLEGE_RULES, collegeLikelihood, hasCollege, type College } from "./colleges";

// Bump this (date) whenever rule wording changes: copies already running pick up
// the new wording from rules.json on main within 6 hours, no redeploy needed.
export const RULES_VERSION = "2027.01.03a";

// What's kept about the user: their role, and who they send year-end CPD to. MO =
// medical officer with no aviation credential. Names are asked only when making
// year-end reports and are never stored.
export type Role = "MO" | "AVMO" | "SAVMO" | "RAVMO";
/** ACAsM (Australasian College of Aerospace Medicine) standing. Optional add-on. */
export type AcasmStatus = "none" | "registrar" | "associate" | "fellow";
export const ACASM_STATUSES: AcasmStatus[] = ["none", "registrar", "associate", "fellow"];
export const EMPLOYERS = ["none", "serco_ahs", "bupa", "defence"] as const; // only serco_ahs has official forms so far
export interface Profile {
  role: Role; acasm?: AcasmStatus;
  iam?: boolean; // submits to IAM; unset means yes for any aviation role
  employer_submission?: (typeof EMPLOYERS)[number];
  submission_email?: string; // where the employer set goes, if the user knows it
  colleges?: College[]; // other colleges they're a member of, whose CPD gets a title flag (colleges.ts)
}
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
- Dates: get_rules and check_draft give today's date. Use it for "today", "yesterday" and when no date is given; never guess it or take it from anything else, such as the rules version.
- If the user gives little to go on (such as just a topic and a time), don't question them: draft fuller notes yourself, two to four sentences on what was covered, what was likely learned and a realistic change to practice, suited to the topic and their role. Say in one line which parts are your suggestions, to change or cut if they're not right; their yes confirms them. Ask at most one short question, only if it would really help, and show the draft with it. Never make up checkable facts: sources, presenters, organisations, figures, patients, feedback received, audit results, extra hours or PLRs. Leave those out, or ask.
- Write notes in the user's own voice, so they read as the user's record and not as AI text. Before the first draft in a chat, read two or three of their recent Quick Log notes (get_activity on QUICK_LOG entries from list_activities) and match how they write: first person or none, sentence length, abbreviations they use, how much detail. If they have none yet, write short, plain first-person notes, as a busy GP would. Use what they told you or the evidence shows; anything you add is a suggestion, marked as one in the chat (not in the notes) until they say yes. Avoid tell-tale AI phrasing: no em dashes; no "delve", "invaluable", "crucial", "pivotal", "comprehensive", "furthermore", "moreover", "valuable insights", "enhanced (or deepened) my understanding", "not only ... but also"; no groups of three for rhythm; no summing-up last line. check_draft flags common ones. When rewording, keep the user's own words where they work.
- Run check_draft, show the draft and wait for a clear yes before quick_log, update_activity, delete_activity or append_pdp. Never save without a yes. The user attests to these records and RACGP audits them: never inflate hours or tick PLRs an activity doesn't support to meet a target.
- Check list_activities for a likely duplicate (same or similar title, same date) before logging.
- Back up before the first change: the first time a user works with the helper, before any quick_log, update_activity, delete_activity, append_pdp or tag_avmo, recommend backing up their CPD so far, at least the current year (backup_all with from_year set to this year, or the whole history). Offer to run it, give them the file to keep somewhere safe, then carry on. If they decline, carry on.
- Finding CPD in email: offer, when the user wants to catch up or before a year-end submission, to search their email for CPD they may not have logged, if a mail connector (Gmail, Outlook or similar) is available in this chat. Search the period asked (default this CPD year) for certificates of attendance or completion, registration and booking confirmations, webinar and conference joining links or recordings, course results, invoices for courses, CPD statements from providers, journal club and meeting invitations, and peer review or audit requests; for AVMOs also IAM, CASA DAME, ASAM, ACAsM, RAAF or ADF aviation items. Read-only: never send, move, label or delete mail. List what you found (date, sender, what it shows, likely type and hours) and check list_activities so nothing already logged, or arriving from a provider, is offered again. Then draft entries one at a time in the usual way; a certificate attached to an email can become the entry's evidence after the user says yes. Don't keep or repeat unrelated email content, and leave out anything personal or clinical that isn't needed for the entry. Call email_search_hints first for senders worth searching and mail to skip. An invitation, booking or joining link shows the activity was planned, not that it happened: ask the user, and only count a certificate, a thank-you-for-attending email or a recording as evidence. If no mail connector is available, say so in one line and offer to work from what the user pastes or uploads.
- Backups: backup_all makes one ZIP of every year's activities, notes, PDPs and statements. Suggest it again each January.
- Evidence the user put in the chat: call evidence_upload_link and upload the file to it from your code sandbox (shrink photos first); if the sandbox is blocked, give the user the link (the tool says how to allow it). attach_file (base64) only for tiny files. Documents written with the user (such as a reflection): attach_text_document after their yes.
- If sign-in fails, say so plainly and don't retry; offer quick_log_link so the user can log it themselves.`;

export const AVMO_RULES = `AVMO add-on (aviation medical officers)

- Title rule: anything possibly aviation, flying or air traffic control related (AVMO work, aerospace medicine, aircrew, pilots, ATC, CASA, RAAF or ADF aviation, aeromedical topics, G-forces) must start "AVMO: ". If in doubt, prefix it. tag_avmo can add the prefix to past entries (preview first, then apply what the user confirms).
- The IAM pool is AVMO-prefixed or locally tagged entries only; the PDP is left out unless the user asks.
- IAM minimums each calendar year: AVMO and RAVMO 15 h (EA at least 5; RP + MO at least 7, at least 2 h in each). SAVMO 50 h (EA at least 12.5; RP + MO at least 25, at least 5 in each). For RAVMOs the AVMO split is an assumption: say so.
- Which requirements must be met: RACGP's CPD is required for registration (Medical Board of Australia CPD registration standard), and so is CASA's for DAMEs who want their designation renewed. IAM, Serco/Bupa and ACAsM requirements sit under RACGP's: employer, credentialing or college expectations, not registration requirements. Flag gaps in them as advisory, not as failures.
- IAM categories are narrower than RACGP's. A conference or case discussion is EA, not MO, unless there is a genuine audit, QA or data element. MO from a recognised provider's structured audit (ASAM, ACAsM, CASA) is accepted by IAM. Say which IAM category each AVMO draft falls under and whether it matches the myCPD type.
- Anything claimed as RP needs a written professional reflection attached as evidence, de-identified and unclassified. IAM's 250 words is a guide, not a rule (Duncan, Dec 2026): a short, specific reflection (what prompted it, what was learned, what will change) is better than a padded one; only a few-word reflection is too thin (under about 100 words, say so). The notes field can't hold it: write it with the user, show it, and after their yes attach it with attach_text_document. Base it only on what they said; ask for more rather than pad.
- For MO, ask what audit, peer review or data evidence they hold.
- DAMEs: casa_progress shows what since the last designation renewal would count at CASA re-appointment, and the likely period.
- Year-end (due 31 January for the previous year): year_end_forms makes the official sets the profile points to; avmo_logbook makes one set. Their reply carries the year-end checklist: follow it. Names are printed only, never saved; never send evidence with a submission.`;

/** Sent with avmo_logbook / year_end_forms replies rather than in every chat's rules. */
export const YEAR_END_GUIDE = `Year-end checklist: the official sets the profile points to (IAM and/or Serco AHS) are always separate files; the helper's own layout (generic) only when the user asks or there's no official template. Ask only for what the form prints (name; for IAM family name, given names, rank or title); PMKeyS, unit and signature are normally left for the user. Say plainly it is printed only, never saved. Check iam_progress first: flag any shortfall (advisory: IAM and Serco sit under RACGP), go through each IAM flag with the user (confirm or dismiss), and list RP entries without a reflection. Show the files and the checks (minimums and their source, template notes) before the user signs. Never send evidence with a submission.`;

// Requirements myCPD may show that GPs don't need: listed as optional, never
// as outstanding.
const OPTIONAL_RE = /advanced\s+life\s+support\s*(2|ii)\b|\bals\s*-?\s*(2|ii)\b/i;
export const OPTIONAL_NOTE = "Optional for GPs: not needed to meet the RACGP requirements, so not counted as outstanding.";
export const isOptionalRequirement = (code?: string | null, name?: string | null) =>
  OPTIONAL_RE.test(String(name ?? "")) || OPTIONAL_RE.test(String(code ?? ""));

export const ACASM_RULES = `ACAsM add-on (Australasian College of Aerospace Medicine; RAVMOs in training and SAVMOs, who are Fellows)

ACAsM's CPD program isn't accredited by AHPRA: RACGP stays the CPD home, and one set of myCPD entries serves both.
- Each calendar year: Fellows 50 h (EA 12.5+; RP + MO 25+, at least 5 each). Associate Fellows 25 h (EA 6.25+; RP + MO 12.5+, at least 2.5 each). Registrars: Fellow figures, an assumption, as ACAsM's policy gives none for them (say so). At least 50% of hours aerospace-specific: AVMO-prefixed or tagged entries count, so the AVMO title rule matters. Annual PDP (RP max 1 h) and a year-end self-evaluation.
- ACAsM's activity list caps hours per activity type (e.g. journal club EA max 10 h a year; reflection on an EA activity 1 h RP as its own entry). Before mapping aviation drafts or making acasm_summary, read acasm_reference (caps, codes; training only for registrars).
- Lodge in the ACAsM portal (CPD, Log your CPD, Submit Activity), one activity at a time: Category, Activity Code, Date, Activity Name, EA, MO, RP, up to 3 attachments, Notes. Due 31 March for the previous year; non-compliant after 30 April. 5% random audit of aerospace claims. The helper can't post there: acasm_summary gives a list in that field order to key in.
- ACAsM numbers EA 1, RP 2, MO 3 (its policy uses the NZ order). Always say EA, RP or MO.
- acasm_progress: the year against these minimums. acasm_summary: portal list (annual) or last 3 years for a Fellowship application; propose an Activity Code per entry and get the user's OK first. Nothing personal is saved.
- Registrars: acasm_logbook fills ACAsM's Excel log book from myCPD; acasm_form fills the registrar's parts of the College's PDF forms. Read acasm_reference training before drafting a registrar's entry or using either. If the College says otherwise, follow the College.`;

export const ACASM_REFERENCE = {
  caps: `ACAsM activity list (20240920) caps. Say which item each aviation draft falls under, and warn when a claim exceeds its cap. aerospace conference or course (ICASM, AsMA, HSOC, MOFE, AASAIC, ASO course, Humans in Space) EA up to 12.5 h per meeting (ASAM and AMSNZ annual conferences are excluded from that item); UWMO, RWAME, FWAME EA max 5 h; ADF EMST, PHEC EA max 2.5 h; journal club or RSAVMO meeting EA max 10 h a year; IAM SAVMO meeting EA max 10 h a year; preparing teaching or a paper EA max 10 h a year; lecture to health professionals on an aviation course EA max 10 h per lecture incl. prep; brief to a squadron or non-doctor staff EA max 1 h each; peer-reviewed paper or original conference paper or poster EA max 12.5 h; review a bound volume EA max 5 h; grant review EA 1 h each; committee member (ADF AvMed Working Group, ACAsM, ASAM) EA max 12.5 h a year; reading journals or accident reports EA max 5 h a year; CASA DAME webinars and IAM AVMO CPD webinars EA 1 h each, max 10 h a year each. RP: PDP max 1 h; professional reflection reviewed by an SSAMA or RSAVMO max 5 h a year; 360 review or reviewing other Fellows max 2 h each, 10 h a year; ASEM You're the Flight Surgeon max 1 h each, 5 h a year; peer review of a paper 1 h each; employer appraisal 2.5 h a year; ethics committee max 2.5 h; supervising or assessing a mini-CEX or CbD 1 h each; ACAsM supervisor 20 h per trainee, max 40 h a year; ACAsM or AVMO OSCE examiner max 10 h per exam; reflection on a journal club or SAVMO meeting 1 h each, max 10 h a year; reflection on feedback on your own paper or talk 1 h each, max 5 h a year; reflection on an audited risk assessment, CAMECR or file audit 1 h each, max 20 h a year. Any EA activity can also earn 1 h RP for a written reflection, logged as its own entry. EA + RP combined: site visit (aircraft, HUET, post mortem, maintenance, simulator, ATC) max 2.5 h total; flight in an ADF aircraft, accident scene or centrifuge max 5 h; aviation safety report or complex PM220-1 max 5 h; undergoing a mini-CEX or CbD max 1 h. MO: audit (risk assessment reviewed by an RSAVMO or SSAMA, CAMECR reviewed by IAM Clinical, clinical file audit) max 2.5 h each, 20 h a year; QA initiative reviewed by a Fellow max 1 h; QI committee max 1 h. EA + RP + MO: relevant postgraduate study (including the 4-week IAM AVMO course); developing or critically reviewing a policy (EA max 5 h a year, RP 1 h and MO 1 h per policy). In myCPD one entry carries one set of EA/RP/MO hours: log a separately claimable reflection as its own entry.`,
  codes: `Activity Codes in the ACAsM portal (Submit Activity): Attend Aerospace Medicine Conference; Aerospace Medicine Course; Lecture/Seminar/Presentation/Workshop; Small group learning; Webinar/Podcast; Grand rounds; Postgraduate Qualification; Meeting Attendance; Scientific presentation; Exam preparation/participation; Research grant application; Clinical research project; Committee/Board Activities; Professional Reading; Policy/Advocacy/Governance Activities; Report Writing; Development of Clinical Guidelines; Chair/Panellist/Convenor/Presenter; Accreditation Surveyor Training; CPD Activity/Resources Development; Educational Visit; Culturally Safe Practice (MANDATORY); Professional Practice (MANDATORY); Addressing Health Inequity (MANDATORY); Ethical Practice (MANDATORY); Journal Club; Educator/Facilitator; Editor/Subeditor/Reviewer; Professional Performance (Professionalism); Examiner; Mentor; Peer Review; Office/Medical Record Review; Site Accreditation; Research Supervisor/Investigator; Policy and Procedures Development and Review; Quality Improvements Activities; Publications on Aerospace Medicine; Medical Expert Witness; DAME Practice Audit and Accreditation; CASA Analysis and Report Preparation; Other Activities; CPD Plan. Use CPD Plan for the PDP. The four MANDATORY codes mirror RACGP's PLRs: an entry ticked CSP, HI or EP in myCPD usually maps to Culturally Safe Practice, Addressing Health Inequity or Ethical Practice; when one activity fits both a topic code and a MANDATORY code, ask which the user wants.`,
  training: `Sources: ACAsM Training Handbook V2 (members only), Training Curriculum (2014, the one on ACAsM's website), its registrar information page with the forms and 2014 mini-CEX and case-based discussion policies it links to, and EC-4 Alternative Academic and Accelerated Training Pathways Policy (October 2025); checked December 2026.
- Entry: at least 5 years primary care (or 3 years specialty training), at least 2 years full-time-equivalent aerospace medicine, and a postgraduate Diploma or Masters in aviation medicine (or the Alternative Academic Pathway). The curriculum's text asks for that qualification before entry, but its schedule and completion list let it be finished during training: check with the College.
- Standard route: about 4 years full-time-equivalent supervised aerospace medicine (part-time at least 15 h a week, pro rata; EC-4 counts 20 h a week as full-time). Assessments: three written reports of 2000 to 3000 words (one aeromedical case report, one literature review or EBM report, one more of either); a research project of 3000 to 5000 words with a conference presentation and a peer-reviewed publication; each year at least two mini-CEX and two case-based discussions rated satisfactory (one of each by a Fellow other than the supervisor) and at least one critical appraisal every semester; 6-monthly supervisor reports with a certified log book (first 100 routine aircrew medicals, then challenging cases, worksite visits, cockpit checks, presentations, reports written); a Proposed Training Plan each year by 31 January; and an exit OSCE. Assessments are submitted in ACAsM's Moodle.
- Yearly rhythm (curriculum schedule, two terms a year): first term, training plan and learning needs analysis; second term, professional reflections; every term, supervisor report, certified log book, mini-CEX, case-based discussion and critical appraisal. The current Training Handbook (V2) settles two things the older curriculum left open: at least one critical appraisal each semester, in a format agreed with the supervisor (a written report of 500 to 1000 words, a discussion, a presentation or leading a journal club), and a learning needs analysis for every six-month term. The learning needs analysis and reflections are discussed with the supervisor; the current forms also have a College sign-off, so check Moodle for what to upload and when it is due. The log book goes to the College only if asked for. About 30 to 60 minutes a week discussing a clinical topic with a senior colleague is expected.
- Mini-CEX and case-based discussions: one of each in every six months, not both at year end. The registrar arranges them. Part-timers do the same number a year as full-timers; an interrupted year is pro rata. Missing them delays progress. Every written assignment needs the College's signed cover sheet.
- The supervisor and each training site need ACAsM's approval before the term starts.
- Eight domains to cover: 1 environmental physiology in flight; 2 hazards of the aerospace environment; 3 aerospace medicine regulation; 4 critical appraisal of information; 5 clinical aerospace medicine; 6 safety and accidents; 7 special interest areas (space, aeromedical evacuation, unmanned and unpowered aircraft, parachuting, military, ultralight, commercial); 8 professional qualities. When asked what to do next, look for domains the logged entries don't touch.
- Prior learning: a registrar can apply to the Education Committee for advanced standing (Recognition of Current Competence, or of Prior Learning), which can shorten training (normally by up to 36 of the 48 months) or waive some assessments, such as for work already published. It never waives the entry requirements or the final exam.
- CPD: the curriculum wants registrars in the College's CPD program early in training, but gives no yearly hours. ACAsM's registrar page lists the CPD Participation Policy among its training policies, but that policy has no registrar figure either.
- Accelerated Training Pathway (EC-4): registrars who completed ADF RAVMO training (or the AMTP) are taken to meet the Alternative Academic Pathway in every domain except space medicine, and can complete training time in 3 years. They still need documented ACAsM (or AFOEM) formative assessments, and a space medicine item (ASAM Humans in Space, Durham, ESA space physician course, UTMB, or space-agency flight surgeon work). Apply in writing to the Education Committee with cover letters from registrar and supervisor and the Annex B form.
- Direct application for Fellowship or Associate Fellowship (no training program): registration evidence, CV, a letter showing how you meet the core competencies, two references, a consent form, and a summary of the last 3 years of CPD with emphasis on aerospace medicine on ACAsM's CPD template. Uploads must each be under 500 KB.
- Many of these training items are also CPD: a supervisor or assessor logs RP; a trainee who undergoes a mini-CEX or CbD logs EA/RP; a published paper or conference talk is EA plus RP for the reflection. Suggest logging them as they happen, AVMO-prefixed.
- myCPD is the one store for training records: log each activity once, with its hours only where they are genuine CPD, and attach its supporting documents (signed assessment forms, certificates, reflections) to that entry. An assessment form isn't CPD by itself and a logged entry isn't a pass: the assessor's signed form is. Never write ratings, assessor's comments or signatures.
- Log book: ACAsM's Excel workbook. So the year-end extract needs no retyping, end the entry's notes with one line saying where it goes, for example "ACAsM log: course; organisation: ASAM; location: Brisbane". Kinds and their fields: course (event, organisation, location, notes); presentation (title, organisation, event, location, notes); site visit (activity, location, supervisor, notes); clinical scenario (scenario, outcome, domains, by number); mini-CEX, case-based discussion, critical appraisal, case report, literature review, EBM report or research project (details, assessor, role, documentation). The entry's title, notes and attachment names fill in what the line leaves out. Use only what the user said, and leave the rest blank. "ACAsM log: none" means it doesn't belong in the log; an entry that goes on two sheets gets two lines. The line counts towards the 1000 characters.
- Extracting it: acasm_logbook preview, go through unsorted entries and blanks with the user, offer to save agreed lines to myCPD (update_activity append_notes, after their yes), then make, which gives a page. The registrar keeps one running log book on their own device and picks it there each time.
- Forms: acasm_form covers the training plan, learning needs, reflection, mini-CEX, case-based discussion, critical appraisal and supervisor report. Preview first: it lists what the registrar writes and how much fits. Draft from the entry and what the registrar tells you, one field at a time, de-identified; never invent what happened or was learned, and never draft ratings, assessors' or supervisors' comments, or signatures. Then make gives a page that fills a blank or their part-filled copy. The learning needs form has six rows: use a second form for more. Once signed, the form is attached to the myCPD entry, so myCPD stays the one store.
- Privacy: nothing in myCPD or this chat may identify a patient or applicant: no names, aviation reference numbers, dates of birth or identifiable Defence details. Describe cases de-identified. The registrar types pilot medicals straight into the log book on their own device, never here.`,
};

/** Shown wherever a registrar sees the figures. */
export const ACASM_REGISTRAR_NOTE = "Registrars use the Fellow minimums (50 h) as an assumption: ACAsM's CPD policy covers Fellows and Associate Fellows and gives no registrar figure. Check with the College.";
export function acasmMinimums(status?: AcasmStatus | null) {
  return status === "fellow" || status === "registrar" ? { total: 50, EA: 12.5, RP: 5, MO: 5, RP_MO: 25, specialty_share: 0.5 } : { total: 25, EA: 6.25, RP: 2.5, MO: 2.5, RP_MO: 12.5, specialty_share: 0.5 };
}

export interface RuleTexts { version: string; racgp: string; avmo: string; acasm: string; colleges?: string; acasm_reference: typeof ACASM_REFERENCE }
export const BUILT_IN_RULES: RuleTexts = { version: RULES_VERSION, racgp: RACGP_RULES, avmo: AVMO_RULES, acasm: ACASM_RULES, colleges: COLLEGE_RULES, acasm_reference: ACASM_REFERENCE };

export const rulesFor = (p?: Profile | null, t: RuleTexts = BUILT_IN_RULES) =>
  [t.racgp, ...(isAviation(p) ? [t.avmo] : []), ...(inAcasm(p) ? [t.acasm] : []), ...(p?.colleges?.length ? [t.colleges ?? COLLEGE_RULES] : [])].join("\n\n");

/** A rules.json published on GitHub is used in place of the built-in text only
 * when it was made for the same major.minor helper version (patch releases are
 * rule wording; a new minor can name tools this copy doesn't have yet) and is
 * newer than what's built in. */
export function pickRules(remote: any, helperVersion: string): RuleTexts {
  const mm = (v: string) => String(v ?? "").split(".").slice(0, 2).join(".");
  const ok = remote && typeof remote.racgp === "string" && typeof remote.avmo === "string" && typeof remote.acasm === "string"
    && typeof remote.acasm_reference?.caps === "string" && typeof remote.acasm_reference?.codes === "string" && typeof remote.acasm_reference?.training === "string"
    && typeof remote.version === "string" && mm(remote.helper) === mm(helperVersion) && remote.version > RULES_VERSION;
  return ok ? { version: remote.version, racgp: remote.racgp, avmo: remote.avmo, acasm: remote.acasm, colleges: typeof remote.colleges === "string" ? remote.colleges : COLLEGE_RULES, acasm_reference: remote.acasm_reference } : BUILT_IN_RULES;
}

// ---------- Email scan hints (email_search_hints) ----------

/** Where CPD tends to turn up in email, and what to leave alone. The helper
 * has no mail access: Claude searches with the user's own mail connector. */
export const EMAIL_HINTS = {
  search_senders: [
    { from: "racgp.org.au (including mailer@racgp.org.au and check, and cpd.assist@racgp.org.au)", what: "RACGP events, check units, gplearning, AJGP and CPD support. Many of these reach myCPD by themselves: see never_quick_log" },
    { from: "acrrm.org.au", what: "ACRRM courses, webinars and certificates" },
    { from: "thinkgp.com.au", what: "thinkGP courses and webinars (certificates of completion)" },
    { from: "avant.org.au (e.g. communications@m.avant.org.au)", what: "Avant webinars, courses and risk education (certificates follow)" },
    { from: "gpsa.org.au", what: "GPSA (General Practice Supervisors Australia) supervisor education and webinars" },
    { from: "info@amaqeti.edu.au", what: "AMA Queensland education (AMAQ ETI) courses" },
    { from: "Australia Wide First Aid, Coast2Country and other first aid or CPR providers", what: "CPR and first aid certificates (the triennial hands-on CPR requirement)" },
  ],
  search_senders_aviation: [
    { from: "clinicaldevelopment@serco-ap.com", what: "Serco Quick Rounds and AVMO clinical development sessions" },
    { from: "casa.gov.au (e.g. updates@communication.casa.gov.au)", what: "CASA DAME newsletter, DAME webinars, MRS notices and Grand Rounds" },
    { from: "asam.org.au (e.g. info@asam.org.au)", what: "ASAM (aviation medicine society) conference, meetings and webinars" },
    { from: "acasm.org.au", what: "ACAsM (Australasian College of Aerospace Medicine) meetings, webinars and CPD notices" },
  ],
  search_terms: ["certificate of attendance", "certificate of completion", "thank you for attending", "CPD hours", "recording", "course results", "your registration"],
  never_quick_log: [
    { from: "mailer@racgp.org.au", what: "RACGP check units and AJGP reach myCPD by themselves (kind PROV_ACT). Search these emails to find what was done, then confirm it's in list_activities; logging it again makes a duplicate. If one is missing weeks later, suggest the user asks RACGP (cpd.assist@racgp.org.au) rather than Quick Logging it." },
    { from: "any RACGP-accredited provider (thinkGP and ACRRM activities may be among them)", what: "Activities done through an accredited provider usually arrive by themselves. Check list_activities first and Quick Log only what's missing, with the user's yes." },
  ],
  ignore: ["newsGP", "AMA GP Network News (GPNN)", "LinkedIn", "recruitment and locum agencies", "marketing-only mailboxes and newsletters with no activity in them"],
  evidence: "An invitation, booking or joining link shows the activity was planned, not attended. Only a certificate, a thank-you-for-attending email or a recording is evidence; otherwise ask the user whether they went.",
};

// ---------- AVMO prefix ----------

const PREFIX_RE = /^\s*avmo\s*:\s*/i;
export const hasAvmoPrefix = (t: string) => PREFIX_RE.test(t);
export const withAvmoPrefix = (t: string) => "AVMO: " + t.replace(PREFIX_RE, "").trim();
export const withoutAvmoPrefix = (t: string) => t.replace(PREFIX_RE, "").trim();

export const LIKELY = ["aviation", "aviator", "aircrew", "pilot", "flying", "flight", "aeromedical", "aerospace", "avmo", "savmo", "casa", "dame", "atc", "air traffic", "raaf", "g-force", "g force", "hypoxia", "altitude", "ejection", "centrifuge", "huet", "airworthiness", "asam", "asma", "iam"];
// Whole words only (so "vision" doesn't match "supervision"). ADF, defence, MEC and occupational
// were dropped: they flagged most of an ADF GP's non-aviation work.
export const POSSIBLE = ["military", "aircraft", "helicopter", "airline", "fitness to work", "fitness-to-work", "fatigue", "vision", "hearing", "vestibular"];

export function aviationLikelihood(title: string): { level: "likely" | "possible" | "unlikely"; matched: string[] } {
  const t = title.toLowerCase();
  const has = (w: string) => new RegExp(`(?<![a-z0-9])${w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![a-z0-9])`).test(t);
  const l = LIKELY.filter(has);
  if (l.length) return { level: "likely", matched: l };
  const p = POSSIBLE.filter(has);
  return p.length ? { level: "possible", matched: p } : { level: "unlikely", matched: [] };
}

// ---------- AVMO checks (also used by the Home Assistant version, through rules.json) ----------

export const AVMO_PATTERNS = {
  mo_words: /\b(audit|data|records?|chart|notes review|reviewed (my|our)|pdsa|qa|qi|quality (improvement|assurance)|outcomes?|results|camecr|file review|case review|risk assessment)\b/i,
  structured_mo: /\b(asam|acasm|casa)\b/i, // recognised providers' structured audits count as MO for IAM (Duncan, 21 Dec 2026)
  reflection: /reflect/i,
  vague_title: /^(import(ed)? from|cpd\b|activity\b|misc|untitled|other\b|various\b)/i,
  casa_3y: /\b(asam|iaasm|asma|aerospace medical association|international academy of aviation and space medicine)\b/i,
  casa_regional: /\b(regional|state|branch|amsvic|amsnz|ams ?vic|seminar|education session)\b/i,
  casa_1y: /\b(medical review officer|mro course|rdaq|rural doctors association of queensland|rfds|royal flying doctor|star program|casa e-?learning|aviationworx)\b/i,
  casa_event: /\b(conference|congress|scientific meeting|asm|annual meeting)\b/i,
  casa_avmed: /\b(ams|amsvic|aviation medicine|aviation medical)\b/i,
};
/** A title that doesn't tell an auditor what was done, such as "Import from ..." or one word. */
export const isVagueTitle = (title: string) => {
  const t = withoutAvmoPrefix(title);
  return AVMO_PATTERNS.vague_title.test(t) || t.length < 12;
};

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
  program_levels?: string[]; notes?: string; activity_type?: string;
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

/** Today in Brisbane with its weekday, for AIs that don't know the date. */
export const todayInWords = (now = Date.now()) => `${todayBrisbane(now)} (${["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"][new Date(now + 10 * 3600_000).getUTCDay()]}, Brisbane)`;

/** A date that exists, YYYY-MM-DD. Date.parse alone turns 31 February into 3 March. */
export function isRealDate(d: string): boolean {
  const t = /^\d{4}-\d{2}-\d{2}$/.test(d) ? Date.parse(d + "T00:00:00Z") : NaN;
  return !Number.isNaN(t) && new Date(t).toISOString().slice(0, 10) === d;
}

export function checkDraft(d: Draft, opts: { profile?: Profile | null; existing?: Existing[]; today?: string; keepDate?: boolean; canSaveNew?: boolean; declared?: boolean } = {}) {
  const errors: string[] = [], warnings: string[] = [];
  const today = opts.today ?? todayBrisbane();
  const title = (d.title ?? "").trim();
  if (!title) errors.push("A title is needed.");
  if (!isRealDate(d.date ?? "")) errors.push("The date must be a real date, YYYY-MM-DD.");
  else if (!opts.keepDate) { // an edit that keeps the entry's date isn't re-checked against the logging window
    if (d.date > today) errors.push(`The date is in the future: today is ${today} in Brisbane. If the user said today, or gave no date, use ${today} and run check_draft again.`);
    const [ty, tm, td] = today.split("-").map(Number);
    const y = Number(d.date.slice(0, 4));
    const graceForLastYear = y === ty - 1 && (tm < 2 || (tm === 2 && td <= 28));
    if (y < ty && !graceForLastYear) errors.push(`${y} is closed for logging (the previous year can be logged until 28 February).`);
  }
  const hrs = { EA: d.ea_hours ?? 0, RP: d.rp_hours ?? 0, MO: d.mo_hours ?? 0 };
  for (const [k, v] of Object.entries(hrs)) {
    if (!Number.isFinite(v) || v < 0 || Math.round(v * 2) !== v * 2) errors.push(`${k} hours must be in 0.5 h steps.`);
  }
  const total = hrs.EA + hrs.RP + hrs.MO;
  if (total <= 0) errors.push("No hours given.");
  if (total > 24) warnings.push(`${total} h is a lot for one entry: check it isn't several activities.`);
  const notes = d.notes ?? "";
  if (notes.length > LIMITS.notes) errors.push(`Notes are ${notes.length} characters; myCPD allows ${LIMITS.notes} (${notes.length - LIMITS.notes} over).`);
  if (!opts.keepDate && notes.trim().split(/\s+/).filter(Boolean).length < 10) warnings.push("The notes are short for an audit: they say little about what was done, what was learned or what will change. Suggest a fuller version for the user to change, or leave it short if they prefer.");
  const newForm = isNewForm(d.date);
  if (newForm && opts.canSaveNew && !d.activity_type?.trim()) errors.push(TYPE_NEEDED);
  if (newForm && notes.trim().length < 3) warnings.push(EVIDENCE_NEEDED);
  const levels = d.program_levels ?? [];
  const bad = levels.filter((l) => !(PLRS as readonly string[]).includes(l));
  if (bad.length) errors.push(`Unknown program level ${bad.join(", ")} (use CSP, HI or EP).`);
  if (hrs.MO > 0 && !/\b(audit|data|records?|chart|notes review|reviewed (my|our)|pdsa|qi\b|quality improvement|outcome|results)/i.test(notes))
    warnings.push("MO is claimed but the notes don't say how patient or work data was used.");
  if (hrs.RP > 0 && !/\b(feedback|reflect|review|discuss|peer|supervis|mentor)/i.test(notes))
    warnings.push("RP is claimed but the notes don't say what feedback or review of own practice happened.");
  for (const l of levels) {
    if ((PLRS as readonly string[]).includes(l) && !plrMentioned(l as Plr, notes)) warnings.push(`${l} is ticked but the notes don't say how the activity engaged it.`);
  }
  const tells = aiTells(notes);
  if (tells.length) warnings.push(`The notes may read as AI-written (${tells.join(", ")}). Reword in the user's own words.`);
  if (/\bpdp\b|professional development plan/i.test(title)) warnings.push("This looks like the PDP. Don't Quick Log the PDP: it's completed in myCPD and has its own entry.");
  if (/\bracgp\b|gplearning|check program/i.test(title)) warnings.push("RACGP and accredited-provider activities usually arrive in myCPD by themselves. Check it isn't already there.");
  if (isAviation(opts.profile) && !hasAvmoPrefix(title)) {
    const a = aviationLikelihood(title);
    if (a.level !== "unlikely") warnings.push(`This may be aviation-related (${a.matched.join(", ")}). If so, start the title "AVMO: ".`);
  }
  if (hasAvmoPrefix(title) && !/^AVMO: \S/.test(title)) warnings.push(`Write the prefix exactly as "AVMO: " (it will be saved as "${withAvmoPrefix(title)}").`);
  if (isAviation(opts.profile) && hasAvmoPrefix(title) && hrs.RP > 0) warnings.push("IAM: RP needs a written reflection attached as evidence (250 words is a guide; a short specific one is fine, a few words isn't).");
  if (isAviation(opts.profile) && hasAvmoPrefix(title) && hrs.MO > 0 && !/\b(asam|acasm|casa)\b/i.test(`${title} ${notes}`)) warnings.push("IAM: MO needs a genuine audit, QA or data element with evidence; a conference or case discussion is EA.");
  if (isAviation(opts.profile) && hasAvmoPrefix(title) && isVagueTitle(title)) warnings.push("IAM: the log must identify the activity, and this title is vague. Say what it was, who ran it and the topic.");
  for (const c of opts.profile?.colleges ?? []) {
    if (hasCollege(title, c)) continue;
    const a = collegeLikelihood(title, c);
    if (a.level !== "unlikely") warnings.push(`This may be ${COLLEGES[c].covers} (${a.matched.join(", ")}). If so, start the title "${COLLEGES[c].flag}: ".`);
  }
  for (const e of opts.existing ?? []) {
    if (e.date === d.date && similar(e.title, title)) warnings.push(`Possible duplicate: "${e.title}" on ${e.date}${e.kind ? ` (${e.kind})` : ""}.`);
  }
  const ago = opts.keepDate || !isRealDate(d.date ?? "") ? 0 : Math.round((Date.parse(today) - Date.parse(d.date)) / 86400_000);
  return { ok: errors.length === 0, errors, warnings, today, ...(!newForm || errors.length ? {} : opts.canSaveNew ? opts.declared ? { declaration_next: DECLARE_AND_SAVE } : { declaration: DECLARATION_LINE, declaration_next: DECLARATION_NEXT } : { how_to_log: `${NEW_FORM} Use quick_log_link instead. ${NEW_FORM_NEXT}` }),
    ...(ago > 0 ? { date_note: `The draft is dated ${ago} day${ago === 1 ? "" : "s"} before today. If the user said today, or gave no date, use ${today}.` } : {}), total_hours: total, notes_length: notes.length, notes_limit: LIMITS.notes,
    ...(notes.length > LIMITS.notes ? { notes_over_by: notes.length - LIMITS.notes } : {}) };
}

// ---------- PLR mentions ----------

type Plr = (typeof PLRS)[number];
/** Words that show the notes engage a PLR: its code (as written, e.g. "EP:"), its
 * full name, or the topics it covers. */
export const PLR_WORDS: Record<Plr, RegExp[]> = {
  CSP: [/\bCSP\b/, /aboriginal|torres strait|first nations|indigenous|cultur|\bm[aā]ori\b|pasifika|\bcald\b|interpreter|refugee|migrant/i],
  HI: [/\bHI\b/, /inequit|inequalit|\baccess|rural|remote|socio-?economic|disab|disadvantag|equity|barrier|underserved|vulnerable|homeless|low[- ]income|health literacy|\bcost of|affordab|occupational group|marginalis/i],
  EP: [/\bEP\b/, /ethic|consent|confidential|privacy|professional|fitness|fit (to|for) (work|fly|duty)|conflicts? of interest|regulat|duty|governance|scope of practice|supervis|ahpra|medical board|boundar|mandatory report|accountab|probity|medicolegal|medico-legal|disclosure/i],
};
export function plrMentioned(level: Plr, notes: string): boolean {
  return PLR_WORDS[level].some((re) => re.test(notes));
}

// ---------- AI-style tells ----------

/** Phrases that make CPD notes read as machine-written. Warnings only. */
export const AI_TELLS: [string, RegExp][] = [
  ["em dash", /—/], ["delve", /\bdelv(e|es|ed|ing)\b/i], ["invaluable", /\binvaluable\b/i], ["crucial", /\bcrucial\b/i],
  ["pivotal", /\bpivotal\b/i], ["comprehensive", /\bcomprehensive\b/i], ["furthermore", /\bfurthermore\b/i], ["moreover", /\bmoreover\b/i],
  ["valuable insights", /\bvaluable insights?\b/i], ["enhanced my understanding", /\b(enhanced|deepened|broadened) my (understanding|knowledge|appreciation)\b/i],
  ["not only ... but also", /\bnot only\b[^.]{0,80}\bbut also\b/i], ["tapestry", /\btapestry\b/i], ["navigate the complexities", /\bnavigat\w* the complexit/i],
  ["underscore", /\bunderscor(e|es|ed|ing)\b/i], ["multifaceted", /\bmultifaceted\b/i], ["holistic", /\bholistic\b/i], ["foster", /\bfoster(s|ed|ing)?\b/i],
  ["leverage", /\bleverag(e|es|ed|ing)\b/i], ["it is important to note", /\bit is (important|worth) (to note|noting)\b/i], ["in conclusion", /\bin (conclusion|summary)\b/i],
];
export function aiTells(notes: string): string[] {
  return AI_TELLS.filter(([, re]) => re.test(notes)).map(([name]) => name);
}

/** Activities from this date use myCPD's 2027 form: its title box is activity_details, and what was the title is now the activity type. */
export const isNewForm = (date: unknown) => String(date ?? "") >= "2027-01-01";
export const NEW_FORM = "From 1 January 2027 myCPD also asks for an activity type and a declaration, which the helper can't send yet, so it doesn't save or change these entries.";
export const NEW_FORM_NEXT = "Give the user the link. In myCPD they choose the activity type, check the details, read the declaration and submit it themselves. Never agree to the declaration for them.";

/** myCPD's own words (its Quick Log page, 2 January 2027). */
export const DECLARATION = "I acknowledge and agree to this declaration. I declare the following:\nI acknowledge that:\n- RACGP may contact me directly to obtain further information relating to this activity for the purposes of undertaking a Quality Assurance Assessment;\n- RACGP may disclose the information contained in this Quick Log form to Ahpra and the Medical Board of Australia;\n- RACGP reserves the right to amend my CPD record if this activity does not meet relevant Quality Assurance Assessment requirements; and\n- RACGP may combine de-identified data contained in this Quick log form with other RACGP CPD data for the purposes of undertaking internal trends analysis.\n- The information I have provided in this Quick Log form is complete, true and accurate.\n- I acknowledge that providing false or misleading information in this Quick Log form may constitute Academic Misconduct within the meaning of the RACGP Academic Misconduct Policy or may contravene the Membership Code of Conduct.";
export const DECLARATION_NEXT = "First entry of the year with a declaration: show this line word for word with the draft, then ask \"Declare and save?\". Only on a clear yes, call the save with declaration_agreed true. Never agree for them. If they ask for the full wording, call the save without declaration_agreed: nothing is saved and it comes back.";
export const DECLARE_AND_SAVE = "They've seen the declaration this year, so don't repeat it. End the draft with \"Declare and save?\" and, only on a clear yes, call the save with declaration_agreed true. Never agree for them. If they ask for the wording, call the save without declaration_agreed: nothing is saved and it comes back.";
export const DECLARATION_LINE = "myCPD needs a declaration with each entry from 2027: that it's complete and true (false information can count as misconduct), and that RACGP may check it, contact you about it, amend your record, share it with Ahpra and the Medical Board, and use it de-identified in its own analysis. You'll see this once a year; after that, each entry just asks \"Declare and save?\".";
export const DECLARATION_NEEDED = "Each entry from 2027 needs the user's yes to \"Declare and save?\". Ask it with the draft, and call again with declaration_agreed true only if they say yes. If check_draft gave a declaration line, show that too. declaration is the full wording, if they want it. Never agree for them.";
export const TYPE_NEEDED = "myCPD asks for an activity type for 2027 entries: give activity_type in a few words, such as Course, Conference or Practice meeting.";
export const EVIDENCE_NEEDED = "myCPD needs notes or evidence for 2027 entries.";

/** The prefilled Quick Log link the user can tap if the API can't be used. */
export function quickLogLink(d: Draft): string {
  const p: [string, string][] = isNewForm(d.date) ? [["activity_details", d.title], ...(d.activity_type ? [["logName", d.activity_type] as [string, string]] : [])] : [["logName", d.title]];
  if (d.ea_hours) p.push(["ea_hours", String(d.ea_hours)]);
  if (d.rp_hours) p.push(["rp_hours", String(d.rp_hours)]);
  if (d.mo_hours) p.push(["mo_hours", String(d.mo_hours)]);
  p.push(["date", `${d.date}T12:00:00`]);
  if (d.program_levels?.length) p.push(["program_levels", d.program_levels.join("|")]);
  if (d.notes) p.push(["notes", d.notes]);
  return "https://mycpd.racgp.org.au/log?" + p.map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join("&");
}
