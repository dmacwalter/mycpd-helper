// A tiny text-only PDF writer (Helvetica, A4, wrapped lines, several pages),
// for documents written with the user, such as a 250-word reflection.

const W = 595.28, H = 841.89, MARGIN = 56, SIZE = 11, LEAD = 15, TITLE_SIZE = 14;

// Helvetica widths (per 1000 em) for printable ASCII; others use 556.
const WIDTHS: Record<string, number> = Object.fromEntries(
  " !\"#$%&'()*+,-./0123456789:;<=>?@ABCDEFGHIJKLMNOPQRSTUVWXYZ[\\]^_`abcdefghijklmnopqrstuvwxyz{|}~".split("").map((c, i) => [c, [
    278,278,355,556,556,889,667,191,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,278,278,584,584,584,556,1015,
    667,667,722,722,667,611,778,722,278,500,667,556,833,722,778,667,778,722,667,611,722,667,944,667,667,611,278,278,278,469,556,333,
    556,556,500,556,556,278,556,556,222,222,500,222,833,556,556,556,556,333,500,278,556,500,722,500,500,500,334,260,334,584][i]]));
const width = (s: string, size: number) => [...s].reduce((w, c) => w + (WIDTHS[c] ?? 556), 0) * size / 1000;

// What the built-in fonts can print is Latin-1, so accents, degrees and micro stay. Signs that
// change the meaning ("SpO2 \u2265 94%") are spelled out; anything still unprintable shows as "?".
const SPELLED: [RegExp, string][] = [[/\r\n?/g, "\n"], [/[\t\u00A0\u2000-\u200A\u202F]/g, " "], [/[\u200B-\u200D\uFEFF\u00AD]/g, ""], [/[\u2018\u2019]/g, "'"], [/[\u201C\u201D]/g, '"'],
  [/[\u2010-\u2015\u2212\u2022\u25CF]/g, "-"], [/\u2026/g, "..."], [/\u2265/g, ">="], [/\u2264/g, "<="], [/\u2260/g, "not equal to"], [/\u2248/g, "~"], [/\u2192/g, "->"],
  [/[\u2191]/g, "up "], [/[\u2193]/g, "down "], [/\u03BC/g, "\u00B5"], [/\u03B1/g, "alpha"], [/\u03B2/g, "beta"]];
const printable = (s: string) => SPELLED.reduce((t, [from, to]) => t.replace(from, to), s)
  .replace(/[^\x20-\x7E\xA1-\xFF\n]/gu, (ch) => ch.normalize("NFKD").replace(/\p{M}/gu, "").replace(/[^\x20-\x7E\xA1-\xFF]/gu, "?"));
/** One byte a character, so the offsets above hold. */
const latin1 = (s: string) => Uint8Array.from(s, (ch) => ch.charCodeAt(0)).buffer as ArrayBuffer;
const esc = (s: string) => s.replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");

function wrap(text: string, size: number, max: number): string[] {
  const out: string[] = [];
  for (const para of printable(text).split("\n")) {
    if (!para.trim()) { out.push(""); continue; }
    let line = "";
    for (const word of para.split(/\s+/)) {
      const next = line ? line + " " + word : word;
      if (width(next, size) <= max || !line) line = next;
      else { out.push(line); line = word; }
    }
    out.push(line);
  }
  return out;
}

