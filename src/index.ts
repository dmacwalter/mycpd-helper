// CPD helper: a custom connector for Claude (and a few other apps) you run on your own Cloudflare account.
// OAuth 2.1 with a RACGP sign-in page, and an MCP server. This build
// has the myCPD tools in tools.ts, plus download and evidence upload pages.
//
// The RACGP username and password are kept only in the OAuth grant's props,
// which workers-oauth-provider encrypts with a key only the token holder can
// unwrap. Nothing else is stored. Access tokens live in memory only.

import { toText } from "./reply";
import { OAuthProvider, type ConsentDescription } from "@cloudflare/workers-oauth-provider";
import { DEFAULT_UA, SignInError, signIn, type Session } from "./racgp-auth";
import { racgpClientId, forgetClientId } from "./racgp-client-id";
import { signInUnlessPaused, pauseKey } from "./signin-pause";
import { VERSION } from "./version";
import { toolsFor, INSTRUCTIONS, friendlyError, type Ctx } from "./tools";
import { getUploadSlot, addUploadFiles } from "./store";
import { fileRoute } from "./files";
import { fillRoutes } from "./fill-page";
import { LIMITS } from "./rules";
import { MCP_PATH, toMcpPath } from "./bare-address";
import { approveRoute, withApproval } from "./approve";
import { fixArgs } from "./args";
import { phoneApp, redirectAllowed, refuseRegistration } from "./redirects";

interface Env {
  OAUTH_KV: KVNamespace;
  OAUTH_PROVIDER: any;
  RACGP_CLIENT_ID?: string; // optional override; normally read from the myCPD website
}
interface Props { username: string; password: string; memberId: string; signInId?: string; approvals?: boolean }

const esc = (v: string) => v.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

// ---------- MCP door (minimal JSON-RPC over Streamable HTTP, JSON responses) ----------

const sessions = new Map<string, Session>(); // per isolate, in memory only

async function signInWithDiscoveredId(username: string, password: string, env: Env): Promise<Session> {
  const cid = await racgpClientId(env, DEFAULT_UA);
  try {
    return await signIn(username, password, { clientId: cid.id });
  } catch (e) {
    // A stale cached ID shows up as a failed last step; forget it so the next
    // attempt reads the website again. Never retried here (lockout risk).
    if (e instanceof SignInError && cid.source === "cache" && /last step|didn't complete/.test(e.message)) await forgetClientId(env);
    throw e;
  }
}

async function session(p: Props, env: Env): Promise<Session> {
  const cached = sessions.get(p.username);
  if (cached && cached.expiresAt - 60_000 > Date.now()) return cached;
  const s = await signInUnlessPaused(env.OAUTH_KV, pauseKey(p.memberId, p.signInId), () => signInWithDiscoveredId(p.username, p.password, env));
  sessions.set(p.username, s);
  return s;
}

function ctxFor(p: Props, env: Env, origin: string): Ctx {
  return { kv: env.OAUTH_KV, origin, ua: DEFAULT_UA, memberId: p.memberId, session: () => session(p, env), approvals: p.approvals };
}

/** The tool list for this connection. Only the phone apps named in redirects.ts get approval pages; every other app's list is as it was. */
const toolsIn = async (c: Ctx) => (c.approvals ? withApproval(await toolsFor(c)) : toolsFor(c));

async function callTool(name: string, args: any, c: Ctx) {
  const tool = (await toolsIn(c)).find((t) => t.name === name);
  if (!tool) throw Object.assign(new Error(`Unknown tool ${name}`), { code: -32602 });
  try {
    const out = await tool.run(fixArgs(args, tool.inputSchema), c);
    return { content: [{ type: "text", text: toText(out) }], isError: false };
  } catch (e) {
    return { content: [{ type: "text", text: friendlyError(e) }], isError: true };
  }
}

const mcpHandler = {
  async fetch(request: Request, env: Env, ctx: ExecutionContext & { props: Props }) {
    if (request.method !== "POST") return new Response(null, { status: 405, headers: { Allow: "POST" } });
    const msg: any = await request.json().catch(() => null);
    if (!msg || Array.isArray(msg)) return Response.json({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } }, { status: 400 });
    if (msg.id === undefined) return new Response(null, { status: 202 }); // notification
    const ok = (result: unknown) => Response.json({ jsonrpc: "2.0", id: msg.id, result });
    const c = ctxFor(ctx.props, env, new URL(request.url).origin);
    try {
      switch (msg.method) {
        case "initialize":
          return ok({
            protocolVersion: msg.params?.protocolVersion ?? "2025-06-18",
            capabilities: { tools: { listChanged: false } },
            serverInfo: { name: "mycpd-helper", version: VERSION },
            instructions: INSTRUCTIONS,
          });
        case "ping": return ok({});
        case "tools/list": return ok({ tools: (await toolsIn(c)).map(({ name, description, inputSchema, annotations }) => ({ name, description, inputSchema, annotations })) });
        case "tools/call": return ok(await callTool(msg.params?.name, msg.params?.arguments, c));
        default:
          return Response.json({ jsonrpc: "2.0", id: msg.id, error: { code: -32601, message: `Method not found: ${msg.method}` } });
      }
    } catch (e: any) {
      return Response.json({ jsonrpc: "2.0", id: msg.id, error: { code: e.code ?? -32603, message: String(e.message || e) } });
    }
  },
};

