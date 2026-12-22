// Weekly health check of the public RACGP pieces the CPD helper depends on.
// Only public pages; never signs in. Writes failures to failures.md and the
// CPD program page text to cpd-program.txt (committed, so changes show as a diff).
import { readFileSync, writeFileSync, existsSync } from "node:fs";

const UA = "Mozilla/5.0 (compatible; mycpd-helper-monitor)";
const EXPECT_CLIENT_ID = "0oae8pkd1a9bZUj2f1t7";
const ISSUER = "https://racgp.okta.com/oauth2/default";
const PROGRAM_PAGE = "https://www.racgp.org.au/cpd/cpd-providers/become-a-cpd-provider/continuing-professional-development-cpd-program/overview-of-the-cpd-program";
const STORE = "https://mycpd-store.dmacwalter.workers.dev";
const dir = new URL(".", import.meta.url).pathname;

const failures = [];
const get = async (url, init = {}) => {
  const r = await fetch(url, { ...init, headers: { "User-Agent": UA, ...(init.headers ?? {}) }, redirect: "follow" });
  return r;
};
async function check(name, fn) {
  try { const note = await fn(); console.log(`OK   ${name}${note ? `: ${note}` : ""}`); }
  catch (e) { console.log(`FAIL ${name}: ${e.message}`); failures.push(`- **${name}**: ${e.message}`); }
}

await check("myCPD web app and RACGP client ID", async () => {
  const html = await (await get("https://mycpd.racgp.org.au/")).text();
  const scripts = [...html.matchAll(/<script[^>]+src="([^"]+\.js)"/g)].map((m) => new URL(m[1], "https://mycpd.racgp.org.au").href);
  if (!scripts.length) throw new Error("no scripts found on mycpd.racgp.org.au");
  const ids = new Set();
  for (const s of scripts.slice(0, 6)) for (const m of (await (await get(s)).text()).matchAll(/\b0oa[0-9A-Za-z]{17}\b/g)) ids.add(m[0]);
  if (!ids.size) throw new Error("no Okta client ID in the web app's scripts (helpers can't sign in new users)");
  if (!ids.has(EXPECT_CLIENT_ID)) throw new Error(`client ID changed: found ${[...ids].join(", ")} (helpers pick it up within a week; update EXPECT_CLIENT_ID)`);
  return EXPECT_CLIENT_ID;
});

await check("RACGP Okta sign-in server", async () => {
  const r = await get("https://okta.racgp.org.au/oauth2/default/.well-known/openid-configuration");
  if (!r.ok) throw new Error(`discovery returned HTTP ${r.status}`);
  const d = await r.json();
  if (d.issuer !== ISSUER) throw new Error(`issuer is now ${d.issuer} (the store only accepts ${ISSUER})`);
  const k = await get("https://okta.racgp.org.au/oauth2/default/v1/keys");
  const keys = (await k.json()).keys ?? [];
  if (!keys.some((x) => x.alg === "RS256")) throw new Error("no RS256 signing keys");
  const a = await get("https://okta.racgp.org.au/api/v1/authn", { method: "OPTIONS" });
  if (a.status === 404) throw new Error("the classic sign-in endpoint (/api/v1/authn) is gone; helpers will use the fallback, check sign-in");
  return `${keys.length} keys`;
});

await check("myCPD API", async () => {
  const r = await get("https://api-v2-prd.racgp.org.au/mycpd/graphql", { method: "POST", headers: { "Content-Type": "application/json" }, body: '{"query":"{__typename}"}' });
  if (r.status === 404 || r.status >= 500) throw new Error(`HTTP ${r.status} with no sign-in (expected 401 or 403)`);
  return `HTTP ${r.status} without sign-in, as expected`;
});

await check("Your query store", async () => {
  const h = await get(STORE + "/health");
  if (!h.ok) throw new Error(`/health returned HTTP ${h.status}`);
  const p = await get(STORE + "/v1/pack");
  if (!p.ok || !(await p.json()).queries) throw new Error(`/v1/pack returned HTTP ${p.status} or no request wording`);
  const t = await get(STORE + "/v1/templates/iam_log/2026");
  if (t.status !== 401) throw new Error(`the blank forms without a pass returned HTTP ${t.status}, expected 401`);
});

await check("RACGP CPD program page", async () => {
  const r = await get(PROGRAM_PAGE);
  if (r.status === 403) return "skipped: RACGP's website turns away automated checks from GitHub, so this page can't be watched from here";
  if (!r.ok) throw new Error(`HTTP ${r.status}: the page may have moved. Find its new address and update PROGRAM_PAGE in .github/monitor/check.mjs`);
  let html = await r.text();
  const main = html.match(/<main[\s\S]*?<\/main>/i)?.[0] ?? html;
  const text = main.replace(/<(script|style|noscript)[\s\S]*?<\/\1>/gi, " ").replace(/<\/(p|li|h\d|tr|div)>/gi, "\n").replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&#39;|&rsquo;/g, "'").replace(/[ \t]+/g, " ")
    .split("\n").map((l) => l.trim()).filter(Boolean).join("\n");
  if (text.length < 500) throw new Error("page text is suspiciously short; it may have moved or be blocked");
  const file = dir + "cpd-program.txt";
  const before = existsSync(file) ? readFileSync(file, "utf8") : "";
  writeFileSync(file, text + "\n");
  if (before && before !== text + "\n") writeFileSync(dir + "changed.flag", "1");
  return before ? (before === text + "\n" ? "unchanged" : "CHANGED") : "first copy saved";
});

writeFileSync(dir + "failures.md", failures.join("\n"));