export function textPdf(title: string, body: string): ArrayBuffer {
  const max = W - 2 * MARGIN;
  const lines: { text: string; size: number }[] = [
    ...wrap(title, TITLE_SIZE, max).map((t) => ({ text: t, size: TITLE_SIZE })),
    { text: "", size: SIZE },
    ...wrap(body, SIZE, max).map((t) => ({ text: t, size: SIZE })),
  ];
  const perPage = Math.floor((H - 2 * MARGIN) / LEAD);
  const pages: typeof lines[] = [];
  for (let i = 0; i < lines.length; i += perPage) pages.push(lines.slice(i, i + perPage));

  const objs: string[] = [];
  const add = (s: string) => { objs.push(s); return objs.length; };
  const catalog = add(""); const pagesObj = add(""); const font = add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>");
  const kids: number[] = [];
  for (const pg of pages) {
    let y = H - MARGIN;
    const ops = pg.map((l) => { const s = `BT /F1 ${l.size} Tf ${MARGIN} ${y.toFixed(2)} Td (${esc(l.text)}) Tj ET`; y -= LEAD; return s; }).join("\n");
    const content = add(`<< /Length ${ops.length} >>\nstream\n${ops}\nendstream`);
    kids.push(add(`<< /Type /Page /Parent ${pagesObj} 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /Font << /F1 ${font} 0 R >> >> /Contents ${content} 0 R >>`));
  }
  objs[catalog - 1] = `<< /Type /Catalog /Pages ${pagesObj} 0 R >>`;
  objs[pagesObj - 1] = `<< /Type /Pages /Kids [${kids.map((k) => `${k} 0 R`).join(" ")}] /Count ${kids.length} >>`;

  let pdf = "%PDF-1.4\n";
  const offsets: number[] = [];
  objs.forEach((o, i) => { offsets.push(pdf.length); pdf += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const xref = pdf.length;
  pdf += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n` + offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("");
  pdf += `trailer\n<< /Size ${objs.length + 1} /Root ${catalog} 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return latin1(pdf);
}

export const wordCount = (s: string) => (s.trim().match(/\S+/g) ?? []).length;

// ---------- A small layout writer for forms (logbooks, coversheets) ----------

type Op = string;
export class Doc {
  private pages: Op[][] = [];
  private ops: Op[] = [];
  y = 0;
  readonly left = 42; readonly right = W - 42;
  constructor(private footer = "") { this.newPage(); }

  newPage() {
    if (this.ops.length) this.pages.push(this.ops);
    this.ops = []; this.y = H - 48;
  }
  ensure(h: number) { if (this.y - h < 56) this.newPage(); }
  text(x: number, y: number, s: string, size = 10, bold = false) {
    this.ops.push(`BT /F${bold ? 2 : 1} ${size} Tf ${x.toFixed(2)} ${y.toFixed(2)} Td (${esc(printable(s))}) Tj ET`);
  }
  rule(y = this.y, x1 = this.left, x2 = this.right, w = 0.6) { this.ops.push(`${w} w ${x1.toFixed(2)} ${y.toFixed(2)} m ${x2.toFixed(2)} ${y.toFixed(2)} l S`); }
  box(x: number, y: number, w: number, h: number) { this.ops.push(`0.6 w ${x.toFixed(2)} ${y.toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)} re S`); }
  shade(x: number, y: number, w: number, h: number) { this.ops.push(`0.92 g ${x.toFixed(2)} ${y.toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)} re f 0 g`); }

  heading(s: string, size = 15) { this.ensure(size + 10); this.y -= size; this.text(this.left, this.y, s, size, true); this.y -= 10; }
  para(s: string, size = 10, bold = false) {
    for (const l of wrap(s, size * (bold ? 1.06 : 1), this.right - this.left)) { this.ensure(size + 4); this.y -= size + 3; this.text(this.left, this.y, l, size, bold); }
    this.y -= 4;
  }
  gap(h = 8) { this.y -= h; }

  /** Label/value pairs in a grid of boxes, `cols` per row. */
  fields(pairs: [string, string][], cols = 2) {
    const cw = (this.right - this.left) / cols, rh = 30;
    for (let i = 0; i < pairs.length; i += cols) {
      this.ensure(rh);
      pairs.slice(i, i + cols).forEach(([label, value], j) => {
        const x = this.left + j * cw;
        this.box(x, this.y - rh, cw, rh);
        this.text(x + 4, this.y - 10, label, 7.5, true);
        this.text(x + 4, this.y - 24, value || "", 10);
      });
      this.y -= rh;
    }
    this.y -= 8;
  }

  /** A table with wrapped cells; repeats the header on each new page. */
  table(head: string[], widths: number[], rows: string[][], opts: { size?: number; align?: ("l" | "r")[] } = {}) {
    const size = opts.size ?? 9, lead = size + 2.5, pad = 3;
    const total = widths.reduce((a, b) => a + b, 0), scale = (this.right - this.left) / total;
    const ws = widths.map((w) => w * scale);
    const drawRow = (cells: string[], bold: boolean, shaded: boolean) => {
      const lines = cells.map((c, i) => wrap(c ?? "", size * (bold ? 1.06 : 1), ws[i] - 2 * pad));
      const h = Math.max(...lines.map((l) => l.length)) * lead + 2 * pad;
      if (this.y - h < 56) { this.newPage(); if (!bold) drawRow(head, true, true); }
      let x = this.left;
      cells.forEach((_, i) => {
        if (shaded) this.shade(x, this.y - h, ws[i], h);
        this.box(x, this.y - h, ws[i], h);
        lines[i].forEach((l, k) => {
          const tx = opts.align?.[i] === "r" && !(bold && cells === head) ? x + ws[i] - pad - width(l, size) * (bold ? 1.06 : 1) : x + pad;
          this.text(tx, this.y - pad - size - k * lead + 1, l, size, bold);
        });
        x += ws[i];
      });
      this.y -= h;
    };
    drawRow(head, true, true);
    for (const r of rows) drawRow(r, r[0] === "Total", false);
    this.y -= 10;
  }

  /** A blank box for a signature, with a label. */
  signature(label: string) {
    this.ensure(48);
    this.text(this.left, this.y - 12, label, 9, true);
    this.box(this.left + 110, this.y - 40, 230, 36);
    this.y -= 48;
  }

  bytes(): ArrayBuffer {
    if (this.ops.length) this.pages.push(this.ops);
    const n = this.pages.length;
    const objs: string[] = [];
    const add = (s: string) => { objs.push(s); return objs.length; };
    const catalog = add(""); const pagesObj = add("");
    const f1 = add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>");
    const f2 = add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>");
    const kids: number[] = [];
    this.pages.forEach((ops, i) => {
      const foot = [`BT /F1 8 Tf ${this.left} 30 Td (${esc(printable(this.footer))}) Tj ET`, `BT /F1 8 Tf ${this.right - 50} 30 Td (Page ${i + 1} of ${n}) Tj ET`];
      const body = [...ops, ...foot].join("\n");
      const content = add(`<< /Length ${body.length} >>\nstream\n${body}\nendstream`);
      kids.push(add(`<< /Type /Page /Parent ${pagesObj} 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /Font << /F1 ${f1} 0 R /F2 ${f2} 0 R >> >> /Contents ${content} 0 R >>`));
    });
    objs[catalog - 1] = `<< /Type /Catalog /Pages ${pagesObj} 0 R >>`;
    objs[pagesObj - 1] = `<< /Type /Pages /Kids [${kids.map((k) => `${k} 0 R`).join(" ")}] /Count ${kids.length} >>`;
    let pdf = "%PDF-1.4\n";
    const offsets: number[] = [];
    objs.forEach((o, i) => { offsets.push(pdf.length); pdf += `${i + 1} 0 obj\n${o}\nendobj\n`; });
    const xref = pdf.length;
    pdf += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n` + offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("");
    pdf += `trailer\n<< /Size ${objs.length + 1} /Root ${catalog} 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
    return latin1(pdf);
  }
}
