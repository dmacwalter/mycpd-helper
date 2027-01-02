// Download links (/files/<id>/<name>): statements, backups, blank forms and logbooks.

import { getDownload } from "./store";

/** Answers GET and HEAD on /files/; null for anything else. HEAD gets the same
 * status and headers as GET without the file, and leaves the link as it was. */
export async function fileRoute(request: Request, kv: KVNamespace, page: (body: string, status?: number) => Response): Promise<Response | null> {
  const id = /^\/files\/([\w-]+)\/[^/]+$/.exec(new URL(request.url).pathname)?.[1], head = request.method === "HEAD";
  if (!id || (request.method !== "GET" && !head)) return null;
  const f = await getDownload(kv, id);
  if (!f) {
    const gone = page("<h1>Link expired</h1><p>This download link has expired. Ask in the chat for a new one.</p>", 404);
    return head ? new Response(null, gone) : gone;
  }
  return new Response(head ? null : f.data, { headers: {
    "Content-Type": f.type, "Content-Length": String(f.data.byteLength), "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff",
    "Content-Disposition": `attachment; filename="${f.name.replace(/[^\w .()-]/g, "_")}"`,
  } });
}
