// CPD helper: a Claude custom connector you run on your own Cloudflare account.
// OAuth 2.1 with a RACGP sign-in page, and an MCP server. This early test build
// has two read-only tools: version and check_sign_in.
//
// The RACGP username and password are kept only in the OAuth grant's props,
// which workers-oauth-provider encrypts with a key only the token holder can
// unwrap. Nothing else is stored. Access tokens live in memory only.

import { OAuthProvider, type ConsentDescription } from "@cloudflare/workers-oauth-provider";
import { DEFAULT_UA, SignInError, signIn, type Session } from "./racgp-auth";
import { racgpClientId, forgetClientId } from "./racgp-client-id";
import { VERSION, UPSTREAM } from "./version";

interface Env {
  OAUTH_KV: KVNamespace;
  OAUTH_PROVIDER: any;
  RACGP_CLIENT_ID?: string; // optional override; normally read from the myCPD website
}
interface Props { username: string; password: string; memberId: string }

const MCP_PATH = "/mcp";
const esc = (v: string) => v.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

// ---------- MCP door (minimal JSON-RPC over Streamable HTTP, JSON responses) ----------

const INSTRUCTIONS =
  "CPD helper (early test build). Tools are read-only. When the user says 'check my CPD helper', call version " +
  "and check_sign_in and answer in plain words: whether it is up to date and whether RACGP sign-in works.";

const TOOLS = [
  {
    name: "version",
    description: "The CPD helper's running version, the latest release, and whether an update is waiting.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    annotations: { readOnlyHint: true, openWorldHint: true },
  },
  {
    name: "check_sign_in",
    description: "Checks that the helper can still sign in to RACGP with the saved sign-in. Read-only; changes nothing.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    annotations: { readOnlyHint: true, openWorldHint: true },
  },
];

async function latestRelease(): Promise<string | null> {
  try {
    const r = await fetch(`https://api.github.com/repos/${UPSTREAM}/releases/latest`, {
      headers: { "User-Agent": "mycpd-helper", Accept: "application/vnd.github+json" },
      cf: { cacheTtl: 3600 },
    } as RequestInit);
    if (!r.ok) return null;
    return String(((await r.json()) as any).tag_name ?? "").replace(/^v/, "") || null;
  } catch { return null; }
}
const newer = (a: string, b: string) => {
  const pa = a.split(".").map(Number), pb = b.split(".").map(Number);
  for (let i = 0; i < 3; i++) if ((pa[i] ?? 0) !== (pb[i] ?? 0)) return (pa[i] ?? 0) > (pb[i] ?? 0);
  return false;
};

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
  const s = await signInWithDiscoveredId(p.username, p.password, env);
  sessions.set(p.username, s);
  return s;
}

async function callTool(name: string, _args: any, p: Props, env: Env) {
  const text = (o: unknown, isError = false) => ({ content: [{ type: "text", text: typeof o === "string" ? o : JSON.stringify(o, null, 2) }], isError });
  if (name === "version") {
    const latest = await latestRelease();
    let racgp_client_id: string;
    try { racgp_client_id = (await racgpClientId(env, DEFAULT_UA)).source; } catch (e) { racgp_client_id = `not found: ${(e as Error).message}`; }
    return text({ version: VERSION, latest_release: latest ?? "unknown", update_waiting: !!latest && newer(latest, VERSION), racgp_client_id });
  }
  if (name === "check_sign_in") {
    try {
      const s = await session(p, env);
      return text({ signed_in: true, minutes_left_on_this_sign_in: Math.round((s.expiresAt - Date.now()) / 60000) });
    } catch (e) {
      if (e instanceof SignInError) return text(`${e.message} If your RACGP password changed, tap Reconnect on this connector in Claude's settings.`, true);
      return text(String((e as Error).message || e), true);
    }
  }
  throw Object.assign(new Error(`Unknown tool ${name}`), { code: -32602 });
}

const mcpHandler = {
  async fetch(request: Request, env: Env, ctx: ExecutionContext & { props: Props }) {
    if (request.method !== "POST") return new Response(null, { status: 405, headers: { Allow: "POST" } });
    const msg: any = await request.json().catch(() => null);
    if (!msg || Array.isArray(msg)) return Response.json({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } }, { status: 400 });
    if (msg.id === undefined) return new Response(null, { status: 202 }); // notification
    const ok = (result: unknown) => Response.json({ jsonrpc: "2.0", id: msg.id, result });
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
        case "tools/list": return ok({ tools: TOOLS });
        case "tools/call": return ok(await callTool(msg.params?.name, msg.params?.arguments, ctx.props, env));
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

function signInPage(d: ConsentDescription, handle: string, error?: string) {
  return `<h1>Connect your CPD helper</h1>
${error ? `<p class="err">${esc(error)}</p>` : ""}
<p><strong>${esc(d.clientName)}</strong> wants to use your RACGP myCPD. Access goes to <strong>${esc(d.redirectHost)}</strong>.</p>
${d.redirectIsLoopback ? "<p><strong>This sends access to an app on your computer.</strong> Continue only if you just started connecting from it.</p>" : ""}
<form method="post">
<input type="hidden" name="handle" value="${esc(handle)}">
<label>RACGP username<input name="username" autocomplete="username" required></label>
<label>RACGP password<input name="password" type="password" autocomplete="current-password" required></label>
<p class="note">Your RACGP sign-in is kept only in your own Cloudflare account, locked so that only this Claude connection can open it. Nobody else can see it.</p>
<button name="decision" value="approve">Sign in and connect</button><button name="decision" value="deny" formnovalidate>Cancel</button>
</form>`;
}

const defaultHandler = {
  async fetch(request: Request, env: Env) {
    const url = new URL(request.url);
    const oauth = env.OAUTH_PROVIDER;
    if (url.pathname === "/authorize" && request.method === "GET") {
      const req = await oauth.parseAuthRequest(request);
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
      const { redirectTo } = await oauth.completeAuthorization({
        request: approved.request,
        userId: s.memberId,
        metadata: { label: "CPD helper" },
        scope: approved.request.scope,
        props: { username, password, memberId: s.memberId } satisfies Props,
      });
      approved.headers.set("Location", redirectTo);
      return new Response(null, { status: 302, headers: approved.headers });
    }
    if (url.pathname === "/") {
      return page(`<h1>Nearly done</h1><p>Your CPD helper is running. Copy this address and add it in Claude as a custom connector:</p>
<p><input readonly value="${esc(url.origin + MCP_PATH)}" onclick="this.select()"></p><p class="note">Version ${VERSION}. Early test build.</p>`);
    }
    return new Response("Not found", { status: 404 });
  },
};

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
    return providerFor(new URL(request.url).origin).fetch(request, env, ctx);
  },
};
