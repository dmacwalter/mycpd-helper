// Year-end AVMO logbooks and declarations, as PDFs, from the user's AVMO
// entries. Two layouts: IAM (Defence, Institute of Aviation Medicine) and AHS
// (the Serco/Bupa aviation health services forms). Personal details are passed
// in for this one document and never saved. Signatures are left blank.

import { Doc } from "./pdf";
import { iamMinimums, type Role } from "./rules";

export interface LogRow { date: string; title: string; description?: string; EA: number; RP: number; MO: number }
export interface Person { family_name?: string; given_names?: string; pmkeys?: string; rank?: string; unit?: string }

const dmy = (d: string) => (d ? `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}` : "");
const h = (n: number) => (n ? String(n) : "0");
export const totalsOf = (rows: LogRow[]) => {
  const t = { EA: 0, RP: 0, MO: 0 };
  for (const r of rows) { t.EA += r.EA; t.RP += r.RP; t.MO += r.MO; }
  return { ...t, RP_MO: t.RP + t.MO, total: t.EA + t.RP + t.MO };
};

const MARK = "OFFICIAL: Sensitive // Personal Privacy";

export function iamPdf(year: number, role: Role, p: Person, rows: LogRow[], signedOn = ""): ArrayBuffer {
  const t = totalsOf(rows);
  const min = iamMinimums(role);
  const d = new Doc(`${MARK}. AVMO CPD ${year}. From RACGP myCPD via CPD helper.`);
  d.para(MARK, 8, true);
  d.heading(`AVMO Continuing Professional Development Coversheet ${year}`);
  d.para("Institute of Aviation Medicine (IAM). The same information as the IAM coversheet and log templates.", 9);
  d.fields([["PMKeyS", p.pmkeys ?? ""], ["Rank or Title", p.rank ?? ""], ["Family Name", p.family_name ?? ""], ["Given Name(s)", p.given_names ?? ""], ["Unit", p.unit ?? ""], ["AVMO Role", role === "MO" ? "" : role]], 2);
  d.heading("CPD Requirements", 11);
  d.table(["", "SAVMO", "AVMO / RAVMO"], [2, 3, 3], [
    ["Total", "50 h", "15 h"],
    ["Educational Activities (EA)", "at least 12.5 h", "at least 5 h"],
    ["Reviewing Performance (RP) and Measuring Outcomes (MO)", "at least 25 h combined, at least 5 h in each", "at least 7 h combined, at least 2 h in each"],
  ], { size: 8.5 });
  d.heading("CPD Summary", 11);
  d.table(["Category", "Hours claimed", "Minimum"], [4, 2, 2], [
    ["Educational Activities (EA)", h(t.EA), String(min.EA)],
    ["Reviewing Performance (RP)", h(t.RP), String(min.RP)],
    ["Measuring Outcomes (MO)", h(t.MO), String(min.MO)],
    ["Combined total RP/MO", h(t.RP_MO), String(min.RP_MO)],
    ["Total", h(t.total), String(min.total)],
  ], { align: ["l", "r", "r"] });
  d.heading("Member's declaration", 11);
  d.para("I confirm that I have completed the CPD activities per the attached log, and can provide evidence of the activities upon request.");
  d.signature("Signature");
  d.fields([["Date", signedOn ? dmy(signedOn) : ""]], 2);
  d.para("Attach the log and email to iamavmocpdcompliance@resources.defence.gov.au. Do not send evidence of individual activities.", 9);
  d.newPage();
  d.para(MARK, 8, true);
  d.heading(`AVMO CPD Log ${year}`);
  d.fields([["Family Name", p.family_name ?? ""], ["Given Name(s)", p.given_names ?? ""], ["PMKeyS", p.pmkeys ?? ""], ["AVMO Role", role === "MO" ? "" : role]], 2);
  d.table(["Date", "Activity description", "EA h", "RP h", "MO h"], [1.3, 6, 0.8, 0.8, 0.8],
    [...rows.map((r) => [dmy(r.date), r.description ? `${r.title}. ${r.description}` : r.title, h(r.EA), h(r.RP), h(r.MO)]),
      ["Total", "", h(t.EA), h(t.RP), h(t.MO)]],
    { align: ["l", "l", "r", "r", "r"] });
  return d.bytes();
}

