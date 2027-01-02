"""A tiny PDF writer (Helvetica, A4), ported from the Cloudflare helper's pdf.ts:
plain text documents (reflections) and simple forms (logbooks)."""
from __future__ import annotations

import re
import unicodedata

W, H = 595.28, 841.89
_CHARS = " !\"#$%&'()*+,-./0123456789:;<=>?@ABCDEFGHIJKLMNOPQRSTUVWXYZ[\\]^_`abcdefghijklmnopqrstuvwxyz{|}~"
_WID = [278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556, 1015,
        667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556, 333,
        556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584]
WIDTHS = dict(zip(_CHARS, _WID))


def width(s: str, size: float) -> float:
    return sum(WIDTHS.get(c, 556) for c in s) * size / 1000


# What the built-in fonts can print is Latin-1, so accents, degrees and micro stay. Signs that
# change the meaning ("SpO2 \u2265 94%") are spelled out; anything still unprintable shows as "?".
_SPELLED = [("\r\n?", "\n"), ("[\t\u00a0\u2000-\u200a\u202f]", " "), ("[\u200b-\u200d\ufeff\u00ad]", ""), ("[\u2018\u2019]", "'"), ("[\u201c\u201d]", '"'),
            ("[\u2010-\u2015\u2212\u2022\u25cf]", "-"), ("\u2026", "..."), ("\u2265", ">="), ("\u2264", "<="), ("\u2260", "not equal to"), ("\u2248", "~"), ("\u2192", "->"),
            ("\u2191", "up "), ("\u2193", "down "), ("\u03bc", "\u00b5"), ("\u03b1", "alpha"), ("\u03b2", "beta")]


def printable(s: str) -> str:
    for a, b in _SPELLED:
        s = re.sub(a, b, s)

    def plain(m: re.Match) -> str:
        t = "".join(c for c in unicodedata.normalize("NFKD", m[0]) if not unicodedata.category(c).startswith("M"))
        return re.sub(r"[^\x20-\x7e\xa1-\xff]", "?", t)
    return re.sub(r"[^\x20-\x7e\xa1-\xff\n]", plain, s)


def esc(s: str) -> str:
    return s.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")


def wrap(text: str, size: float, maxw: float) -> list[str]:
    out = []
    for para in printable(text or "").split("\n"):
        if not para.strip():
            out.append("")
            continue
        line = ""
        for word in para.split():
            nxt = f"{line} {word}" if line else word
            if width(nxt, size) <= maxw or not line:
                line = nxt
            else:
                out.append(line)
                line = word
        out.append(line)
    return out


def _assemble(pages: list[list[str]], footer: str = "", size: tuple[float, float] = (W, H)) -> bytes:
    objs: list[str] = []

    def add(s: str) -> int:
        objs.append(s)
        return len(objs)

    catalog, pages_obj = add(""), add("")
    f1 = add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>")
    f2 = add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>")
    kids = []
    n = len(pages)
    for i, ops in enumerate(pages):
        foot = [f"BT /F1 8 Tf 42 30 Td ({esc(printable(footer))}) Tj ET", f"BT /F1 8 Tf {W - 92:.2f} 30 Td (Page {i + 1} of {n}) Tj ET"] if footer else []
        body = "\n".join(ops + foot)
        content = add(f"<< /Length {len(body)} >>\nstream\n{body}\nendstream")
        kids.append(add(f"<< /Type /Page /Parent {pages_obj} 0 R /MediaBox [0 0 {size[0]} {size[1]}] /Resources << /Font << /F1 {f1} 0 R /F2 {f2} 0 R >> >> /Contents {content} 0 R >>"))
    objs[catalog - 1] = f"<< /Type /Catalog /Pages {pages_obj} 0 R >>"
    objs[pages_obj - 1] = f"<< /Type /Pages /Kids [{' '.join(f'{k} 0 R' for k in kids)}] /Count {len(kids)} >>"
    pdf = "%PDF-1.4\n"
    offsets = []
    for i, o in enumerate(objs):
        offsets.append(len(pdf))
        pdf += f"{i + 1} 0 obj\n{o}\nendobj\n"
    xref = len(pdf)
    pdf += f"xref\n0 {len(objs) + 1}\n0000000000 65535 f \n" + "".join(f"{o:010d} 00000 n \n" for o in offsets)
    pdf += f"trailer\n<< /Size {len(objs) + 1} /Root {catalog} 0 R >>\nstartxref\n{xref}\n%%EOF\n"
    return pdf.encode("latin-1")


