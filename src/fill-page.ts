// The fill page: fills the official year-end forms in the user's own browser,
// for people whose Claude can't download from this helper (Claude's free plan may
// not let you add websites). It also adds rows to an ACAsM registrar's log book
// (where own is set), so the applicants listed in it never leave their device.
// The Home Assistant version serves that same page (see scripts/export-rules.mts). It runs the same fill_forms.py that Claude would, on
// Python for the browser (Pyodide). Filling them here in the Worker isn't an
// option: Cloudflare's free plan allows 10 ms of processing per request.
//
// Python and pypdf come through this Worker, so those sites learn nothing about
// the user, and the browser checks each file against the hash below.

import { getFillPage, type FillPage } from "./store";

const PYODIDE = "https://cdn.jsdelivr.net/npm/pyodide@314.0.8/";
export const LIBRARY: Record<string, { from: string; hash: string }> = {
  "pyodide.js": { from: PYODIDE, hash: "sha384-0Tw0jFeRF+UzB1HbzjzDi5ZNMyMclQPHmYkEquv9V+lAj/rZBHxu1c35Uq28kDPo" },
  "pyodide.asm.mjs": { from: PYODIDE, hash: "sha384-zZV4ZBUhsbFzcmaHqwfipWI/BS8YH7Duesu1Rrtyx1HRqFAyz+Mt/HRiMtNyWdwU" },
  "pyodide.asm.wasm": { from: PYODIDE, hash: "sha384-L3e25SSwmf8Q0I8qcgGD/PNkK1wyivO8lWFSko3xXQZ8uLNcYkZXJlX8LU3oVH/o" },
  "python_stdlib.zip": { from: PYODIDE, hash: "sha384-ShW1Tjb4ytDLumQGuwRa/PTLxHcN6agBzp2wIRZSJNK8tEt2QMRDnG69N58KhHqM" },
  "pyodide-lock.json": { from: PYODIDE, hash: "sha384-o8SQQvpVlZnOl04+3dFTJipKxul9GbViVusA379wlOrfHSgxbzt0yPiqCTxOiYES" },
  "pypdf-6.1.3-py3-none-any.whl": { from: "https://files.pythonhosted.org/packages/fa/ed/494fd0cc1190a7c335e6958eeaee6f373a281869830255c2ed4785dac135/", hash: "sha256-6wSRleRvAU/BVfVm+iDgnXDUZGqYkRZKwl+gy8/NvLU=" },
};
const LIB = "/fill-lib/";

/** Answers /fill/<id> and /fill-lib/<file>; null for any other address. */
export async function fillRoutes(request: Request, kv: KVNamespace, page: (body: string, status?: number, headers?: Headers) => Response): Promise<Response | null> {
  const { pathname } = new URL(request.url);
  if (request.method !== "GET") return null;
  if (pathname.startsWith(LIB)) {
    const name = pathname.slice(LIB.length), lib = Object.hasOwn(LIBRARY, name) ? LIBRARY[name] : null;
    if (!lib) return new Response("Not found", { status: 404 });
    const r = await fetch(lib.from + name);
    if (!r.ok) return new Response("Unavailable", { status: 502 });
    const out = new Response(r.body, r); // passed straight through, still compressed
    out.headers.set("Cache-Control", "public, max-age=31536000, immutable");
    out.headers.delete("Set-Cookie");
    return out;
  }
  const id = /^\/fill\/([\w-]+)$/.exec(pathname)?.[1];
  if (!id) return null;
  const f = await getFillPage(kv, id);
  if (!f) return page("<h1>Link expired</h1><p>This page has expired. Ask Claude for a new link.</p>", 404);
  const nonce = crypto.randomUUID();
  return page(body(f, nonce, JSON.stringify({ ...f, lib: LIBRARY }).replace(/</g, "\\u003c")), 200, new Headers({
    "Content-Security-Policy": `default-src 'none'; script-src 'nonce-${nonce}' 'self' 'wasm-unsafe-eval'; connect-src 'self'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`,
    "Referrer-Policy": "no-referrer", "X-Content-Type-Options": "nosniff",
  }));
}

export const body = (f: Pick<FillPage, "title" | "own">, nonce: string, data: string, lib = LIB) => `<h1>${f.title.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)}</h1>
<p>This page fills in the official ${f.own ? "log book" : "forms"} here, in your own browser. The first time takes up to a minute.</p>
<p id="status" role="status">Starting…</p>
<div id="files"></div><ul id="checks"></ul>
${f.own ? `<p id="fresh" hidden><button type="button">Start a new log book</button></p>\n` : ""}<details id="own"><summary>${f.own ? "Choose my log book" : "Use blank forms I already have"}</summary>
<p>${f.own ?? "Choose the blank coversheet and the blank log together."}</p><input type="file" id="mine" multiple accept="${f.own ? ".xlsx" : ".pdf,.docx"}"></details>
<p class="note">${f.own ? "Check every row before you use it. The filled log book and the one you choose" : "Check every page, then sign and date them yourself. The filled forms"} never leave this device unless you send them. This link works for an hour.</p>
<script nonce="${nonce}">
const F = ${data}, LIB = ${JSON.stringify(lib)};
${CLIENT}
</script>`;