// ---------- Sign-in page (/authorize) and home page ----------

function page(body: string, status = 200, headers?: Headers) {
  const h = headers ?? new Headers();
  h.set("Content-Type", "text/html; charset=utf-8");
  h.set("Cache-Control", "no-store");
  return new Response(`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>CPD helper</title><style>body{font:17px/1.45 system-ui,sans-serif;max-width:30rem;margin:2rem auto;padding:0 1rem;color:#222}
input{font:inherit;width:100%;padding:.6rem;margin:.25rem 0 1rem;box-sizing:border-box}button{font:inherit;padding:.7rem 1.2rem;margin-right:.5rem}
.note{color:#555;font-size:15px}.err{background:#fde8e8;padding:.75rem;border-radius:6px}</style><body>${body}</body></html>`, { status, headers: h });
}

const FRED_IOS = "https://apps.apple.com/au/app/fred-mcp-client/id6813252497";
const MCP_AGENT_IOS = "https://apps.apple.com/au/app/mcp-agent/id6784016652";
const JOEY_IOS = "https://apps.apple.com/au/app/joey-mcp-client/id6759186174", JOEY_ANDROID = "https://play.google.com/store/apps/details?id=com.kaiserapps.joey";

const copyBox = (text: string) => `<p><input readonly value="${esc(text)}" onclick="this.select()">
<button type="button" onclick="const b=this,i=b.previousElementSibling;i.select();navigator.clipboard.writeText(i.value).then(()=>{b.textContent='Copied'},()=>{b.textContent='Press and hold the address to copy'})">Copy</button></p>`;

