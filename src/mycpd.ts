// myCPD client. The query texts are not in this repository: they come from
// the maintainer's store as a "query pack", cached for a week. The store is
// told nothing about the user: no sign-in, token or name goes with the request.
// Each pack is checked before use (pack.ts).

import type { Session } from "./racgp-auth";
import { fromMyCpdDate, toMyCpdDate, LIMITS, isNewForm, NEW_FORM } from "./rules";
import { isProvisionalKey, PROVISIONAL_KEY_ERROR } from "./keys";
import { packProblem, type EXPECTED } from "./pack";

export const STORE_URL = "https://mycpd-store.dmacwalter.workers.dev";
const PACK_KEY = "racgp:query_pack:v3";

export interface Pack {
  version: string;
  graphql_url: string;
  attachment_type: string;
  queries: Record<keyof typeof EXPECTED, string>;
}

/** Whether the store's requests can carry the 2027 form's title, type and declaration. */
export const canSaveNewForm = (p: Pack) => /\$activitydetails\b/.test(p.queries.saveQuickLog) && /\$agreedToDeclaration\b/.test(p.queries.saveQuickLog) && [p.queries.activityByKey, p.queries.listActivities].every((q) => /\bactivity_details\b/.test(q));

/** An entry's title. On the 2027 form it has a field of its own, and what was the title is the activity type. */
const titles = (a: any, date: string) => (isNewForm(date) && a.activity_details?.trim() ? { title: a.activity_details, activity_type: a.title } : { title: a.title });

export class StoreError extends Error { name = "StoreError"; }

export async function getPack(kv: KVNamespace, refresh = false): Promise<Pack> {
  if (!refresh) {
    const cached = await kv.get(PACK_KEY, "json");
    if (cached && !packProblem(cached)) return cached as Pack;
  }
  let r: Response;
  try {
    r = await fetch(STORE_URL + "/v1/pack");
  } catch {
    throw new StoreError("The CPD helper's query store can't be reached. Try again later.");
  }
  if (!r.ok) throw new StoreError(`The CPD helper's query store refused this request (${r.status}). Tell Duncan.`);
  const pack = (await r.json().catch(() => null)) as Pack;
  const problem = packProblem(pack);
  if (problem) throw new StoreError(`The CPD helper's query store sent something unexpected (${problem}), so nothing was sent to RACGP. Tell Duncan.`);
  await kv.put(PACK_KEY, JSON.stringify(pack), { expirationTtl: canSaveNewForm(pack) ? 7 * 24 * 3600 : 3600 });
  return pack;
}

export interface Activity {
  key: string; date: string; title: string; hours: number;
  types: Record<string, number>; kind: string; provider?: string | null; activity_type?: string;
}
export interface ActivityDetail extends Activity {
  declaration_agreed?: boolean;
  notes: string; program_levels: string[];
  attachments: { attachment_name: string; attachment_type: string; retrieval_key: string }[];
}
export interface SaveFields {
  title: string; date: string; // YYYY-MM-DD (Brisbane)
  ea_hours: number; rp_hours: number; mo_hours: number;
  program_levels: string[]; notes: string;
  activity_type?: string; declaration_agreed?: boolean; // the 2027 form only
}
/** An entry as it would be saved again unchanged. */
export const fieldsOf = (x: ActivityDetail): SaveFields => ({ title: x.title, date: x.date, ea_hours: x.types.EA ?? 0, rp_hours: x.types.RP ?? 0, mo_hours: x.types.MO ?? 0, program_levels: x.program_levels, notes: x.notes,
  ...(isNewForm(x.date) ? { activity_type: x.activity_type ?? x.title, declaration_agreed: x.declaration_agreed } : {}) });
/** A file name from myCPD as text. A name with a stray "%" in it is left as it is. */
export const fileName = (s: unknown) => { try { return decodeURIComponent(String(s ?? "")); } catch { return String(s); } };
export interface Upload { name: string; type: string; data: ArrayBuffer }

export class MyCpd {
  /** resolveKey turns a temporary quick_log key into the real one where it can. */
  constructor(private s: Session, private pack: Pack, private ua: string, private resolveKey?: (key: string) => Promise<string>) {}

