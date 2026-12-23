// Finds the client ID that RACGP's own myCPD web app signs in with, by reading
// the app's public JavaScript (no sign-in needed). This saves users copying it
// at install time. The answer is cached in KV for a week; a value set in the
// RACGP_CLIENT_ID setting always wins.

const APP = "https://mycpd.racgp.org.au";
const OKTA_CLIENT_ID = /\b0oa[0-9A-Za-z]{17}\b/g;
const CACHE_KEY = "racgp:client_id";

export class ClientIdError extends Error { name = "ClientIdError"; }

/** Pick the client ID out of the web app's script text. Exported for tests. */
export function pickClientId(js: string): string | null {
  const found = [...new Set(js.match(OKTA_CLIENT_ID) ?? [])];
  if (found.length <= 1) return found[0] ?? null;
  // Several candidates: take the one written closest to the sign-in settings.
  const anchors = ["implicit/callback", "clientId", "client_id", "oauth2/default"]
    .flatMap((a) => { const i = js.indexOf(a); return i >= 0 ? [i] : []; });
  if (!anchors.length) return null;
  let best: string | null = null, bestDist = Infinity;
  for (const id of found) {
    for (let i = js.indexOf(id); i >= 0; i = js.indexOf(id, i + 1)) {
      const d = Math.min(...anchors.map((a) => Math.abs(a - i)));
      if (d < bestDist) { bestDist = d; best = id; }
    }
  }
  return best;
}

export async function readFromWebApp(ua: string): Promise<{ id: string; script: string }> {
  const site = await fetch(APP + "/", { headers: { "User-Agent": ua } });
  if (!site.ok) throw new ClientIdError(`RACGP's myCPD website isn't answering properly (HTTP ${site.status}). Try again later.`);
  const html = await site.text();
  const scripts = [...html.matchAll(/<script[^>]+src="([^"]+\.js)"/g)].map((m) => new URL(m[1], APP).href);
  // The main bundle is usually /assets/index-*.js; try it first.
  scripts.sort((a, b) => Number(/\/assets\/index-/.test(b)) - Number(/\/assets\/index-/.test(a)));
  for (const src of scripts.slice(0, 6)) {
    const r = await fetch(src, { headers: { "User-Agent": ua } });
    const id = r.ok ? pickClientId(await r.text()) : null;
    if (id) return { id, script: new URL(src).pathname };
  }
  throw new ClientIdError("Couldn't find RACGP's sign-in settings on the myCPD website. RACGP may have changed it; tell Duncan.");
}

export async function racgpClientId(env: { OAUTH_KV: KVNamespace; RACGP_CLIENT_ID?: string }, ua: string): Promise<{ id: string; source: string }> {
  if (env.RACGP_CLIENT_ID && env.RACGP_CLIENT_ID !== "ask-duncan") return { id: env.RACGP_CLIENT_ID, source: "setting" };
  const cached = await env.OAUTH_KV.get(CACHE_KEY);
  if (cached) return { id: cached, source: "cache" };
  const { id, script } = await readFromWebApp(ua);
  await env.OAUTH_KV.put(CACHE_KEY, id, { expirationTtl: 7 * 24 * 3600 });
  return { id, source: `myCPD web app (${script})` };
}

/** Forget the cached ID, e.g. after Okta says the client is unknown. */
export const forgetClientId = (env: { OAUTH_KV: KVNamespace }) => env.OAUTH_KV.delete(CACHE_KEY);
