// RACGP sign-in through RACGP's Okta (standard OpenID Connect with PKCE).
// One attempt only: a rejected password is reported, never retried, so the
// account can't be locked out. The client ID comes from the deploy settings.

const OKTA = "https://okta.racgp.org.au";
const ISSUER = OKTA + "/oauth2/default";
const SCOPE = "openid mycpd profile email";
const REDIRECT_URI = "https://mycpd.racgp.org.au/implicit/callback";
export const DEFAULT_UA =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 26_6 like Mac OS X) " +
  "AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/152.0.7977.64 " +
  "Mobile/15E148 Safari/604.1";
const IDX = {
  "Content-Type": "application/ion+json; okta-version=1.0.0",
  Accept: "application/ion+json; okta-version=1.0.0",
};

/** A sign-in problem to show a person, with one next step. Never retried. */
export class SignInError extends Error {
  /** rejected: RACGP turned these details down, so trying them again could lock the account. */
  constructor(message: string, readonly rejected = false) { super(message); }
}

export interface Session { accessToken: string; memberId: string; expiresAt: number }
export interface Config { clientId: string; userAgent?: string }

const b64url = (buf: ArrayBuffer | Uint8Array) =>
  btoa(String.fromCharCode(...new Uint8Array(buf)))
    .replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const rand = (n: number) => b64url(crypto.getRandomValues(new Uint8Array(n)));
const form = (o: Record<string, string>) => new URLSearchParams(o).toString();

function claims(jwt: string): Record<string, unknown> {
  try {
    let p = jwt.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
    p += "=".repeat((4 - (p.length % 4)) % 4);
    return JSON.parse(atob(p));
  } catch { return {}; }
}

const LIMITED = "RACGP is limiting sign-ins right now. Wait a few minutes before trying again.";
const notWorking = (status: number | string) => new SignInError(`RACGP sign-in isn't working right now (${status}). Try again later.`);

