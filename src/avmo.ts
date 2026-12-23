// What a body counts and what it would query, worked out from the entries: the
// same as _pool, _review and _casa_kind in services.py. test/shared-cases.json
// holds both versions to the same answers.

import type { Activity, MyCpd } from "./mycpd";
import { resolveBody, type Minimums } from "./bodies";
import { AVMO_PATTERNS as P, hasAvmoPrefix, isRealDate, isVagueTitle, type Profile } from "./rules";
import type { Settings } from "./store";

export interface Hours { EA: number; RP: number; MO: number; total: number }

export function sumHours(acts: Activity[]): Hours {
  const t = { EA: 0, RP: 0, MO: 0 };
  for (const a of acts) for (const k of ["EA", "RP", "MO"] as const) t[k] += a.types[k] ?? 0;
  return { ...t, total: t.EA + t.RP + t.MO };
}

export function shortOf(t: Hours, min: Minimums): string[] {
  const pairs: [string, number, number][] = [["total", t.total, min.total], ["EA", t.EA, min.EA], ["RP", t.RP, min.RP], ["MO", t.MO, min.MO], ["RP + MO", t.RP + t.MO, min.RP_MO]];
  return pairs.filter(([, v, m]) => v < m).map(([n, v, m]) => `${n} ${v}/${m} h`);
}

/** Categories that are met with less than 1 h to spare. */
export function margins(t: Hours, min: Minimums) {
  const all: Record<string, number> = { ...t, RP_MO: t.RP + t.MO };
  const thin = Object.entries(min).filter(([k, m]) => k in all && m && m <= all[k] && all[k] < m + 1)
    .map(([k, m]) => ({ category: k.replace("_", " + "), hours: all[k], minimum: m, margin: Math.round((all[k] - m) * 100) / 100 }));
  return thin.length ? { no_margin: thin, no_margin_note: "These sit at (or under 1 h above) the minimum, so one deleted or changed entry would fail them." } : {};
}

export const requirementsFor = (body: string, year: number, p: Profile | null, s: Settings) =>
  resolveBody(body, year, p?.role ?? "MO", p?.acasm ?? "none", s.requirements);

/** The entries a body counts: aviation entries ("AVMO: " or tagged), plus the PDP where that body takes it. */
export function poolOf(acts: Activity[], tags: Set<string>, rules: any, includePdp?: boolean) {
  const withPdp = includePdp ?? !!rules.include_pdp;
  return { withPdp, pick: acts.filter((x) => (x.kind === "PDP" ? withPdp : hasAvmoPrefix(x.title ?? "") || tags.has(x.key))).sort((a, b) => a.date.localeCompare(b.date)) };
}

const decode = (s: string) => { try { return decodeURIComponent(s); } catch { return s; } };
/** Lengths other systems cut notes at. The cut can land a character or two either side. */
const CUT_LENGTHS = [200, 250, 255];
const looksCut = (notes: string) => /[\p{L}\p{N}]$/u.test(notes) && CUT_LENGTHS.some((n) => Math.abs([...notes].length - n) <= 2);
const NO_REFLECTION = {
  none: "RP claimed but no reflection is attached. IAM wants a written professional reflection as evidence (250 words is a guide; short and specific is fine).",
  unconfirmed: "RP claimed. Attachments present, reflection not confirmed: the helper goes by file names, and none of these says it is a reflection. Ask the user whether one is (then dismiss this flag); if not, IAM wants a written professional reflection as evidence.",
  unchecked: "RP claimed. This entry's attachments couldn't be checked, so a reflection is not confirmed. Ask the user what they have; IAM wants a written professional reflection as evidence.",
};
const BRIEF_WORDS = 100; // 250 is IAM's guide only; this just catches the few-word ones