const CLIENT = String.raw`
const $ = (id) => document.getElementById(id), say = (t) => { $("status").textContent = t; };
const PYPDF = Object.keys(F.lib).find((n) => n.endsWith(".whl"));
const lib = async (n) => {
  const r = await fetch(LIB + n, { integrity: F.lib[n].hash });
  if (!r.ok) throw new Error("Couldn't load " + n);
  return r.arrayBuffer();
};
let python;
const start = () => python ??= (async () => {
  await Promise.all(Object.keys(F.lib).map(lib)); // checks each file; Python then loads them from the browser's cache
  await new Promise((ok, no) => {
    const s = document.createElement("script");
    s.src = LIB + "pyodide.js"; s.integrity = F.lib["pyodide.js"].hash; s.onload = ok; s.onerror = () => no(new Error("Couldn't load Python"));
    document.head.append(s);
  });
  const py = await loadPyodide({ indexURL: new URL(LIB, location.href).href });
  py.unpackArchive(await lib(PYPDF), "wheel", { extractDir: "/home/pyodide/lib" });
  return py;
})();
const get = async (link) => {
  const r = await fetch(new URL(link).pathname);
  if (!r.ok) throw new Error("This page has expired. Ask Claude for a new link.");
  return new Uint8Array(await r.arrayBuffer());
};
function show(name, data) {
  const type = name.endsWith(".pdf") ? "application/pdf" : "application/vnd.openxmlformats-officedocument." + (name.endsWith(".xlsx") ? "spreadsheetml.sheet" : "wordprocessingml.document");
  const file = new File([data], name, { type }), p = document.createElement("p"), a = document.createElement("a");
  a.href = URL.createObjectURL(file); a.download = name; a.textContent = "Save " + name; a.style.overflowWrap = "anywhere"; p.append(a);
  if (navigator.canShare?.({ files: [file] })) {
    const b = document.createElement("button");
    b.type = "button"; b.textContent = "Share"; b.style.marginLeft = ".75rem";
    b.onclick = () => navigator.share({ files: [file] }).catch(() => {});
    p.append(b);
  }
  $("files").append(p);
}
let runs = 0;
const lock = (on) => { for (const x of document.querySelectorAll("#mine, #fresh button")) x.disabled = on; };
async function fill(blanks) {
  $("files").replaceChildren(); $("checks").replaceChildren(); lock(true);
  try {
    say("Loading Python (about 13 MB the first time)…");
    const [py, script] = await Promise.all([start(), get(F.script)]);
    say(F.own ? "Filling the log book…" : "Filling the forms…");
    const dir = "/home/pyodide/run" + ++runs;
    py.FS.mkdir(dir);
    py.FS.writeFile(dir + "/fill_forms.py", script);
    for (const b of blanks) py.FS.writeFile(dir + "/" + b.name.replace(/[\\/]/g, "_"), b.data ?? await get(b.link));
    const out = py.runPython(` + "`" + String.raw`
import contextlib, io, os, runpy, sys
sys.path.insert(0, "/home/pyodide/lib"); os.chdir("${"$"}{dir}"); sys.argv = ["fill_forms.py"]
_o = io.StringIO()
with contextlib.redirect_stdout(_o):
    try:
        runpy.run_path("fill_forms.py", run_name="__main__")
    except SystemExit:
        pass
_o.getvalue()` + "`" + String.raw`);
    const made = py.FS.analyzePath(dir + "/filled").exists ? py.FS.readdir(dir + "/filled").filter((n) => !n.startsWith(".")) : [];
    for (const n of made) show(n, py.FS.readFile(dir + "/filled/" + n));
    for (const line of out.split("\n").filter((l) => l && !/^(Made|Log pages)/.test(l))) {
      const li = document.createElement("li"); li.textContent = line; $("checks").append(li);
    }
    say(made.length ? F.own ? "Done. Save the new copy, look through it, then keep it as your log book: type your pilot medicals into it, and choose it here next time." : "Done. Save both files, then look through them." : "Nothing was filled.");
    if (!made.length) $("own").open = true;
  } catch (e) {
    console.error(e);
    say("That didn't work: " + (String(e.message || e).trim().split("\n").pop()) + " Reload the page to try again, or tell Claude what it says here.");
  }
  lock(false);
}
$("mine").onchange = async (e) => fill(await Promise.all([...e.target.files].map(async (f) => ({ name: f.name, data: new Uint8Array(await f.arrayBuffer()) }))));
if (F.own) {
  $("own").open = true;
  if (F.blanks.length) { $("fresh").hidden = false; $("fresh").firstChild.onclick = () => fill(F.blanks); }
  say(F.blanks.length ? "Already have a log book? Choose it below, and everything in it is kept. If not, start a new one." : "Choose your log book below. Everything already in it is kept.");
} else if (F.blanks.length) fill(F.blanks);
else { $("own").open = true; say("No blank forms were found for this year. Choose your own copies below."); }
`;
