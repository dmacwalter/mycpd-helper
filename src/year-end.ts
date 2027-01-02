// Year-end sets on Cloudflare: works out what goes on the forms, then hands over
// the blank official forms and the filling script (the Home Assistant version's
// own code, see form-filler.ts). The user's Claude runs it in its sandbox, or the
// user opens the fill page, which runs it in their browser (fill-page.ts).

import type { Ctx } from "./tools";
import type { MyCpd } from "./mycpd";
import { blankForms, type FormSet } from "./forms";
import { formFillerScript } from "./form-filler";
import { iamPdf, ahsPdf, totalsOf, type LogRow } from "./logbook";
import { margins, poolOf, requirementsFor, review, shortOf } from "./avmo";
import { getProfile, getSettings, getTags, putDownload, putFillPage } from "./store";
import { isAviation, todayBrisbane, withoutAvmoPrefix, type Profile, type Role } from "./rules";

export const LAYOUTS = ["iam", "serco_ahs", "generic"] as const;
/** ahs is the old name for the Serco set. Takes the everyday names too, such as Serco or IAM. */
export function layoutName(v: unknown): (typeof LAYOUTS)[number] {
  const s = String(v ?? "").toLowerCase(), words = s.split(/[^a-z]+/);
  const found = LAYOUTS.find((l) => l === s) ?? (words.some((w) => ["serco", "ahs", "bupa"].includes(w)) ? "serco_ahs" : words.includes("iam") ? "iam" : null);
  if (!found) throw new Error(`Not a set this helper makes. Use ${LAYOUTS.join(", ")}.`);
  return found;
}
/** The year to make forms for when the AI leaves it out: last year's until the end of April. */
export const formsYear = (given: unknown, today = todayBrisbane()) => Number(given) || Number(today.slice(0, 4)) - (Number(today.slice(5, 7)) <= 4 ? 1 : 0);
/** Year-end forms are mostly made early the next year, when the default year is still empty. */
export const lastYearNote = (year: number, today = todayBrisbane()) => (Number(today.slice(0, 4)) === year && Number(today.slice(5, 7)) <= 4 ? ` Early in the year these forms are usually for last year: try year ${year - 1}.` : "");
export const submitsToIam = (p: Profile | null) => p?.iam ?? isAviation(p);
/** The official sets this profile makes. Generic only when asked. */
export const setsFor = (p: Profile | null): FormSet[] => [...(submitsToIam(p) ? ["iam" as const] : []), ...(p?.employer_submission === "serco_ahs" ? ["serco_ahs" as const] : [])];

interface FileLink { id: string; name: string; link: string }
async function fileLink(c: Ctx, name: string, type: string, data: ArrayBuffer): Promise<FileLink> {
  const id = await putDownload(c.kv, name, type, data);
  return { id, name, link: `${c.origin}/files/${id}/${encodeURIComponent(name)}` };
}

async function blanks(c: Ctx, set: FormSet, year: number) {
  const out: (FileLink & { form: string })[] = [];
  for (const f of await blankForms(c.kv, c.session, set, year)) out.push({ form: f.title, ...(await fileLink(c, `${f.title} ${year} (blank).${f.ext}`, f.type, f.data)) });
  return out;
}
const blankReply = (found: { form: string; link: string }[], set: FormSet, year: number) => found.length
  ? { official_blank_forms: found.map(({ form, link }) => ({ form, link })), forms_expire: "in 1 hour" }
  : { official_blank_forms: [], forms_note: `No blank ${set === "iam" ? "IAM" : "Serco"} forms for ${year} here. ${set === "iam" ? "IAM emails them to AVMOs each November" : "Serco posts them in the MyCred CPD - AVMO milestone"}.` };

/** Links to the official blank forms, or a note saying where else to get them. */
export async function blankFormLinks(c: Ctx, set: FormSet, year: number) {
  return blankReply(await blanks(c, set, year), set, year);
}

const ROLES = ["AVMO", "RAVMO", "SAVMO"];