function signInPage(d: ConsentDescription, handle: string, error?: string) {
  const phone = phoneApp(d.redirectUri, d.clientName);
  return `<h1>Connect your CPD helper</h1>
${error ? `<p class="err">${esc(error)}</p>` : ""}
${phone ? `<p><strong>${phone.name}</strong>, the app on this phone or tablet, wants to use your RACGP myCPD. <strong>Continue only if you just started signing in from ${phone.name}.</strong></p>`
    : `<p><strong>${esc(d.clientName)}</strong> wants to use your RACGP myCPD. Access goes to <strong>${esc(d.redirectHost)}</strong>.</p>`}
${d.redirectIsLoopback && !phone ? "<p><strong>This sends access to an app on your computer.</strong> Continue only if you just started connecting from it.</p>" : ""}
<form method="post">
<input type="hidden" name="handle" value="${esc(handle)}">
<label>RACGP username<input name="username" autocomplete="username" required></label>
<label>RACGP password<input name="password" type="password" autocomplete="current-password" required></label>
<p class="note">Your password is kept only in your own Cloudflare account, encrypted so that only this connection can unlock it, and is only ever sent to RACGP. The AI never sees it.</p>
<p class="note">${phone ? `Your CPD and what you type in the chat go to ${phone.ai}, so leave out anything that identifies a patient. ${phone.why}: you approve each change on a page like this one.`
    : "Your CPD goes straight between your AI app, this helper and RACGP."}</p>
<button name="decision" value="approve">Sign in and connect</button><button name="decision" value="deny" formnovalidate>Cancel</button>
</form>`;
}

/** The sign-in page's own problems, such as one left open too long, said plainly
 * instead of Cloudflare's error page. Never redirects: the address may be the problem. */
function signInProblem(e: unknown) {
  const stale = (e as Error)?.name === "AuthorizationError";
  if (!stale) console.error("sign-in page failed:", (e as Error)?.name);
  return page(`<h1>Couldn't connect</h1><p class="err">${stale ? "This sign-in page has expired, was already used or isn't complete." : "Something went wrong while connecting."}</p>
<p>Go back to your AI app and connect again to get a fresh page.</p>`, stale ? 400 : 500);
}

