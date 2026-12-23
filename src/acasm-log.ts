// ACAsM registrars' log book. myCPD is the one store: an entry says where it
// goes in the log with a line in its notes, such as
//   ACAsM log: course; organisation: ASAM; location: Brisbane
// and this turns those lines into rows. The Home Assistant version does the
// same from the same lists (in rules.json), and both write the workbook with
// scripts/acasm_log.py, in the user's browser. Applicants' names and reference numbers stay out of all of it.

import { hasAvmoPrefix, withoutAvmoPrefix } from "./rules";
import type { Activity } from "./mycpd";

export const ACASM_LOG = {
  /** What a line can start with: the sheet it goes on, and for an assessment its type. */
  kinds: {
    "course": ["courses"], "presentation": ["presentations"], "site visit": ["site_visits"], "clinical scenario": ["scenarios"],
    "mini-CEX": ["assessments", "mini_cex"], "case-based discussion": ["assessments", "case_discussion"], "critical appraisal": ["assessments", "critical_appraisal"],
    "case report": ["assessments", "case_report"], "literature review": ["assessments", "literature_review"], "EBM report": ["assessments", "ebm_report"], "research project": ["assessments", "research_project"],
  } as Record<string, string[]>,
  /** Each sheet's fields. The first is the entry's title unless the line gives it. */
  fields: {
    courses: ["event", "organisation", "location", "notes"], presentations: ["title", "organisation", "event", "location", "notes"],
    site_visits: ["activity", "location", "supervisor", "notes"], scenarios: ["scenario", "outcome", "domains"], assessments: ["details", "assessor", "role", "documentation"],
  } as Record<string, string[]>,
  /** Where an entry with no line probably goes, from its title. First match wins. */
  guesses: [
    ["mini-CEX", "\\bmini[- ]?cex\\b"], ["case-based discussion", "\\b(case[- ]based discussion|cbd)\\b"], ["critical appraisal", "\\bcritical appraisal\\b"], ["literature review", "\\bliterature review\\b"],
    ["site visit", "\\b(visit|cockpit|flight ?line|simulator|huet|control tower|centrifuge|hangar)\\b"],
    ["presentation", "\\b(present(ed|ing)|presentation to|lectur(ed|ing)|lecture to|taught|teaching|talk to|poster|brief(ed|ing)?)\\b"],
    ["course", "\\b(course|conference|congress|webinar|meeting|seminar|workshop|symposium|lecture|grand rounds|journal club|asm)\\b"],
    ["clinical scenario", "\\b(case|scenario)\\b"],
  ] as [string, string][],
  line: "^[ \\t]*ACAsM log:[ \\t]*(.*)$",
  identifier: "\\b(ARN|aviation reference (number|no\\.?))\\W{0,3}\\d{4,}",
  medicals: "The log book's sheet of pilot medicals is left alone: it asks for applicants' names and aviation reference numbers, which don't belong in myCPD or this chat. The registrar types them into the log book kept on their own device, and each update keeps them.",
  /** Shown on the fill page. */
  page: {
    what: "log book", accept: ".xlsx", fresh: "Start a new log book", choose: "Choose my log book",
    hint: "Choose the log book you keep on this device, blank or part filled. It's read here, pilot medicals and all, and isn't sent anywhere.",
    note: "Check every row before you use it. The filled log book and the one you choose",
    start: "Already have a log book? Choose it below, and everything in it is kept. If not, start a new one.",
    start_own: "Choose your log book below. Everything already in it is kept.",
    done: "Done. Save the new copy, look through it, then keep it as your log book: type your pilot medicals into it, and choose it here next time.",
  },
  how: "Give the user the page link. There they choose the log book they keep on their own device (or, the first time, start a new one from ACAsM's blank if it's offered) and save the updated copy. Everything already in it is kept, pilot medicals included, and none of it leaves their device. Never ask them to upload or paste a log book here. Rows already in the log aren't added twice.",
  no_blank: "No blank was available to offer: it needs a profile with ACAsM standing registrar, and the maintainer's store. Without it, a first-time user needs their own copy from ACAsM's member site.",
};

