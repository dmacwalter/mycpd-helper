"""Short-lived links served by Home Assistant itself, each behind its own
random token (never the user's Home Assistant token):

- /api/mycpd/upload/<token>: evidence for one myCPD entry. Claude's sandbox
  can PUT the file there (curl -T), or the user opens it on a phone and picks
  the file. One file, one use, 15 minutes. mycpd.attach_uploads then checks
  it, puts it in myCPD and deletes it here.
- /api/mycpd/file/<token>/<name>: a generated form, statement or backup, for
  an hour, so Claude can fetch it to show or check it.
- /api/mycpd/fill/<token>: a page, for an hour, that adds rows to an ACAsM
  registrar's log book, or fills one of the College's forms, in their own
  browser. The log book or form is never sent here.

Only the entry key and file name are logged, never file content."""
from __future__ import annotations

import functools
import hashlib
import html
import json
import logging
import re
import secrets
import time
from dataclasses import dataclass, field
from pathlib import Path

from aiohttp import ClientError, ClientTimeout, web
from homeassistant.components.http import HomeAssistantView
from homeassistant.core import HomeAssistant
from homeassistant.helpers.aiohttp_client import async_get_clientsession
from homeassistant.helpers.network import NoURLAvailableError, get_url

from .const import DOMAIN, DOWNLOAD_TTL, FOLDER, MAX_BYTES, UPLOAD_TTL

_LOG = logging.getLogger(__name__)
TYPES = {"pdf": "application/pdf", "jpg": "image/jpeg", "jpeg": "image/jpeg", "png": "image/png", "heic": "image/heic",
         "docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document"}
MAGIC = {"pdf": [b"%PDF-"], "jpg": [b"\xff\xd8\xff"], "jpeg": [b"\xff\xd8\xff"], "png": [b"\x89PNG"], "docx": [b"PK\x03\x04"], "heic": [b"ftyp"]}
STALE = 3600  # half-finished uploads are cleared after an hour


@dataclass
class Upload:
    token: str
    entry_id: str
    key: str
    title: str
    filename: str
    expected_size: int | None
    expires: float
    path: Path
    chunks: dict[int, bytes] = field(default_factory=dict)
    storing: bool = False  # one upload at a time, so a second can't replace the first
    received: bool = False
    sha256: str | None = None


@dataclass
class Download:
    path: Path
    name: str
    expires: float


@dataclass
class Page:
    kind: str  # log or form
    title: str
    files: dict[str, bytes]  # kept in memory only
    expires: float


