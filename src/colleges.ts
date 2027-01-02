// Colleges outside aviation whose members need some of their CPD pulled out of
// myCPD again. Each has a flag that starts the title, like "AVMO: ". Nothing
// here applies unless the profile says the user is a member.

export const COLLEGE_IDS = ["legal", "aesthetic", "skin_cancer"] as const;
export type College = (typeof COLLEGE_IDS)[number];

export interface CollegeInfo {
  flag: string; covers: string; bodies: string;
  minimum?: number; // hours a year of that college's own CPD, only where the college publishes one
  rule: string; likely: string[]; possible: string[];
}
/** Rules read on each college's public pages, 3 January 2027. */
export const COLLEGES: Record<College, CollegeInfo> = {
  legal: {
    flag: "LEGAL", covers: "legal and forensic medicine", bodies: "Australasian College of Legal Medicine (ACLM)", minimum: 5,
    rule: "ACLM asks Fellows and Members for at least 5 h a year of legal or forensic medicine CPD, plus their CPD home's certificate of completion. 2026 is due by 14 April 2027, emailed to members@legalmedicine.com.au on ACLM's own CPD form, which this list doesn't replace. 5% are audited. Associates don't have to send it in. Source: legalmedicine.com.au/cpd-requirements.html, read 3 January 2027; check it for later years.",
    likely: ["medicolegal", "medico-legal", "legal", "forensic", "court", "coroner", "coronial", "expert witness", "expert report", "medical law", "health law", "negligence", "subpoena", "litigation"],
    possible: ["law", "consent", "capacity", "guardianship", "mandatory reporting", "indemnity", "ahpra", "workcover", "workers compensation", "independent medical examination", "impairment assessment", "confidentiality"],
  },
  aesthetic: {
    flag: "AESTHETIC", covers: "cosmetic and aesthetic medicine", bodies: "Australasian College of Cosmetic Surgery and Medicine (ACCSM) or Australasian College of Aesthetic Medicine (ACAM)",
    rule: "No separate yearly hours were found on these colleges' public pages (read 3 January 2027). ACCSM's page gives the usual 50 h a year under a CPD home and says Fellows may have extra requirements. Give the list and the total, not a target, and suggest the user checks with their college.",
    likely: ["cosmetic", "aesthetic", "aesthetics", "botulinum", "botox", "dermal filler", "dermal fillers", "injectables", "liposuction", "rhinoplasty", "blepharoplasty", "thread lift", "chemical peel"],
    possible: ["filler", "fillers", "laser", "sclerotherapy", "phlebology", "skin rejuvenation", "scarring", "facial anatomy", "body dysmorphic"],
  },
  skin_cancer: {
    flag: "SKIN CANCER", covers: "skin cancer medicine", bodies: "Skin Cancer College Australasia (SCCA)",
    rule: "SCCA's published 50 h a year is for people who use its SkinPro program as their CPD home. No separate hours were found for members whose CPD home is RACGP (read 3 January 2027). Give the list and the total, not a target, and suggest the user checks with the College.",
    likely: ["skin cancer", "skin cancers", "melanoma", "dermoscopy", "dermatoscopy", "basal cell", "squamous cell", "bcc", "scc", "keratinocyte", "skin check", "skin checks", "naevus", "naevi", "mole mapping", "mohs"],
    possible: ["dermatology", "skin", "excision", "biopsy", "skin flap", "skin flaps", "skin lesion", "skin lesions", "cryotherapy", "actinic"],
  },
};

export const COLLEGE_RULES = `College flags (only for the colleges on this user's profile: ${COLLEGE_IDS.map((c) => `${c} = ${COLLEGES[c].bodies}`).join("; ")})

- myCPD is the one place CPD is logged and kept. Each activity is logged once, and a flag at the start of its title lets it be pulled out for the other college later: "LEGAL: " for anything legal or forensic, "AESTHETIC: " for anything cosmetic or aesthetic, "SKIN CANCER: " for anything to do with skin cancer. Use only the flags for the user's own colleges.
- Put the flag on the draft's title when the activity fits, and say so. If it's doubtful, ask. check_draft suggests it from the title; go by what the activity covered too.
- An activity that fits more than one gets each flag, with AVMO first: "AVMO: LEGAL: Fitness to fly and the law".
- tag_college flags past entries (preview first, then apply what the user confirms). Entries that came from a provider can't be renamed, so the helper remembers those instead.
- college_cpd gives a year's flagged entries and hours for one college, lists entries that may be missing a flag, and with make true gives a PDF and a spreadsheet to send or copy from.
- A flag doesn't change the hours or the RACGP type, and RACGP stays the CPD home. Only quote a target where college_cpd gives a minimum; the rules can change, so the college's own word wins.`;

const FLAGS = COLLEGE_IDS.map((c) => COLLEGES[c].flag);
/** The flags a title starts with (AVMO and the colleges given), and what's left. */
export function splitFlags(title: string, colleges: readonly College[] = COLLEGE_IDS): { avmo: boolean; colleges: College[]; rest: string } {
  const use = colleges.map((c) => COLLEGES[c].flag), re = new RegExp(`^\\s*(${["AVMO", ...use].join("|").replace(/ /g, "\\s+")})\\s*:\\s*`, "i");
  const found = new Set<string>();
  let rest = String(title ?? ""), m;
  while ((m = re.exec(rest))) { found.add(m[1].toUpperCase().replace(/\s+/g, " ")); rest = rest.slice(m[0].length); }
  return { avmo: found.has("AVMO"), colleges: COLLEGE_IDS.filter((_c, i) => found.has(FLAGS[i])), rest: rest.trim() };
}
export const joinFlags = (avmo: boolean, colleges: readonly College[], rest: string) =>
  [...(avmo ? ["AVMO"] : []), ...COLLEGE_IDS.filter((c) => colleges.includes(c)).map((c) => COLLEGES[c].flag)].map((f) => `${f}: `).join("") + rest;

export const hasCollege = (title: string, c: College) => splitFlags(title).colleges.includes(c);
export function setCollege(title: string, c: College, on: boolean): string {
  const s = splitFlags(title);
  return joinFlags(s.avmo, on ? [...s.colleges, c] : s.colleges.filter((x) => x !== c), s.rest);
}
/** A title as it's saved: its flags in capitals and in order. Only the user's own colleges, so others' titles are left alone. */
export function normaliseTitle(title: string, colleges: readonly College[] = []): string {
  const s = splitFlags(title, colleges);
  return s.avmo || s.colleges.length ? joinFlags(s.avmo, s.colleges, s.rest) : String(title ?? "").trim();
}

/** Whole words in the title only. */
export function collegeLikelihood(title: string, c: College): { level: "likely" | "possible" | "unlikely"; matched: string[] } {
  const t = title.toLowerCase();
  const has = (w: string) => new RegExp(`(?<![a-z0-9])${w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![a-z0-9])`).test(t);
  const l = COLLEGES[c].likely.filter(has), p = COLLEGES[c].possible.filter(has);
  return l.length ? { level: "likely", matched: l } : p.length ? { level: "possible", matched: p } : { level: "unlikely", matched: [] };
}