  get savesNewForm() { return canSaveNewForm(this.pack); }

  private async gql(name: keyof Pack["queries"], variables: Record<string, unknown>) {
    return this.raw(this.pack.queries[name], variables);
  }

  private async raw(query: string, variables: Record<string, unknown>) {
    const op = /(?:query|mutation)\s+(\w+)/.exec(query)?.[1];
    const r = await fetch(this.pack.graphql_url, {
      method: "POST",
      headers: { Authorization: "Bearer " + this.s.accessToken, "Content-Type": "application/json", Accept: "application/json", "User-Agent": this.ua },
      body: JSON.stringify({ operationName: op, query, variables: { memberid: this.s.memberId, ...variables } }),
    });
    const body: any = await r.json().catch(() => ({}));
    if (r.status !== 200 || body.errors) {
      const msg = body.errors?.map((e: any) => e.message).join("; ") || `HTTP ${r.status}`;
      throw new Error(`myCPD said: ${String(msg).slice(0, 300)}`);
    }
    return body.data ?? {};
  }

  async list(year: number): Promise<Activity[]> {
    const items: any[] = [];
    let next: string | null = null;
    for (let i = 0; i < 10; i++) {
      const page: any = (await this.gql("listActivities", { cycleName: String(year), nextToken: next })).getMemberActivities ?? {};
      items.push(...(page.items ?? []));
      next = page.nextToken ?? null;
      if (!next) break;
    }
    return items.map((a) => ({
      key: a.activitykey, date: fromMyCpdDate(a.date), ...titles(a, fromMyCpdDate(a.date)), hours: a.hours,
      types: Object.fromEntries((a.cpd_types ?? []).map((t: any) => [t.type, t.hours])),
      kind: a.history_record_type || a.activity_type, provider: a.provider_name ?? null,
    })).sort((a, b) => b.date.localeCompare(a.date));
  }

  async get(key: string): Promise<(ActivityDetail & { raw_date: string }) | null> {
    const k = this.resolveKey && isProvisionalKey(key) ? await this.resolveKey(key) : key;
    let a: any;
    try {
      a = (await this.gql("activityByKey", { activitykey: k })).getMemberActivityByKey;
    } catch (e) {
      if (isProvisionalKey(k)) throw new Error(PROVISIONAL_KEY_ERROR);
      if (/is not found/.test((e as Error).message)) return null; // "Activity for (member number with key ...) is not found"
      throw e;
    }
    if (!a && isProvisionalKey(k)) throw new Error(PROVISIONAL_KEY_ERROR);
    if (!a) return null;
    return {
      key: a.activitykey, date: fromMyCpdDate(a.date), raw_date: a.date, ...titles(a, fromMyCpdDate(a.date)), hours: a.hours,
      types: Object.fromEntries((a.cpd_types ?? []).map((t: any) => [t.type, t.hours])),
      kind: "QUICK_LOG", notes: a.description ?? "", program_levels: a.program_levels ?? [],
      ...(isNewForm(fromMyCpdDate(a.date)) ? { declaration_agreed: !!a.agreedtoDeclaration } : {}),
      attachments: (a.attachments ?? []).map((x: any) => ({ attachment_name: x.attachment_name, attachment_type: x.attachment_type, retrieval_key: x.retrieval_key })),
    };
  }

