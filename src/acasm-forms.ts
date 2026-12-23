// ACAsM registrars' forms: the registrar's own parts, drafted with Claude from
// a myCPD entry and typed into the College's PDF in the registrar's browser
// (scripts/acasm_forms.py). Ratings, assessors' and supervisors' comments,
// signatures and dates have no field here, so nothing can fill them. The Home
// Assistant version uses the same lists (in rules.json).

export interface FormField { about: string; max: number; choices?: string[] }
const box = (about: string, max = 400): FormField => ({ about, max });
const reflection = "The registrar's own reflection, after the session";

export const ACASM_FORMS = {
  forms: {
    training_plan: { title: "Proposed training plan", term: "boxes", left: "endorsement and signatures",
      fields: { content: box("Overview of the year's work and why it matters to aerospace medicine"), log_tasks: box("Log book tasks planned, each with a rough date"), activities: box("Courses, meetings, study and research planned") } },
    learning_needs: { title: "Learning needs assessment", term: "boxes", left: "signatures",
      fields: Object.fromEntries([1, 2, 3, 4, 5, 6].flatMap((n) => [[`competency_${n}`, box(`Need ${n}: the competency`, 90)], [`element_${n}`, box(`Need ${n}: curriculum domain or element`, 90)],
        [`strategies_${n}`, box(`Need ${n}: how they'll learn it`, 90)], [`assessment_${n}`, box(`Need ${n}: how it will be assessed`, 75)]])) },
    reflection: { title: "Professional reflection", term: "boxes", left: "signatures",
      fields: { event: box("What happened, de-identified"), why: box("Why it was a chance to learn"), learned: box("What they learned"), apply: box("How they'll use it in practice") } },
    mini_cex: { title: "Mini-CEX", term: "text", left: "the assessor's notes on skills, sciences, decisions and further learning, and signatures",
      fields: { scenario: box("The clinical scenario in brief, de-identified") } },
    case_discussion: { title: "Case-based discussion", term: "boxes", left: "the discussion notes, overall competence, suggestions and signatures",
      fields: { nature: { about: "Type of case", max: 20, choices: ["aircrew", "passenger", "certification", "retrieval", "other"] }, case: box("The case in brief, de-identified; for certification or other, say which", 650), reflection: box(reflection, 1200) } },
    critical_appraisal: { title: "Critical appraisal", term: "text", left: "every rating, overall competence, suggestions and signatures",
      fields: { article: box("Article title and citation", 100), format: { about: "Format agreed with the supervisor", max: 20, choices: ["written", "presentation", "discussion", "journal_club"] }, reflection: box(reflection, 1200) } },
    supervisor_report: { title: "Supervisor report", term: "boxes", left: "the whole report, which is the supervisor's: only the names, site and term are filled",
      fields: {} },
  } as Record<string, { title: string; term: string; left: string; fields: Record<string, FormField> }>,
  /** On every form. */
  people: { registrar: 60, supervisor: 60, assessor: 60, site: 60 } as Record<string, number>,
  identifier: "\\b(ARN|aviation reference|DOB|date of birth|PMKeyS|MRN|URN|medicare)( (number|no\\.?))?\\W{0,3}\\d{2,}",
  /** Log book kinds, for the line that goes with the finished form. */
  log: { mini_cex: "mini-CEX", case_discussion: "case-based discussion", critical_appraisal: "critical appraisal" } as Record<string, string>,
  page: {
    what: "form", accept: ".pdf", fresh: "Use a blank form", choose: "Choose my form",
    hint: "Choose the form on this device, blank or part filled. It's read here and isn't sent anywhere.",
    note: "Check every word before you use it. The form you choose and the filled one",
    start: "Starting from scratch? Use a blank form. If you've already got one part filled, choose it below: what's in it is kept.",
    start_own: "Choose your copy of the form below. Anything already in it is kept.",
    done: "Done. Save the form and read it through. It can still be typed in, so your assessor and supervisor can add their parts and sign.",
  },
  draft: "Draft each field with the user from what they said and the entry; don't invent what happened, was learned or was discussed. No names, numbers or details that could identify a patient or applicant. Leave out what they don't know. Show the text and get a yes before make. Ask which semester: the College's dates decide it.",
  how: "Give the user the page link: they pick a blank or their own copy of the form there and save it filled. The form stays on their device. Pass on anything the page says didn't fit. Once everyone has signed, offer to attach it to the myCPD entry (then log_line, if given, goes in the notes, after their yes).",
  no_blank: "No blank was available to offer, so they need their own copy from ACAsM's member site.",
};

/** The values for the form, checked; throws with everything that's wrong. */
export function formValues(form: string, a: any): Record<string, string> {
  const f = ACASM_FORMS.forms[form], out: Record<string, string> = {}, bad: string[] = [];
  for (const [k, max] of Object.entries(ACASM_FORMS.people)) {
    const v = String(a[k] ?? "").trim();
    if ([...v].length > max) bad.push(`${k} is ${[...v].length} characters; the form holds ${max}.`);
    if (v) out[k] = v;
  }
  for (const [k, raw] of Object.entries(a.fields ?? {})) {
    const d = Object.hasOwn(f.fields, k) ? f.fields[k] : null, v = String(raw ?? "").trim();
    if (!d) { bad.push(`${k} isn't a field the registrar fills in on this form.`); continue; }
    if (!v) continue;
    if (d.choices && !d.choices.includes(v)) bad.push(`${k} must be one of: ${d.choices.join(", ")}.`);
    else if ([...v].length > d.max) bad.push(`${k} is ${[...v].length} characters; the form holds about ${d.max}.`);
    out[k] = v;
  }
  if (new RegExp(ACASM_FORMS.identifier, "i").test(Object.values(out).join("\n"))) bad.push("Something here looks like a person's reference number or date of birth. Take it out first.");
  if (bad.length) throw new Error(bad.join(" "));
  if (f.term === "text") { if (a.semester || a.year) out.term = [a.semester ? `Semester ${a.semester}` : "", a.year ?? ""].filter(Boolean).join(", "); }
  else { if (a.semester) out.semester = String(a.semester); if (a.year) out.year = String(a.year); }
  return out;
}