export function ahsPdf(year: number, name: string, rows: LogRow[], signedOn = ""): ArrayBuffer {
  const t = totalsOf(rows);
  const d = new Doc(`AVMO CPD ${year}, ${name}. From RACGP myCPD via CPD helper.`);
  d.heading(`AVMO CPD Coversheet ${year}`);
  d.para("Aviation health services (Serco and Bupa) layout.", 9);
  d.fields([["Name", name], ["Date", signedOn ? dmy(signedOn) : ""]], 2);
  d.heading("CPD Summary", 11);
  d.table(["Activity", "Hours claimed"], [5, 2], [
    ["Education Activity (EA)", h(t.EA)], ["Reviewing Performance (RP)", h(t.RP)], ["Measuring Outcomes (MO)", h(t.MO)], ["Total hours", h(t.total)],
  ], { align: ["l", "r"] });
  d.para("Required each year: 15 h in total. EA at least 5 h; RP at least 2 h; MO at least 2 h; RP and MO together at least 7 h; the remaining 3 h from any category.", 9);
  d.heading("AVMO Declaration", 11);
  d.para("I confirm that I have completed the required AVMO CPD activities documented in the coversheet and log, and that supporting evidence will be made available upon request if required.");
  d.signature("Signature");
  d.fields([["Date", signedOn ? dmy(signedOn) : ""]], 2);
  d.para("Further evidence (certificates, reflection logs) is only needed if you are selected for audit.", 9);
  d.newPage();
  d.heading(`AVMO CPD Log ${year}`);
  d.fields([["Name", name], ["CPD period", `01/${year} to 12/${year}`]], 2);
  d.table(["Date", "Activity title & description", "EA hours", "RP hours", "MO hours"], [1.3, 6, 0.9, 0.9, 0.9],
    [...rows.map((r) => [dmy(r.date), r.description ? `${r.title}. ${r.description}` : r.title, h(r.EA), h(r.RP), h(r.MO)]),
      ["Total", "", h(t.EA), h(t.RP), h(t.MO)]],
    { align: ["l", "l", "r", "r", "r"] });
  return d.bytes();
}

// ---------- ACAsM ----------
// A CPD summary for the Australasian College of Aerospace Medicine: annual
// (to key into the member portal, which is the official lodgement) or the
// last few years (to attach to a Fellowship application). Hours by EA/RP/MO
// with each row marked aerospace-specific or not, and the ACAsM activity-list
// item where Claude mapped one with the user.

export interface AcasmRow extends LogRow { year: number; aerospace: boolean; code?: string; notes?: string }

export const acasmCsv = (rows: AcasmRow[]) => {
  const q = (s: string) => `"${String(s ?? "").replace(/"/g, '""')}"`;
  // Same order as the portal's Submit Activity form, then two helper columns.
  const lines = [["Category", "Activity Code", "Date", "Activity Name", "EA", "MO", "RP", "Notes", "Aerospace-specific", "CPD year"].map(q).join(",")];
  for (const r of rows) lines.push(["Endorsed", r.code ?? "", dmy(r.date), r.description ? `${r.title}. ${r.description}` : r.title, h(r.EA), h(r.MO), h(r.RP), r.notes ?? "", r.aerospace ? "Yes" : "No", String(r.year)].map(q).join(","));
  return lines.join("\r\n") + "\r\n";
};