/** IAM checks per entry (for the user to confirm or dismiss), and RP entries still without a reflection. */
export async function review(m: MyCpd, picked: Activity[], s: Settings) {
  let det: Record<string, any> = {};
  try { det = await m.details(picked.filter((x) => x.kind === "QUICK_LOG").map((x) => x.key)); } catch { /* checked on titles alone */ }
  const flags: any[] = [], dismissed: any[] = [], need: any[] = [];
  for (const x of picked) {
    const notes: string = det[x.key]?.description ?? "", title = x.title ?? "", text = `${title} ${notes}`;
    const files: string[] = (det[x.key]?.attachments ?? []).map((f: any) => decode(f.attachment_name ?? "")), reflections = files.filter((f) => P.reflection.test(f));
    const missing = !det[x.key] ? "unchecked" : files.length ? "unconfirmed" : "none";
    const mo = x.types.MO ?? 0, rp = x.kind === "PDP" ? 0 : x.types.RP ?? 0;
    const found: [string, string][] = [];
    if (mo > 0 && !P.mo_words.test(text) && !P.structured_mo.test(text)) found.push(["mo_no_audit", `${mo} h MO, but the title and notes show no audit, QA or data element. For IAM a conference or case discussion is EA (plus RP with a reflection). Confirm the MO is backed by audit or data evidence, or move the hours.`]);
    if (rp > 0 && !reflections.length) found.push(["rp_no_reflection", NO_REFLECTION[missing]]);
    if (isVagueTitle(title)) found.push(["vague_title", "The title isn't specific enough for an auditor (say what, who ran it and the topic)."]);
    if (x.kind === "QUICK_LOG" && looksCut(notes)) found.push(["notes_may_be_cut", `The notes stop abruptly at ${[...notes].length} characters, which looks like they were cut off when imported. myCPD allows 1000.`]);
    for (const [flag, why] of found) (s.iam_flags_dismissed?.[x.key]?.includes(flag) ? dismissed : flags).push({ key: x.key, date: x.date, title: x.title, flag, why });
    if (rp > 0) {
      const known = s.reflections?.[x.key];
      const confirmed = missing !== "none" && s.iam_flags_dismissed?.[x.key]?.includes("rp_no_reflection"); // the user said one of the files is it
      if (!reflections.length) { if (!confirmed) need.push({ key: x.key, title: x.title, rp, ...(missing === "none" ? {} : { attachments: files, why: missing === "unconfirmed" ? "Attachments present, reflection not confirmed." : "Attachments couldn't be checked, reflection not confirmed." }) }); }
      else if (known && known.words < BRIEF_WORDS) need.push({ key: x.key, title: x.title, rp, reflection: known.file, words: known.words, why: `The reflection attached is only ${known.words} words. Short is fine, but this may be too thin to show what was reflected on.` });
    }
  }
  return { flags, dismissed, need };
}

/** Which CASA designation CPD item an entry looks like (titles only, so the user confirms). */
export function casaKind(title: string): "course_1y" | "major_conference_3y" | "state_event" | null {
  if (P.casa_1y.test(title)) return "course_1y";
  if (P.casa_3y.test(title) && P.casa_event.test(title) && !P.casa_regional.test(title)) return "major_conference_3y";
  if ((P.casa_3y.test(title) || P.casa_avmed.test(title)) && P.casa_regional.test(title)) return "state_event";
  return null;
}

/** The same day n years on; 29 February becomes 28 February where that year has none. */
export function addYears(d: string, n: number): string {
  const day = `${Number(d.slice(0, 4)) + n}${d.slice(4)}`;
  return isRealDate(day) ? day : day.replace(/-02-29$/, "-02-28");
}

/** What since the last renewal would count at the next CASA re-appointment, and the period it would likely give. */
export async function casaReport(m: MyCpd, rules: any, renewed: string, period: number, today: string) {
  const due = addYears(renewed, period), start = addYears(due, -3), since = start > renewed ? start : renewed;
  const found: { date: string; title: string; key: string; counts_as: string }[] = [];
  for (let y = Number(since.slice(0, 4)); y <= Number(today.slice(0, 4)); y++)
    for (const a of await m.list(y)) {
      const kind = since < a.date && a.date <= today ? casaKind(a.title ?? "") : null;
      if (kind) found.push({ date: a.date, title: a.title, key: a.key, counts_as: kind });
    }
  const months = (d: string) => Number(d.slice(0, 4)) * 12 + Number(d.slice(5, 7));
  const state = found.filter((x) => x.counts_as === "state_event").map((x) => x.date).sort();
  const twoState = state.some((d, i) => i > 0 && months(d) - months(state[i - 1]) <= 24);
  const likely = twoState || found.some((x) => x.counts_as === "major_conference_3y") ? 3 : state.length ? 2 : found.length ? 1 : 0;
  return {
    standing: rules.standing, source: rules.source, renewed, period_years: period, next_reappointment_due: due, counting_from: since, qualifying_so_far: found, likely_next_period_years: likely,
    note: likely ? `On what's logged so far, the next renewal would likely give ${likely} year(s). These are matched on titles; confirm each one, and keep attendance certificates: CASA asks for evidence at renewal.`
      : "Nothing found yet since the last renewal. One ASAM, IAASM or AsMA annual conference before the next application gives 3 years; one state-based event gives 2.",
    options: rules.options,
  };
}