class Links:
    def __init__(self, hass: HomeAssistant):
        self.hass = hass
        self.uploads: dict[str, Upload] = {}
        self.downloads: dict[str, Download] = {}
        self.pages: dict[str, Page] = {}
        self.folder = Path(hass.config.path(FOLDER, "uploads"))

    def base_url(self) -> tuple[str | None, str | None]:
        try:
            return get_url(self.hass, allow_internal=False, prefer_external=True), None
        except NoURLAvailableError:
            try:
                return get_url(self.hass), "Home Assistant has no external address set (Settings, System, Network), so this link only works on the home network."
            except NoURLAvailableError:
                return None, "Home Assistant has no address set (Settings, System, Network), so no link can be made."

    def new_upload(self, entry_id: str, key: str, title: str, filename: str, size: int | None) -> Upload:
        self.cleanup()
        token = secrets.token_urlsafe(24)
        ext = filename.rsplit(".", 1)[-1].lower() if "." in filename else "bin"
        u = Upload(token, entry_id, key, title, filename, size, time.time() + UPLOAD_TTL, self.folder / f"{token}.{ext}")
        self.uploads[token] = u
        _LOG.info("Upload link made for %s (%s)", key, filename)
        return u

    def new_download(self, path: Path) -> str:
        self.cleanup()
        token = secrets.token_urlsafe(24)
        self.downloads[token] = Download(path, path.name, time.time() + DOWNLOAD_TTL)
        return token

    def new_page(self, kind: str, title: str, files: dict[str, bytes]) -> str:
        self.cleanup()
        token = secrets.token_urlsafe(24)
        self.pages[token] = Page(kind, title, files, time.time() + DOWNLOAD_TTL)
        return token

    def cleanup(self) -> None:
        now = time.time()
        for t, u in list(self.uploads.items()):
            if (not u.received and now > u.expires) or now > u.expires + STALE:
                self.uploads.pop(t)
                self._rm(u.path)
        for t, d in list(self.downloads.items()):
            if now > d.expires:
                self.downloads.pop(t)
        for t, g in list(self.pages.items()):
            if now > g.expires:
                self.pages.pop(t)

    @staticmethod
    def _rm(p: Path) -> None:
        try:
            p.unlink()
        except OSError:
            pass

    def drop(self, token: str) -> None:
        u = self.uploads.pop(token, None)
        if u:
            self._rm(u.path)

    async def store(self, u: Upload, data: bytes, filename: str) -> bool:
        """Keep a checked file. False if another upload to this link got there first."""
        if u.received or u.storing:
            return False
        u.storing = True
        path = self.folder / f"{u.token}.{filename.rsplit('.', 1)[-1].lower()}"

        def write() -> None:
            self.folder.mkdir(parents=True, exist_ok=True)
            path.write_bytes(data)
        try:
            await self.hass.async_add_executor_job(write)
        finally:
            u.storing = False
        u.filename, u.path = filename, path
        u.received, u.sha256 = True, hashlib.sha256(data).hexdigest()
        _LOG.info("Upload received for %s (%s, %d bytes)", u.key, u.filename, len(data))
        return True


def check_file(filename: str, data: bytes) -> str | None:
    """Why this file can't go to myCPD, or None."""
    ext = filename.rsplit(".", 1)[-1].lower() if "." in filename else ""
    if ext not in TYPES:
        return f"{filename}: only PDF, JPEG, PNG, HEIC and Word (.docx) files can be attached."
    if len(data) > MAX_BYTES:
        return f"{filename} is {len(data) / 1048576:.1f} MB; myCPD takes at most 15 MB per file."
    if not data:
        return f"{filename} is empty."
    if ext == "heic":
        return None if b"ftyp" in data[:16] else f"{filename} doesn't look like a HEIC image."
    if not any(data.startswith(m) for m in MAGIC[ext]):
        return f"{filename} doesn't look like a real .{ext} file."
    return None


def links(hass: HomeAssistant) -> Links:
    d = hass.data.setdefault(DOMAIN, {})
    if "links" not in d:
        d["links"] = Links(hass)
    return d["links"]


PAGE = """<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Upload CPD evidence</title><style>body{{font:16px system-ui,sans-serif;margin:2em auto;max-width:32em;padding:0 1em}}button{{font-size:1.1em;padding:.6em 1.4em}}
.t{{background:#f2f2f2;padding:.8em;border-radius:6px}}</style></head><body><h1>Upload CPD evidence</h1>{body}</body></html>"""


FILL_PAGE = """<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>{title}</title><style>body{{font:17px/1.45 system-ui,sans-serif;margin:2rem auto;max-width:30rem;padding:0 1rem;color:#222}}button{{font:inherit;padding:.7rem 1.2rem}}
.note{{color:#555;font-size:.9em}}</style></head><body>{body}</body></html>"""