export function acasmPdf(years: number[], status: string, name: string, rows: AcasmRow[], min: { total: number; EA: number; RP: number; MO: number; RP_MO: number }, pdp: Record<number, string | null>, signedOn = ""): ArrayBuffer {
  const span = years.length > 1 ? `${years[0]} to ${years[years.length - 1]}` : String(years[0]);
  const d = new Doc(`ACAsM CPD summary ${span}${name ? `, ${name}` : ""}. From RACGP myCPD via CPD helper.`);
  d.heading(`ACAsM CPD Summary ${span}`);
  d.para("Australasian College of Aerospace Medicine. Hours from RACGP myCPD; aerospace-specific entries are those titled \"AVMO: \" or tagged in the helper. Activity codes are the ones the ACAsM portal offers.", 9);
  d.fields([["Name", name], ["ACAsM standing", status], ["Period", years.length > 1 ? `01/${years[0]} to 12/${years[years.length - 1]}` : `01/${years[0]} to 12/${years[0]}`], ["Date", signedOn ? dmy(signedOn) : ""]], 2);
  d.heading("Summary by year", 11);
  const sumRows: string[][] = [];
  for (const y of years) {
    const r = rows.filter((x) => x.year === y);
    const t = totalsOf(r);
    const aero = totalsOf(r.filter((x) => x.aerospace)).total;
    const share = t.total ? Math.round((aero / t.total) * 100) : 0;
    sumRows.push([String(y), h(t.EA), h(t.RP), h(t.MO), h(t.total), `${h(aero)} (${share}%)`, pdp[y] ? "Yes" : "No"]);
  }
  d.table(["Year", "EA", "RP", "MO", "Total", "Aerospace-specific", "PDP"], [1, 1, 1, 1, 1, 2, 1], sumRows, { align: ["l", "r", "r", "r", "r", "r", "l"] });
  d.para(`Minimum each year: ${min.total} h. EA at least ${min.EA} h; RP and MO together at least ${min.RP_MO} h, with at least ${min.RP} h in each; at least 50% aerospace-specific; an annual professional development plan and self-evaluation.`, 9);
  d.heading("Declaration", 11);
  d.para("I declare that the CPD activities summarised here were undertaken as listed, and that I can provide evidence of the aerospace-relevant activities if selected for audit.");
  d.signature("Signature");
  for (const y of years) {
    const r = rows.filter((x) => x.year === y);
    if (!r.length) continue;
    const t = totalsOf(r);
    d.newPage();
    d.heading(`CPD activities ${y}`);
    d.table(["Date", "Activity Code", "Activity Name", "EA", "MO", "RP", "Aero"], [1.2, 2.4, 4.4, 0.6, 0.6, 0.6, 0.6],
      [...r.map((x) => [dmy(x.date), x.code ?? "", x.description ? `${x.title}. ${x.description}` : x.title, h(x.EA), h(x.MO), h(x.RP), x.aerospace ? "Y" : ""]),
        ["Total", "", "", h(t.EA), h(t.MO), h(t.RP), ""]],
      { align: ["l", "l", "l", "r", "r", "r", "l"], size: 8 });
  }
  return d.bytes();
}

// ---------- other colleges (colleges.ts) ----------

export const collegeCsv = (rows: LogRow[]) => {
  const q = (s: string) => `"${s.replace(/"/g, '""')}"`, t = totalsOf(rows), line = (date: string, title: string, r: { EA: number; RP: number; MO: number }) => [date, title, h(r.EA), h(r.RP), h(r.MO), h(r.EA + r.RP + r.MO)].map(q).join(",");
  return [["Date", "Activity", "EA", "RP", "MO", "Total hours"].map(q).join(","), ...rows.map((r) => line(dmy(r.date), r.title, r)), line("", "Total", t)].join("\r\n") + "\r\n";
};

export function collegePdf(year: number, covers: string, name: string, rows: LogRow[]): ArrayBuffer {
  const t = totalsOf(rows), d = new Doc(`CPD in ${covers} ${year}${name ? `, ${name}` : ""}. From RACGP myCPD via CPD helper.`);
  d.heading(`CPD in ${covers}, ${year}`);
  d.para("Taken from RACGP myCPD. EA is educational activities, RP is reviewing performance and MO is measuring outcomes.", 9);
  d.fields([["Name", name], ["Period", `01/01/${year} to 31/12/${year}`]], 2);
  d.table(["Date", "Activity", "EA", "RP", "MO", "Total"], [1.3, 6, 0.7, 0.7, 0.7, 0.8],
    [...rows.map((r) => [dmy(r.date), r.title, h(r.EA), h(r.RP), h(r.MO), h(r.EA + r.RP + r.MO)]), ["Total", "", h(t.EA), h(t.RP), h(t.MO), h(t.total)]],
    { align: ["l", "l", "r", "r", "r", "r"] });
  return d.bytes();
}
