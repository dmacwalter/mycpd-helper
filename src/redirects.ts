// Which apps the sign-in page may hand access to. The OAuth library allows
// https and loopback addresses. Phone apps with their own address scheme are
// all or nothing there (allowPrivateUseRedirectUris), and this page takes
// RACGP passwords, so only the ones named here get through.

export const JOEY_REDIRECT = "joey://mcp-oauth/callback"; // Joey MCP Client, iPhone and Android
export const MCP_AGENT_REDIRECT = "com.thinkdefinecreate.mcpagent:/oauth/callback"; // MCP Agent, iPhone and iPad; as its Settings show it

interface PhoneApp { name: string; ai: string; why: string }
const PHONE_APPS = new Map<string, PhoneApp>([
  [JOEY_REDIRECT, {
    name: "Joey", ai: "the AI service you chose in Joey (OpenRouter and the company behind the model, unless you set up another)",
    why: "Joey doesn't ask before it changes things, so this helper does",
  }],
  // Its App Store page says it asks before changing anything. Until that's been seen working, the helper asks too.
  [MCP_AGENT_REDIRECT, {
    name: "MCP Agent", ai: "the AI you chose in MCP Agent (Anthropic or OpenAI, unless you picked On-device)",
    why: "To be sure nothing changes without your yes, this helper asks as well",
  }],
]);

// Phone apps that come back to an address on the phone itself, as apps on a
// computer do. Any loopback address was always let in, so these are known by the
// name they register with, and the port may change. That only ever adds approval pages.
const LOOPBACK_APPS = new Map<string, PhoneApp>([
  // Seen on an iPhone, 2 January 2027: http://127.0.0.1:54321/callback. Called Fred MCP Client in the App Store.
  ["Free MCP Client", {
    name: "Fred (Free MCP Client)", ai: "Apple's Private Cloud Compute, or nowhere if you picked Device in the app",
    why: "Fred hasn't been seen to ask before it changes things, so this helper does",
  }],
  // Seen on an iPhone, 2 January 2027: http://127.0.0.1:49201/callback
  ["YamabikoChat", {
    name: "YamabikoChat", ai: "the AI you chose in YamabikoChat",
    why: "YamabikoChat hasn't been seen to ask before it changes things, so this helper does",
  }],
]);
const LOOPBACK = /^http:\/\/(127\.0\.0\.1|localhost|\[::1\])(:\d+)?\//i;

/** The phone app that's signing in, if it's one named here. Its changes go through approval pages. */
export const phoneApp = (uri: string, clientName?: string): PhoneApp | undefined =>
  PHONE_APPS.get(uri) ?? (LOOPBACK.test(uri) ? LOOPBACK_APPS.get(clientName?.trim() ?? "") : undefined);

export function redirectAllowed(uri: string): boolean {
  return /^https?:/i.test(uri) || PHONE_APPS.has(uri); // the library still refuses http outside this computer
}

/** Turns away an app that could never finish signing in, as the library did
 * before the option was on. One listing an extra address of its own next to an
 * https one (Cursor does) may register, but can only use the https one. */
export function refuseRegistration({ clientMetadata }: { clientMetadata: Record<string, unknown> }) {
  const uris = Array.isArray(clientMetadata.redirect_uris) ? clientMetadata.redirect_uris : [];
  return uris.some((u) => typeof u === "string" && redirectAllowed(u)) ? undefined
    : { code: "invalid_redirect_uri", description: "This helper doesn't know that app's address, so it can't connect." };
}
