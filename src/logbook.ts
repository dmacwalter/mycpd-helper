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