export interface LogRow { sheet: string; date: string; [field: string]: string }
type Entry = { notes: string; files: string[] };

/** One line (without "ACAsM log:") as a sheet and its fields; throws if it can't be read. */
function parse(line: string): { kind: string; given: Record<string, string> } {
  const [first, ...rest] = line.split(";").map((s) => s.trim()).filter(Boolean);
  const kind = Object.keys(ACASM_LOG.kinds).find((k) => k.toLowerCase() === (first ?? "").toLowerCase());
  if (!kind) throw new Error(`"${first ?? ""}" isn't one of: ${Object.keys(ACASM_LOG.kinds).join(", ")} (or none).`);
  const allowed = ACASM_LOG.fields[ACASM_LOG.kinds[kind][0]], given: Record<string, string> = {};
  for (const part of rest) {
    const m = /^(\w+)\s*:\s*(.+)$/.exec(part), f = m?.[1].toLowerCase() ?? "";
    if (!m || !allowed.includes(f)) throw new Error(`Can't use "${part}": a ${kind} takes ${allowed.join(", ")}, written as "field: value" with ; between them.`);
    given[f] = m[2];
  }
  return { kind, given };
}

/** Sorts a period's entries into rows ready for the log, entries still to sort, and problems. */
export function sortLog(acts: Activity[], details: Record<string, Entry>, tags: Set<string>, lines: Record<string, string>) {
  const rows: LogRow[] = [], ready: any[] = [], unsorted: any[] = [], problems: any[] = [];
  const own = new RegExp(ACASM_LOG.line, "gim"), identifier = new RegExp(ACASM_LOG.identifier, "i");
  for (const x of acts.filter((a) => a.kind !== "PDP").sort((a, b) => (a.date + a.key < b.date + b.key ? -1 : 1))) {
    const at = { key: x.key, date: x.date, title: x.title }, d = details[x.key] ?? { notes: "", files: [] }, title = withoutAvmoPrefix(x.title ?? "");
    const given = lines[x.key], found = given !== undefined ? given.split("\n") : [...d.notes.matchAll(own)].map((m) => m[1]);
    const todo = found.map((l) => l.replace(/^\s*ACAsM log:/i, "").trim()).filter(Boolean);
    if (!todo.length) {
      if (hasAvmoPrefix(x.title ?? "") || tags.has(x.key)) unsorted.push({ ...at, suggested: ACASM_LOG.guesses.find(([, re]) => new RegExp(re, "i").test(title))?.[0] ?? null });
      continue;
    }
    for (const line of todo) {
      if (line.toLowerCase() === "none") continue; // looked at, and doesn't belong in the log
      try {
        const { kind, given: g } = parse(line), [sheet, type] = ACASM_LOG.kinds[kind], names = ACASM_LOG.fields[sheet];
        const cols: Record<string, string> = { [names[0]]: title };
        if (names.includes("notes")) cols.notes = d.notes.replace(own, "").trim();
        if (names.includes("documentation")) cols.documentation = d.files.join("; ");
        Object.assign(cols, g);
        for (const k of Object.keys(cols)) if (!cols[k]) delete cols[k];
        if (identifier.test(Object.values(cols).join("\n"))) throw new Error("This looks like it has someone's aviation reference number in it. Take it out of the myCPD entry first.");
        rows.push({ sheet, date: x.date, ...(type ? { type } : {}), ...cols });
        ready.push({ ...at, goes_under: kind, columns: cols, blank: names.filter((n) => n !== "notes" && !cols[n]), ...(given !== undefined ? { line_to_save: `ACAsM log: ${line}` } : {}) });
      } catch (e) { problems.push({ ...at, problem: (e as Error).message }); }
    }
  }
  return { rows, ready, unsorted, problems };
}
