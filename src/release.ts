// Which release is the latest, for the version tool.

import { UPSTREAM, VERSION } from "./version";

/** GitHub limits how often one address may ask its API without signing in, and
 * Workers share their addresses with other Cloudflare users. The website's
 * "latest release" link redirects to the same release, so it's tried second. */
async function latestRelease(): Promise<{ latest?: string; problems: string[] }> {
  const problems: string[] = [], headers = { "User-Agent": "mycpd-helper" };
  const ask = async (what: string, url: string, init: RequestInit, read: (r: Response) => Promise<unknown>) => {
    try {
      const r = await fetch(url, init);
      const v = /^v?(\d+(?:\.\d+)+)$/.exec(String((await read(r)) ?? ""))?.[1];
      if (!v) problems.push(`${what} answered HTTP ${r.status}`);
      return v;
    } catch { problems.push(`${what} couldn't be reached`); }
  };
  const latest = await ask("GitHub's API", `https://api.github.com/repos/${UPSTREAM}/releases/latest`, { headers: { ...headers, Accept: "application/vnd.github+json" } },
    async (r) => (r.ok ? ((await r.json()) as any).tag_name : null))
    ?? await ask("GitHub's website", `https://github.com/${UPSTREAM}/releases/latest`, { headers, redirect: "manual" },
      async (r) => r.headers.get("Location")?.split("/releases/tag/")[1]);
  return { latest, problems };
}

/** update_waiting is null, with the reason, when the latest release isn't known. */
export async function releaseCheck(): Promise<{ latest_release: string; update_waiting: boolean | null; update_check?: string }> {
  const { latest, problems } = await latestRelease();
  if (!latest) return { latest_release: "unknown", update_waiting: null, update_check: `Couldn't check for updates: ${problems.join("; ")}. This doesn't mean the helper is up to date.` };
  const theirs = latest.split(".").map(Number), mine = VERSION.split(".").map(Number);
  const i = theirs.findIndex((n, j) => n !== (mine[j] ?? 0));
  return { latest_release: latest, update_waiting: i >= 0 && theirs[i] > (mine[i] ?? 0) };
}