def overlay_pdf(items: list[tuple[float, float, str, float, bool]], size: tuple[float, float] = (W, H)) -> bytes:
    """One page of text placed at exact points (x, y, text, font size, bold), for stamping onto a form."""
    return _assemble([[f"BT /F{2 if b else 1} {s} Tf {x:.2f} {y:.2f} Td ({esc(printable(t))}) Tj ET" for x, y, t, s, b in items]], size=size)


def text_pdf(title: str, body: str) -> bytes:
    margin, size, lead, tsize = 56, 11, 15, 14
    maxw = W - 2 * margin
    lines = [(t, tsize) for t in wrap(title, tsize, maxw)] + [("", size)] + [(t, size) for t in wrap(body, size, maxw)]
    per = int((H - 2 * margin) // lead)
    pages = []
    for i in range(0, len(lines), per):
        y, ops = H - margin, []
        for t, s in lines[i:i + per]:
            ops.append(f"BT /F1 {s} Tf {margin} {y:.2f} Td ({esc(t)}) Tj ET")
            y -= lead
        pages.append(ops)
    return _assemble(pages)


def word_count(s: str) -> int:
    return len((s or "").split())


class Doc:
    """Layout writer for forms: headings, paragraphs, field boxes, tables."""

    left, right = 42.0, W - 42.0

    def __init__(self, footer: str = ""):
        self.footer = footer
        self.pages: list[list[str]] = []
        self.ops: list[str] = []
        self.y = H - 48

    def new_page(self):
        if self.ops:
            self.pages.append(self.ops)
        self.ops, self.y = [], H - 48

    def ensure(self, h: float):
        if self.y - h < 56:
            self.new_page()

    def text(self, x, y, s, size=10, bold=False):
        self.ops.append(f"BT /F{2 if bold else 1} {size} Tf {x:.2f} {y:.2f} Td ({esc(printable(s))}) Tj ET")

    def box(self, x, y, w, h):
        self.ops.append(f"0.6 w {x:.2f} {y:.2f} {w:.2f} {h:.2f} re S")

    def shade(self, x, y, w, h):
        self.ops.append(f"0.92 g {x:.2f} {y:.2f} {w:.2f} {h:.2f} re f 0 g")

    def heading(self, s, size=15):
        self.ensure(size + 10)
        self.y -= size
        self.text(self.left, self.y, s, size, True)
        self.y -= 10

    def para(self, s, size=10, bold=False):
        for line in wrap(s, size * (1.06 if bold else 1), self.right - self.left):
            self.ensure(size + 4)
            self.y -= size + 3
            self.text(self.left, self.y, line, size, bold)
        self.y -= 4

    def fields(self, pairs, cols=2):
        cw, rh = (self.right - self.left) / cols, 30
        for i in range(0, len(pairs), cols):
            self.ensure(rh)
            for j, (label, value) in enumerate(pairs[i:i + cols]):
                x = self.left + j * cw
                self.box(x, self.y - rh, cw, rh)
                self.text(x + 4, self.y - 10, label, 7.5, True)
                self.text(x + 4, self.y - 24, value or "", 10)
            self.y -= rh
        self.y -= 8

    def table(self, head, widths, rows, size=9, align=None):
        lead, pad = size + 2.5, 3
        scale = (self.right - self.left) / sum(widths)
        ws = [w * scale for w in widths]

        def draw(cells, is_head, bold):
            lines = [wrap(c or "", size * (1.06 if bold else 1), ws[i] - 2 * pad) for i, c in enumerate(cells)]
            h = max(len(x) for x in lines) * lead + 2 * pad
            if self.y - h < 56:
                self.new_page()
                if not is_head:
                    draw(head, True, True)
            x = self.left
            for i in range(len(cells)):
                if is_head:
                    self.shade(x, self.y - h, ws[i], h)
                self.box(x, self.y - h, ws[i], h)
                for k, line in enumerate(lines[i]):
                    right = align and align[i] == "r" and not is_head
                    tx = x + ws[i] - pad - width(line, size) * (1.06 if bold else 1) if right else x + pad
                    self.text(tx, self.y - pad - size - k * lead + 1, line, size, bold)
                x += ws[i]
            self.y -= h

        draw(head, True, True)
        for r in rows:
            draw(r, False, r[0] == "Total")
        self.y -= 10

    def signature(self, label):
        self.ensure(48)
        self.text(self.left, self.y - 12, label, 9, True)
        self.box(self.left + 110, self.y - 40, 230, 36)
        self.y -= 48

    def bytes(self) -> bytes:
        if self.ops:
            self.pages.append(self.ops)
            self.ops = []
        return _assemble(self.pages, self.footer)