class UploadView(HomeAssistantView):
    url = "/api/mycpd/upload/{token}"
    name = "api:mycpd:upload"
    requires_auth = False

    def _get(self, request: web.Request, token: str) -> Upload | None:
        lk = links(request.app["hass"])
        lk.cleanup()
        u = lk.uploads.get(token)
        return u if u and not u.received and time.time() <= u.expires else None

    async def get(self, request: web.Request, token: str) -> web.Response:
        u = self._get(request, token)
        if not u:
            return web.Response(text=PAGE.format(body="<p>This link has expired or was already used. Ask in the chat for a new one.</p>"), content_type="text/html", status=410)
        body = (f'<p>For the myCPD entry:</p><p class="t">{html.escape(u.title)}</p><p>File: <b>{html.escape(u.filename)}</b></p>'
                f'<form method="post" enctype="multipart/form-data"><p><input type="file" name="file" required accept=".pdf,.jpg,.jpeg,.png,.heic,.docx"></p>'
                '<p><button type="submit">Upload</button></p></form><p>The file goes to your Home Assistant, then to myCPD once Claude attaches it. It is deleted from Home Assistant after that.</p>')
        return web.Response(text=PAGE.format(body=body), content_type="text/html")

    async def _done(self, request: web.Request, u: Upload, data: bytes, page: bool, filename: str) -> web.Response:
        problem = check_file(filename, data)
        if u.expected_size and len(data) != u.expected_size and not page:
            problem = problem or f"Got {len(data)} bytes but {u.expected_size} were expected."
        if problem:
            return (web.Response(text=PAGE.format(body=f"<p>{html.escape(problem)}</p>"), content_type="text/html", status=400) if page
                    else web.json_response({"ok": False, "error": problem}, status=400))
        if not await links(request.app["hass"]).store(u, data, filename):
            return (web.Response(text=PAGE.format(body="<p>A file has already been uploaded to this link.</p>"), content_type="text/html", status=410) if page
                    else web.json_response({"ok": False, "error": "expired or already used"}, status=410))
        if page:
            return web.Response(text=PAGE.format(body="<p>Uploaded. Go back to Claude and say it's done.</p>"), content_type="text/html")
        return web.json_response({"ok": True, "bytes": len(data), "sha256": u.sha256})

    async def put(self, request: web.Request, token: str) -> web.Response:
        u = self._get(request, token)
        if not u:
            return web.json_response({"ok": False, "error": "expired or already used"}, status=410)
        buf = bytearray()
        async for chunk in request.content.iter_chunked(65536):
            buf += chunk
            if len(buf) > MAX_BYTES:
                return web.json_response({"ok": False, "error": "Over 15 MB; myCPD takes at most 15 MB per file."}, status=413)
        return await self._done(request, u, bytes(buf), False, u.filename)

    async def post(self, request: web.Request, token: str) -> web.Response:
        u = self._get(request, token)
        if not u:
            return web.Response(text=PAGE.format(body="<p>This link has expired or was already used.</p>"), content_type="text/html", status=410)
        reader = await request.multipart()
        part = await reader.next()
        while part is not None and part.name != "file":
            part = await reader.next()
        if part is None:
            return web.Response(text=PAGE.format(body="<p>No file was chosen.</p>"), content_type="text/html", status=400)
        picked, name = part.filename or u.filename, u.filename
        data = bytearray()
        while chunk := await part.read_chunk(65536):
            data += chunk
            if len(data) > MAX_BYTES:
                return web.Response(text=PAGE.format(body="<p>That file is over 15 MB; myCPD takes at most 15 MB per file.</p>"), content_type="text/html", status=413)
        ext = picked.rsplit(".", 1)[-1].lower() if "." in picked else ""
        if ext and ext != u.filename.rsplit(".", 1)[-1].lower():  # they picked a different kind of file: keep its real type
            name = f"{u.filename.rsplit('.', 1)[0]}.{ext}"  # the link itself only changes once the file is accepted
        return await self._done(request, u, bytes(data), True, name)


class FileView(HomeAssistantView):
    url = "/api/mycpd/file/{token}/{name}"
    name = "api:mycpd:file"
    requires_auth = False

    async def get(self, request: web.Request, token: str, name: str) -> web.StreamResponse:
        lk = links(request.app["hass"])
        lk.cleanup()
        d = lk.downloads.get(token)
        if not d or not d.path.is_file():
            return web.Response(text="This link has expired. Ask in the chat for a new one.", status=410)
        ext = d.name.rsplit(".", 1)[-1].lower()
        mime = {"zip": "application/zip", "csv": "text/csv", **TYPES}.get(ext, "application/octet-stream")
        return web.FileResponse(d.path, headers={"Content-Type": mime, "Content-Disposition": f'attachment; filename="{_safe(d.name)}"',
                                                 "Cache-Control": "no-store"})

    head = get  # same status and headers; aiohttp leaves the file out


