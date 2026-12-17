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

// Map common typographic characters to WinAnsi so they print.
const ascii = (s: string) => s.replace(/[\u2018\u2019]/g, "'").replace(/[\u201C\u201D]/g, '"').replace(/[\u2013\u2014]/g, "-").replace(/\u2026/g, "...").replace(/[^\x20-\x7E\n]/g, "?");
const esc = (s: string) => s.replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");

function wrap(text: string, size: number, max: number): string[] {
  const out: string[] = [];
  for (const para of ascii(text).split("\n")) {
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
  return new TextEncoder().encode(pdf).buffer as ArrayBuffer;
}

export const wordCount = (s: string) => (s.trim().match(/\S+/g) ?? []).length;