export async function makeSet(c: Ctx, m: MyCpd, a: any, year: number, which: (typeof LAYOUTS)[number], pool?: FormSet) {
  const body: FormSet = which === "generic" ? pool ?? "serco_ahs" : which;
  const profile = await getProfile(c.kv, c.memberId), settings = await getSettings(c.kv, c.memberId);
  const rules = requirementsFor(body, year, profile, settings), min = rules.minimums;
  const { pick } = poolOf(await m.list(year), new Set(await getTags(c.kv, c.memberId)), rules, a.include_pdp);
  if (!pick.length) return { set: which, made: false, note: `No AVMO entries in ${year}. Use iam_progress or tag_avmo first.${lastYearNote(year)}` };
  const rows: LogRow[] = pick.map((x) => ({
    date: x.date, title: which === "generic" ? withoutAvmoPrefix(x.title ?? "") : x.title ?? "", // the official forms keep the AVMO prefix
    description: a.descriptions?.[x.key], EA: x.types.EA ?? 0, RP: x.types.RP ?? 0, MO: x.types.MO ?? 0,
  }));
  const totals = totalsOf(rows), short = shortOf(totals, min), checked = await review(m, pick, settings);
  const role = (ROLES.includes(a.role) ? a.role : isAviation(profile) ? profile!.role : "AVMO") as Role;
  const title = a.title ?? a.rank; // rank is the old name
  const name = String(a.name ?? [title, a.given_names, a.family_name].filter(Boolean).join(" ")).trim();
  const out = {
    set: which, ...(which === "generic" ? { pool: body } : {}), body: rules.name, year, entries: rows.length, pdp_included: pick.some((x) => x.kind === "PDP"),
    totals, minimums: min, minimums_source: rules.source, standing: rules.standing, met: !short.length, short_of: short, ...margins(totals, min),
    iam_flags: checked.flags, ...(checked.dismissed.length ? { iam_flags_dismissed: checked.dismissed } : {}), ...(checked.need.length ? { rp_entries_needing_reflection: checked.need } : {}),
    send_to: (body === "serco_ahs" && profile?.submission_email) || rules.submit_to, ...(rules.submit_note ? { submit_note: rules.submit_note } : {}),
    ...(rules.due ? { due: `${rules.due.slice(3)}/${rules.due.slice(0, 2)}/${year + 1}` } : {}), ...(rules.notes ? { checks: rules.notes } : {}),
  };
  if (which === "generic") {
    const data = body === "iam" ? iamPdf(year, role, { family_name: a.family_name, given_names: a.given_names, pmkeys: a.pmkeys, rank: title, unit: a.unit }, rows, a.signed_on) : ahsPdf(year, name, rows, a.signed_on);
    const f = await fileLink(c, `AVMO CPD ${year} ${body === "iam" ? "IAM" : "Serco-Bupa"} (helper layout).pdf`, "application/pdf", data);
    return { ...out, made: true, file: f.link, links_expire: "in 1 hour", note: "This is the helper's own layout, not the official form. Personal details were used for this file only and not saved. The user signs and dates it." };
  }
  const found = await blanks(c, which, year).catch(() => null);
  const script = await fileLink(c, "fill_forms.py", "text/x-python", new TextEncoder().encode(formFillerScript({
    set: which, year, role, totals, minimums: min, signed_on: a.signed_on ?? "", rows,
    person: which === "iam" ? { family_name: a.family_name, given_names: a.given_names, title, unit: a.unit, pmkeys: a.pmkeys } : { name, family_name: a.family_name },
  })).buffer as ArrayBuffer);
  const page = await putFillPage(c.kv, { title: `${which === "iam" ? "IAM" : "Serco"} forms ${year}`, script: script.link, blanks: (found ?? []).map((f) => ({ name: f.name, link: f.link })) });
  if (c.approvals) return { // a phone app: no code sandbox, and little room, so only the page
    ...out, page: `${c.origin}/fill/${page}`, page_expires: "in 1 hour",
    ...((which === "iam" ? a.family_name : name) ? {} : { name_blank: "No name was given, so the forms leave it blank. The page can't add it: ask for it and make them again, or the user writes it on the saved forms." }),
    how: "Give the user the page link now. They open it, it fills the official forms on their own device, and they save, sign and date them." + (found?.length ? "" : " The blank forms couldn't be fetched, so they choose their own blanks on the page.") + " Tell them the totals, and short_of if anything is listed. Never attach evidence to the submission.",
  };
  const gets = [script, ...(found ?? [])].map((f) => `curl -fsSO '${f.link.replaceAll("'", "%27")}'`);
  return {
    ...out,
    ...(found ? blankReply(found, which, year) : { official_blank_forms: [], forms_note: "The official blank forms couldn't be fetched. Try again later." }),
    fill: {
      ...(found?.length ? { run: `mkdir -p ${which} && cd ${which} && ${gets.join(" && ")} && python3 fill_forms.py` } : {}),
      script: script.link,
      page: `${c.origin}/fill/${page}`,
      how: `Try run once in your code sandbox: it works offline, holds the user's entries and writes to ${which}/filled. If the download is blocked, don't work around it: give the user the page link. It fills the same forms in their own browser and gives them the files to save. It suits Claude's free plan, which may not allow adding websites; others can add ${new URL(c.origin).host} once under claude.ai, Settings, Capabilities, Allowed websites. The page also takes blank forms the user already has. Pass on any Check lines.`,
    },
    links_expire: "in 1 hour",
    note: "Fill the official forms now (see fill) and give the user the files or the page link. The helper's own layout (generic) only if they ask. Personal details were used for these files only and not saved. The user signs and dates them. Never attach evidence to the submission.",
  };
}
