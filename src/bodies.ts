// Requirements of each body (IAM, Serco AHS, RACGP, ACAsM, CASA) by CPD year:
// the same as bodies.py. For a given year the user's own values win, in this
// order: (1) requirements they uploaded, (2) their overrides, (3) the shipped
// defaults. Every minimum carries its source.
import { BODIES_DATA } from "./bodies-data";

export const BODIES = ["iam", "serco_ahs", "racgp", "acasm"] as const;
export const BODY_FIELDS = ["standing", "options", "include_pdp", "due", "submit_to", "submit_note"] as const;
export type Minimums = Record<string, number>;
export interface Layer { source?: string; minimums_all?: Minimums; [field: string]: unknown }
export type Requirements = Record<string, { override?: Layer; uploaded?: Layer }>;

function roleKey(body: string, role: string, acasm: string) {
  if (body === "iam" || body === "serco_ahs") return ["AVMO", "RAVMO", "SAVMO"].includes(role) ? role : "AVMO";
  if (body === "acasm") return ["fellow", "associate", "registrar"].includes(acasm) ? acasm : "associate";
  return "all";
}

/** Minimums and settings in use, with where each came from. */
export function resolveBody(body: string, year: number, role: string, acasm: string, user: Requirements = {}): any {
  const years = Object.keys(BODIES_DATA[body]).map(Number).sort((a, b) => a - b);
  const used = years.filter((y) => y <= year).pop() ?? years[0]; // that year's, or the latest earlier one
  const base = BODIES_DATA[body][used];
  const mins: Minimums = { ...(base.minimums?.[roleKey(body, role, acasm)] ?? Object.values(base.minimums ?? { x: {} })[0]) };
  const label = `default: ${base.source ?? body}${used !== year ? ` (${used} rules)` : ""}`;
  const src: Record<string, string> = Object.fromEntries(Object.keys(mins).map((k) => [k, label]));
  const out: any = { body, year, name: base.name ?? body };
  const fields: Record<string, string> = {};
  for (const k of BODY_FIELDS) if (k in base) { out[k] = base[k]; fields[k] = label; }
  let notes = used === year ? [] : [`No ${body} rules for ${year} shipped yet; the ${used} defaults were used. Check for new requirements and upload them if they changed.`];
  const mine = user[`${body}/${year}`] ?? {};
  for (const layer of ["override", "uploaded"] as const) { // uploaded is applied last, so it wins
    const val = mine[layer];
    if (!val) continue;
    const tag = `${layer === "uploaded" ? "your upload" : "your override"}: ${val.source || "no source given"}`;
    for (const [k, v] of Object.entries(val.minimums_all ?? {})) { mins[k] = v; src[k] = tag; }
    for (const k of BODY_FIELDS) if (k in val) { out[k] = val[k]; fields[k] = tag; }
    if (layer === "uploaded") notes = [];
  }
  if (!("RP_MO" in mins) && "RP" in mins && "MO" in mins) { mins.RP_MO = mins.RP + mins.MO; src.RP_MO = src.RP; }
  const srcs = [...new Set(Object.values(src))].sort();
  return { ...out, minimums: mins, minimum_sources: src, settings_sources: fields, source: srcs.join("; ") || label, ...("specialty_share" in base ? { specialty_share: base.specialty_share } : {}), ...(notes.length ? { notes } : {}) };
}