const pages = {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const oauth = env.OAUTH_PROVIDER;
    if (url.pathname === "/authorize" && request.method === "GET") {
      const req = await oauth.parseAuthRequest(request);
      if (!redirectAllowed(req.redirectUri)) return page("<h1>Couldn't connect</h1><p class=\"err\">This helper doesn't know that app, so it won't send your access there.</p>", 400);
      const details = await oauth.describeConsent(req);
      const consent = await oauth.beginConsent(req);
      return page(signInPage(details, consent.handle), 200, consent.headers);
    }
    if (url.pathname === "/authorize" && request.method === "POST") {
      const f = await request.formData();
      const handle = String(f.get("handle") ?? "");
      if (f.get("decision") !== "approve") {
        const denied = await oauth.denyConsent(request, handle);
        return new Response(null, { status: 302, headers: denied.headers });
      }
      const username = String(f.get("username") ?? "").trim();
      const password = String(f.get("password") ?? "");
      let s: Session;
      try {
        s = await signInWithDiscoveredId(username, password, env); // one attempt, no retry
      } catch (e) {
        const msg = e instanceof SignInError || (e as Error)?.name === "ClientIdError" ? (e as Error).message : "RACGP sign-in isn't working right now. Try again later.";
        return page(`<h1>Couldn't sign in</h1><p class="err">${esc(msg)}</p><p>Go back to try again, or close this page.</p>`, 400);
      }
      sessions.set(username, s);
      const approved = await oauth.approveConsent(request, handle, { scope: ["mcp"] });
      const { clientName } = await oauth.describeConsent(approved.request);
      const { redirectTo } = await oauth.completeAuthorization({
        request: approved.request,
        userId: s.memberId,
        metadata: { label: "CPD helper" },
        scope: approved.request.scope,
        props: { username, password, memberId: s.memberId, signInId: crypto.randomUUID(), ...(phoneApp(approved.request.redirectUri, clientName) ? { approvals: true } : {}) } satisfies Props,
      });
      approved.headers.set("Location", redirectTo);
      return new Response(null, { status: 302, headers: approved.headers });
    }
    const file = await fileRoute(request, env.OAUTH_KV, page);
    if (file) return file;
    const fill = await fillRoutes(request, env.OAUTH_KV, page);
    if (fill) return fill;
    const approve = await approveRoute(request, env.OAUTH_KV, page);
    if (approve) return approve;
    const up = url.pathname.match(/^\/upload\/([\w-]+)$/);
    if (up) return uploadPage(request, env, up[1]);
    if (url.pathname === "/") {
      return page(`<h1>Nearly done</h1><p>Your CPD helper is running. This is its address:</p>
${copyBox(url.origin + MCP_PATH)}
<h2>Using Claude</h2>
<p>Add that address in Claude as a custom connector. Then, on claude.ai in a web browser, go to Settings, Capabilities, Allowed websites, and add:</p>
${copyBox(url.host)}
<p class="note">That lets Claude send certificates from the chat straight to your helper, and fetch year-end forms from it. If your plan has nowhere to add a website, skip this: Claude gives you a link instead.</p>
<p>Last, start a new chat, turn on the CPD connector and tell Claude your role: MO, AVMO, SAVMO or RAVMO.</p>
<h2 id="fred">Using Fred, with no AI account or key</h2>
<ol><li>Get <a href="${FRED_IOS}">Fred MCP Client</a> for iPhone or iPad (a free app, not ours). It needs iOS 27 and Apple Intelligence.</li>
<li>In its settings, tap <strong>Cloud</strong>. <strong>Device</strong> is a much smaller AI.</li>
<li>Next to <strong>MCP Servers</strong>, tap <strong>+</strong>, name it <strong>CPD Helper</strong> and add the address above.</li>
<li>If it says <strong>Not Connected</strong>, tap the blue arrow, then use your RACGP details on the sign-in page.</li>
<li>Start a chat and say "I'm an MO, save my role" (or AVMO, SAVMO or RAVMO).</li></ol>
<p class="note">Before anything in myCPD changes, your helper gives you a link to check it and tap yes. Looking up hours and saving an entry both work in Fred. Adding a certificate hasn't been tested yet.</p>
<h2 id="mcp-agent">Using MCP Agent, with your own AI key</h2>
<ol><li>Get <a href="${MCP_AGENT_IOS}">MCP Agent</a> for iPhone or iPad (a free app, not ours) and open it.</li>
<li>Tap <strong>☰</strong>, then <strong>Engine</strong>. Pick <strong>Cloud</strong> and add your own Anthropic or OpenAI key. <strong>On-device</strong> is free, but it got simple questions wrong when we tried it.</li>
<li>Back on the front screen, tap <strong>+</strong>, name it <strong>myCPD</strong> and paste the address above.</li>
<li>When the sign-in page opens, use your RACGP details. If it doesn't open, tap the refresh arrow at the top.</li>
<li>Open <strong>Chat with the agent</strong> and say "I'm an MO, save my role" (or AVMO, SAVMO or RAVMO).</li></ol>
<p class="note">Before anything in myCPD changes, your helper gives you a link to check it and tap yes.</p>
<h2 id="joey">Using Joey, with your own AI key</h2>
<ol><li>Get Joey for <a href="${JOEY_IOS}">iPhone</a> or <a href="${JOEY_ANDROID}">Android</a> (a paid app, not ours). Open it and connect your AI account.</li>
<li>In Joey, open <strong>Settings</strong>, <strong>Manage MCP Servers</strong> and tap <strong>+</strong>. Name it <strong>CPD</strong>, paste the address above as the <strong>URL</strong>, leave the rest empty and tap <strong>Save</strong>. If it shows a data sharing notice, have a read and accept it.</li>
<li>Start a new chat with <strong>CPD</strong> ticked, tap <strong>Sign In</strong> and use your RACGP details.</li>
<li>Say "I'm an MO, save my role" (or AVMO, SAVMO or RAVMO).</li></ol>
<p class="note">Joey doesn't ask before it changes things, so your helper does. You get a link to check each change and tap yes.</p><p class="note">Version ${VERSION}. Test build for colleagues.</p>`);
    }
    return new Response("Not found", { status: 404 });
  },
};