@functools.cache
def _pages() -> dict:
    """The pages, their scripts and the software they run on, made by scripts/export-rules.mts from the Cloudflare version's."""
    return json.loads((Path(__file__).parent / "fill_pages.json").read_text(encoding="utf-8"))


def page_script(kind: str, data: dict) -> bytes:
    """The filling script with the user's rows or text in it. A JSON string is also a valid Python string."""
    return _pages()[kind]["script"].replace("@DATA@", json.dumps(json.dumps(data))).encode()


class FillView(HomeAssistantView):
    url = "/api/mycpd/fill/{token}"
    extra_urls = ["/api/mycpd/fill/{token}/{name}"]
    name = "api:mycpd:fill"
    requires_auth = False

    async def get(self, request: web.Request, token: str, name: str | None = None) -> web.Response:
        hass = request.app["hass"]
        lk = links(hass)
        lk.cleanup()
        g = lk.pages.get(token)
        if not g or (name and name not in g.files):
            return web.Response(text="This link has expired. Ask in the chat for a new one.", status=410)
        if name:
            return web.Response(body=g.files[name], content_type="application/octet-stream", headers={"Cache-Control": "no-store"})
        pages, nonce = await hass.async_add_executor_job(_pages), secrets.token_urlsafe(16)
        p = pages[g.kind]
        here = f"http://x/api/mycpd/fill/{token}/"  # the page uses only a link's path, so it works at any of Home Assistant's addresses
        data = {"own": p["own"], "lib": pages["library"], "script": here + "fill_forms.py",
                "blanks": [{"name": n, "link": here + n} for n in g.files if n.startswith("blank.")]}
        body = p["page"].replace("@TITLE@", html.escape(g.title)).replace("@NONCE@", nonce).replace("@DATA@", json.dumps(data).replace("<", "\\u003c"))
        return web.Response(text=FILL_PAGE.format(title=html.escape(g.title), body=body), content_type="text/html", headers={
            "Content-Security-Policy": f"default-src 'none'; script-src 'nonce-{nonce}' 'self' 'wasm-unsafe-eval'; connect-src 'self'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
            "Referrer-Policy": "no-referrer", "X-Content-Type-Options": "nosniff", "Cache-Control": "no-store"})


class FillLibraryView(HomeAssistantView):
    """The free software the page runs on. It comes through here so those sites learn nothing about the user, and the browser checks each file's hash."""
    url = "/api/mycpd/fill-lib/{name}"
    name = "api:mycpd:fill-lib"
    requires_auth = False

    async def get(self, request: web.Request, name: str) -> web.Response:
        hass = request.app["hass"]
        lk = links(hass)
        lk.cleanup()
        lib = (await hass.async_add_executor_job(_pages))["library"].get(name)
        if not lib or not lk.pages:  # only while someone has a page open
            return web.Response(text="Not found", status=404)
        try:
            async with async_get_clientsession(hass).get(lib["from"] + name, timeout=ClientTimeout(total=120)) as r:
                data = await r.read() if r.status == 200 else None
        except (ClientError, TimeoutError):
            data = None
        if data is None:
            return web.Response(text="Unavailable", status=502)
        kind = {"js": "text/javascript", "mjs": "text/javascript", "wasm": "application/wasm", "json": "application/json"}.get(name.rsplit(".", 1)[-1], "application/octet-stream")
        return web.Response(body=data, content_type=kind, headers={"Cache-Control": "public, max-age=31536000, immutable"})


def _safe(name: str) -> str:
    return re.sub(r"[^\w .()-]", "_", name)


def register(hass: HomeAssistant) -> None:
    if getattr(hass, "http", None) is not None:
        hass.http.register_view(UploadView())
        hass.http.register_view(FileView())
        hass.http.register_view(FillView())
        hass.http.register_view(FillLibraryView())