export async function signIn(username: string, password: string, cfg: Config): Promise<Session> {
  const ua = cfg.userAgent || DEFAULT_UA;
  const verifier = rand(32);
  const challenge = b64url(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier)));
  const state = rand(16);

  const exchange = async (body: Record<string, string>) => {
    const r = await fetch(ISSUER + "/v1/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json", "User-Agent": ua },
      body: form(body),
    });
    const j: any = await r.json().catch(() => ({}));
    if (!r.ok) throw new SignInError(`RACGP sign-in failed at the last step (${j.error || r.status}).`);
    const member = String(claims(j.id_token || "").memberid ?? "");
    if (!/^\d+$/.test(member)) throw new SignInError("RACGP signed you in but didn't give a member number.");
    return { accessToken: j.access_token as string, memberId: member, expiresAt: Date.now() + (j.expires_in ?? 3600) * 1000 };
  };

  const a = await fetch(OKTA + "/api/v1/authn", {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json", "User-Agent": ua },
    body: JSON.stringify({ username, password }),
  });
  if (a.status === 401) throw new SignInError("Your RACGP username or password wasn't accepted. Check them and try again.", true);
  if (a.status === 429) throw new SignInError(LIMITED);
  if (a.status >= 500) throw notWorking(a.status); // it may have counted the password, so it isn't sent a second way
  if (a.status === 200) {
    const body: any = await a.json().catch(() => null);
    if (!body) throw notWorking("no readable answer");
    if (body.status === "LOCKED_OUT") throw new SignInError("RACGP says this account is locked. Unlock it or reset your password on RACGP's own sign-in page, check you can sign in there, then come back.", true);
    if (body.status === "PASSWORD_EXPIRED") throw new SignInError("Your RACGP password has expired. Change it on RACGP's own sign-in page, check you can sign in there, then come back.", true);
    if (body.status !== "SUCCESS")
      throw new SignInError("Your RACGP account asks for an extra sign-in step (probably MFA), which this helper can't do yet.");
    const q = new URLSearchParams({
      client_id: cfg.clientId, response_type: "code", scope: SCOPE, redirect_uri: REDIRECT_URI,
      state, nonce: rand(16), code_challenge: challenge, code_challenge_method: "S256",
      sessionToken: body.sessionToken, prompt: "none", response_mode: "query",
    });
    const az = await fetch(ISSUER + "/v1/authorize?" + q, { redirect: "manual", headers: { "User-Agent": ua } });
    const code = new URL(az.headers.get("Location") || "/", OKTA).searchParams.get("code");
    if (!code) throw new SignInError("RACGP didn't complete the sign-in. Try again later.");
    return exchange({ grant_type: "authorization_code", client_id: cfg.clientId, redirect_uri: REDIRECT_URI, code, code_verifier: verifier });
  }

  // Okta Identity Engine fallback, as in mycpd.py.
  const i = await fetch(ISSUER + "/v1/interact", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json", "User-Agent": ua },
    body: form({ client_id: cfg.clientId, scope: SCOPE, redirect_uri: REDIRECT_URI, state, code_challenge: challenge, code_challenge_method: "S256" }),
  });
  if (i.status !== 200) throw new SignInError(`RACGP sign-in isn't working right now (${a.status}/${i.status}).`);
  const post = async (url: string, payload: unknown): Promise<any> => {
    const r = await fetch(url, { method: "POST", headers: { ...IDX, "User-Agent": ua }, body: JSON.stringify(payload) });
    if (r.status === 429) throw new SignInError(LIMITED);
    const j = await r.json().catch(() => null); // a refused password is a 4xx with messages, so those are read below
    if (!j || r.status >= 500) throw notWorking(r.status);
    return j;
  };
  let resp = await post(OKTA + "/idp/idx/introspect", { interactionHandle: ((await i.json()) as any).interaction_handle });
  let usedPassword = false;
  for (let n = 0; n < 6; n++) {
    if (resp.successWithInteractionCode) {
      const code = resp.successWithInteractionCode.value.find((f: any) => f.name === "interaction_code").value;
      return exchange({ grant_type: "interaction_code", client_id: cfg.clientId, interaction_code: code, code_verifier: verifier });
    }
    // Once the password has been sent, any message counts as a refusal: pausing
    // by mistake costs a reconnect, trying again by mistake could lock the account.
    if (resp.messages) throw new SignInError("RACGP said: " + resp.messages.value.map((m: any) => m.message).join("; "), usedPassword);
    const sh = resp.stateHandle;
    const rem: Record<string, any> = Object.fromEntries((resp.remediation?.value || []).map((x: any) => [x.name, x]));
    let step: any, payload: any;
    if (rem.identify) {
      payload = { identifier: username, stateHandle: sh };
      if (rem.identify.value.some((f: any) => f.name === "credentials")) { payload.credentials = { passcode: password }; usedPassword = true; }
      step = rem.identify;
    } else if (rem["challenge-authenticator"] && !usedPassword) {
      payload = { credentials: { passcode: password }, stateHandle: sh }; usedPassword = true; step = rem["challenge-authenticator"];
    } else if (rem["select-authenticator-authenticate"] && !usedPassword) {
      step = rem["select-authenticator-authenticate"];
      const opts = step.value.find((f: any) => f.name === "authenticator").options;
      const pw = opts.find((o: any) => o.label.toLowerCase().includes("password"));
      if (!pw) throw new SignInError("RACGP didn't offer a password sign-in.");
      payload = { authenticator: { id: pw.value.form.value.find((f: any) => f.name === "id").value }, stateHandle: sh };
    } else {
      throw new SignInError("Your RACGP account asks for an extra sign-in step (probably MFA), which this helper can't do yet.");
    }
    resp = await post(step.href, payload);
  }
  throw new SignInError("RACGP sign-in didn't finish. Try again later.");
}