const defaultHandler = {
  async fetch(request: Request, env: Env): Promise<Response> {
    if (new URL(request.url).pathname !== "/authorize") return pages.fetch(request, env);
    try { return await pages.fetch(request, env); } catch (e) { return signInProblem(e); }
  },
};

// ---------- Evidence upload page (link from evidence_upload_link; expires in an hour) ----------

async function uploadPage(request: Request, env: Env, id: string) {
  let slot = await getUploadSlot(env.OAUTH_KV, id);
  if (!slot) return page("<h1>Link expired</h1><p>This upload link has expired or was already used. Ask in the chat for a new one.</p>", 404);
  const mb = Math.round(LIMITS.attachmentBytes / 1048576);
  let msg = "";
  if (request.method === "POST") {
    const form = await request.formData().catch(() => null);
    const files = (form?.getAll("files") ?? []).filter((f): f is File => typeof f === "object" && f !== null && (f as File).size > 0);
    const added: { name: string; type: string; data: ArrayBuffer }[] = [], skipped: string[] = [];
    for (const f of files) {
      if (slot.files.length + added.length >= LIMITS.attachments) { skipped.push(`${f.name} (limit of ${LIMITS.attachments} files)`); continue; }
      if (f.size > LIMITS.attachmentBytes) { skipped.push(`${f.name} (over ${mb} MB)`); continue; }
      added.push({ name: f.name, type: f.type || "application/octet-stream", data: await f.arrayBuffer() });
    }
    if (added.length) slot = await addUploadFiles(env.OAUTH_KV, id, slot, added);
    msg = (added.length ? `<p>Added: ${added.map((f) => esc(f.name)).join(", ")}.</p>` : "<p>No files added.</p>") +
      (skipped.length ? `<p class="err">Skipped: ${skipped.map(esc).join(", ")}.</p>` : "");
  }
  const list = slot.files.length
    ? `<p>Ready to attach:</p><ul>${slot.files.map((f) => `<li>${esc(f.name)} (${Math.max(1, Math.round(f.size / 1024))} KB)</li>`).join("")}</ul>`
    : "";
  const room = LIMITS.attachments - slot.files.length;
  const form = room > 0
    ? `<form method="post" enctype="multipart/form-data"><input type="file" name="files" multiple required><button>Upload</button></form>
<p class="note">Up to ${room} more file${room === 1 ? "" : "s"}, ${mb} MB each. PDF, Word or pictures work best.</p>`
    : "";
  return page(`<h1>Add evidence</h1>${msg}${list}${form}<p>When you're done, go back to the chat and say the files are uploaded.</p>
<p class="note">Files are kept in your own Cloudflare account for an hour, then deleted.</p>`);
}

// ---------- OAuth provider, built per origin (the workers.dev address isn't known until deploy) ----------

const providers = new Map<string, OAuthProvider<Env>>();
function providerFor(origin: string) {
  let p = providers.get(origin);
  if (!p) {
    p = new OAuthProvider<Env>({
      apiRoute: MCP_PATH,
      apiHandler: mcpHandler as any,
      defaultHandler: defaultHandler as any,
      authorizeEndpoint: "/authorize",
      tokenEndpoint: "/oauth/token",
      clientRegistrationEndpoint: "/oauth/register",
      clientIdMetadataDocumentEnabled: true,
      allowPrivateUseRedirectUris: true, // for the phone apps named in redirects.ts, which turns every other app's own address away
      clientRegistrationCallback: refuseRegistration,
      scopesSupported: ["mcp"],
      accessTokenTTL: 3600,
      refreshTokenTTL: 90 * 24 * 3600,
      resourceMetadata: { resource: origin + MCP_PATH, authorization_servers: [origin], resource_name: "CPD helper" } as any,
    });
    providers.set(origin, p);
  }
  return p;
}

export default {
  fetch(request: Request, env: Env, ctx: ExecutionContext) {
    return providerFor(new URL(request.url).origin).fetch(toMcpPath(request), env, ctx);
  },
};