  /** Full details (notes, PLRs, attachment names) for many entries, in a few
   * requests: the activityByKey query repeated under aliases. Falls back to
   * one request per entry, up to `max`. */
  async details(keys: string[], max = 25): Promise<Record<string, any>> {
    const out: Record<string, any> = {};
    const q = this.pack.queries.activityByKey;
    const m = /(\w+)\(memberid: \$memberid, activitykey: \$activitykey\)\s*(\{[\s\S]*\})\s*\}\s*$/.exec(q);
    if (m) {
      try {
        for (let i = 0; i < keys.length; i += 20) {
          const chunk = keys.slice(i, i + 20);
          const vars: Record<string, unknown> = {};
          const body = chunk.map((k, j) => { vars[`k${j}`] = k; return `a${j}: ${m[1]}(memberid: $memberid, activitykey: $k${j}) ${m[2]}`; }).join("\n");
          const query = `query batchActivities($memberid: String, ${chunk.map((_, j) => `$k${j}: String`).join(", ")}) {\n${body}\n}`;
          const data = await this.raw(query, vars);
          chunk.forEach((k, j) => { out[k] = data[`a${j}`] ?? null; });
        }
        return out;
      } catch { /* fall back below */ }
    }
    // One entry that can't be read is left out of the answer; the others still count.
    for (const k of keys.filter((x) => !(x in out)).slice(0, max)) {
      try { out[k] = (await this.gql("activityByKey", { activitykey: k })).getMemberActivityByKey ?? null; } catch { /* left out */ }
    }
    return out;
  }

  /** Upload files the way the web app does: ask for upload URLs, PUT each one. */
  async upload(files: Upload[]) {
    if (!files.length) return [];
    for (const f of files) if (f.data.byteLength > LIMITS.attachmentBytes) throw new Error(`${f.name} is over 15 MB.`);
    const wanted = files.map((f) => ({ attachment_name: encodeURIComponent(f.name), attachment_type: this.pack.attachment_type }));
    const urls: any[] = (await this.gql("uploadUrls", { attachments: wanted })).getGeneratedUrlToUploadMemberAttachments ?? [];
    if (urls.length !== files.length) throw new Error("myCPD didn't give upload addresses for every file.");
    const out = [];
    for (let i = 0; i < files.length; i++) {
      const r = await fetch(urls[i].url, { method: "PUT", body: files[i].data, headers: { "x-ms-blob-type": "BlockBlob", "Content-Type": files[i].type || "application/octet-stream", "User-Agent": this.ua } });
      if (r.status !== 200 && r.status !== 201) throw new Error(`Uploading ${files[i].name} failed (HTTP ${r.status}).`);
      out.push({ attachment_name: urls[i].attachment_name, attachment_type: urls[i].attachment_type, retrieval_key: urls[i].retrieval_key });
    }
    return out;
  }

  async save(f: SaveFields, key: string | null, attachments: unknown[], rawDate?: string) {
    const isNew = isNewForm(f.date);
    if (isNew && !this.savesNewForm) throw new Error(NEW_FORM); // every save goes through here
    const cpd_types = (["MO", "RP", "EA"] as const)
      .map((t) => ({ type: t, hours: t === "EA" ? f.ea_hours : t === "RP" ? f.rp_hours : f.mo_hours }))
      .filter((t) => t.hours > 0);
    const res = (await this.gql("saveQuickLog", {
      activitykey: key, hours: f.ea_hours + f.rp_hours + f.mo_hours,
      date: rawDate ?? toMyCpdDate(f.date), title: isNew ? f.activity_type || f.title : f.title, cpd_types,
      ...(isNew ? { activitydetails: f.title, agreedToDeclaration: f.declaration_agreed === true } : {}),
      program_levels: f.program_levels, description: f.notes.slice(0, LIMITS.notes), attachments,
    })).saveQuickLogActivity ?? {};
    return { key: res.activitykey ?? key, title: isNew ? f.title : res.title ?? f.title };
  }

  async remove(key: string) {
    await this.gql("deleteQuickLog", { activitykey: key });
  }

  async requirements(year: number) {
    return (await this.gql("requirements", { date: `${year}-01-01` })).getRequirementsSummary ?? {};
  }

  async pdp(year: number) {
    return (await this.gql("pdp", { pdp_year: String(year) })).getPdpDetails ?? null;
  }

  async savePdp(year: number, details: unknown) {
    return (await this.gql("savePdp", { pdp_year: String(year), pdp_details: details })).savePdpDetails ?? {};
  }

  async statement(asAt: string): Promise<{ name: string; data: ArrayBuffer }> {
    const st = (await this.gql("statement", { asAtDate: asAt })).getCpdStatement ?? {};
    if (!st.url) throw new Error("myCPD returned no statement for that date.");
    const r = await fetch(st.url, { headers: { "User-Agent": this.ua } });
    if (!r.ok) throw new Error(`Downloading the statement failed (HTTP ${r.status}).`);
    return { name: st.attachment_name || "myCPD statement.pdf", data: await r.arrayBuffer() };
  }
}
