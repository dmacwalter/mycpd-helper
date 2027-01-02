// What this instance keeps in its own KV: the user's profile, AVMO tags for
// entries whose titles can't be changed, and short-lived files (statement
// downloads, evidence waiting to be attached). Files expire within an hour.

import type { Profile } from "./rules";
import type { College } from "./colleges";
import type { Requirements } from "./bodies";
import type { PendingKey } from "./keys";

const rand = (n = 18) => btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(n)))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

export async function getProfile(kv: KVNamespace, member: string): Promise<Profile | null> {
  const raw = (await kv.get(`profile:${member}`, "json")) as any;
  if (!raw) return null;
  const p: Profile = { role: raw.role === "none" ? "MO" : raw.role };
  for (const k of ["acasm", "iam", "employer_submission", "submission_email", "colleges"] as const) if (raw[k] !== undefined) (p as any)[k] = raw[k];
  // Older builds also kept name and employers: drop them.
  if (Object.keys(raw).some((k) => !(k in p)) || raw.role === "none") await setProfile(kv, member, p);
  return p;
}
export async function setProfile(kv: KVNamespace, member: string, p: Profile) {
  await kv.put(`profile:${member}`, JSON.stringify(p));
}

export async function getTags(kv: KVNamespace, member: string): Promise<string[]> {
  return ((await kv.get(`avmo_tags:${member}`, "json")) as string[] | null) ?? [];
}
export async function setTags(kv: KVNamespace, member: string, keys: string[]) {
  await kv.put(`avmo_tags:${member}`, JSON.stringify([...new Set(keys)]));
}

// ---------- settings: what the user confirmed or entered, besides the profile ----------

export interface Settings {
  requirements?: Requirements; // their own minimums for a body and year
  iam_flags_dismissed?: Record<string, string[]>; // activity key to flag codes they said are fine
  reflections?: Record<string, { file: string; words: number }>; // activity key to the reflection attached
  declaration_years?: string[]; // years they've agreed to myCPD's declaration in, so later drafts only ask "Declare and save?"
  college_tags?: Partial<Record<College, string[]>>; // activities flagged for a college whose titles can't be changed
  casa?: { renewed?: string; period_years?: number }; // DAME designation
}
export async function getSettings(kv: KVNamespace, member: string): Promise<Settings> {
  return ((await kv.get(`settings:${member}`, "json")) as Settings | null) ?? {};
}
export async function setSettings(kv: KVNamespace, member: string, s: Settings) {
  await kv.put(`settings:${member}`, JSON.stringify(s));
}

/** Whether they've already agreed to myCPD's declaration, shown as a line, for an entry from that year. */
export async function declared(kv: KVNamespace, member: string, date: string): Promise<boolean> {
  return !!(await getSettings(kv, member)).declaration_years?.includes(date.slice(0, 4));
}
/** Runs after a save, so it must never fail. */
export async function rememberDeclared(kv: KVNamespace, member: string, date: string) {
  try {
    const s = await getSettings(kv, member), years = s.declaration_years ?? [], y = date.slice(0, 4);
    if (!years.includes(y)) await setSettings(kv, member, { ...s, declaration_years: [...years, y] });
  } catch { /* the next draft shows the line again */ }
}

// ---------- temporary keys from quick_log (kept a week) ----------

export async function setPendingKey(kv: KVNamespace, member: string, key: string, p: PendingKey) {
  await kv.put(`pending_key:${member}:${key}`, JSON.stringify(p), { expirationTtl: 7 * 24 * 3600 });
}
export async function getPendingKey(kv: KVNamespace, member: string, key: string): Promise<PendingKey | null> {
  return (await kv.get(`pending_key:${member}:${key}`, "json")) as PendingKey | null;
}

// ---------- download links (statements) ----------

export async function putDownload(kv: KVNamespace, name: string, type: string, data: ArrayBuffer): Promise<string> {
  const id = rand();
  await kv.put(`file:${id}`, data, { expirationTtl: 3600, metadata: { name, type } });
  return id;
}
export async function getDownload(kv: KVNamespace, id: string) {
  if (!/^[\w-]{20,40}$/.test(id)) return null;
  const { value, metadata } = await kv.getWithMetadata<{ name: string; type: string }>(`file:${id}`, "arrayBuffer");
  return value && metadata ? { data: value, ...metadata } : null;
}

// ---------- fill pages: official forms filled in the user's own browser (fill-page.ts) ----------

/** own: the page's wording where the user brings, or starts, a file of their own (ACAsM's log book and forms). */
export interface OwnFile { what: string; accept: string; fresh: string; choose: string; hint: string; note: string; start: string; start_own: string; done: string }
export interface FillPage { title: string; script: string; blanks: { name: string; link: string }[]; own?: OwnFile }
export async function putFillPage(kv: KVNamespace, p: FillPage): Promise<string> {
  const id = rand();
  await kv.put(`fill:${id}`, JSON.stringify(p), { expirationTtl: 3600 });
  return id;
}
export async function getFillPage(kv: KVNamespace, id: string): Promise<FillPage | null> {
  return /^[\w-]{20,40}$/.test(id) ? ((await kv.get(`fill:${id}`, "json")) as FillPage | null) : null;
}

// ---------- evidence uploads ----------

export interface UploadSlot { member: string; created: number; files: UploadedFile[] }
/** key: where the file is kept. Links made before 0.7.4 have none and used the file's position. */
export interface UploadedFile { name: string; type: string; size: number; key?: string }
const uploadKey = (id: string, f: UploadedFile, i: number) => f.key ?? `upload:${id}:${i}`;

export async function newUploadSlot(kv: KVNamespace, member: string): Promise<string> {
  const id = rand();
  const slot: UploadSlot = { member, created: Date.now(), files: [] };
  await kv.put(`upload:${id}`, JSON.stringify(slot), { expirationTtl: 3600 });
  return id;
}
export async function getUploadSlot(kv: KVNamespace, id: string): Promise<UploadSlot | null> {
  if (!/^[\w-]{20,40}$/.test(id)) return null;
  return (await kv.get(`upload:${id}`, "json")) as UploadSlot | null;
}
/** Adds files and returns the link's new state. Each file has a key of its own, so
 * two uploads at once can't replace each other's files. The list is written once
 * for all of them (KV takes one write a second per key), after reading it again
 * for files another upload added meanwhile. KV has no locking, so two uploads
 * finishing at the very same moment could still leave one off the list. */
export async function addUploadFiles(kv: KVNamespace, id: string, slot: UploadSlot, files: { name: string; type: string; data: ArrayBuffer }[]): Promise<UploadSlot> {
  const ttl = Math.max(60, Math.round((slot.created + 3600_000 - Date.now()) / 1000));
  const added: UploadedFile[] = [];
  for (const f of files) {
    const key = `upload:${id}:${rand(9)}`;
    await kv.put(key, f.data, { expirationTtl: ttl });
    added.push({ name: f.name, type: f.type, size: f.data.byteLength, key });
  }
  const write = async () => {
    const now = (await getUploadSlot(kv, id)) ?? { ...slot, files: [] }; // none: used up meanwhile
    const next = { ...now, files: [...now.files, ...added] };
    await kv.put(`upload:${id}`, JSON.stringify(next), { expirationTtl: ttl });
    return next;
  };
  try { return await write(); } catch { // another upload wrote the list within the last second
    await new Promise((r) => setTimeout(r, 1100));
    return write();
  }
}
export async function takeUploadFiles(kv: KVNamespace, id: string, slot: UploadSlot) {
  const out = [];
  for (let i = 0; i < slot.files.length; i++) {
    const data = await kv.get(uploadKey(id, slot.files[i], i), "arrayBuffer");
    if (data) out.push({ name: slot.files[i].name, type: slot.files[i].type, data });
  }
  return out;
}
export async function clearUploadSlot(kv: KVNamespace, id: string, slot: UploadSlot) {
  await Promise.all([kv.delete(`upload:${id}`), ...slot.files.map((f, i) => kv.delete(uploadKey(id, f, i)))]);
}

// ---------- changes waiting for the user's tap (approve.ts) ----------

/** tool and args: what runs once approved. The rest is what the page shows. */
export interface Approval { member: string; tool: string; args: unknown; heading: string; button: string; rows: [label: string, value: string, more?: string][] }
export async function newApproval(kv: KVNamespace, a: Approval): Promise<string> {
  const id = rand();
  await kv.put(`approval:${id}`, JSON.stringify(a), { expirationTtl: 3600 });
  return id;
}
export async function getApproval(kv: KVNamespace, id: string): Promise<Approval | null> {
  return /^[\w-]{20,40}$/.test(id) ? ((await kv.get(`approval:${id}`, "json")) as Approval | null) : null;
}
/** The tap has a key of its own, which the page never reads: KV remembers for a
 * minute that a key was missing, and the chat would then wait for it. */
export const decide = (kv: KVNamespace, id: string, said: "yes" | "no") => kv.put(`approval_said:${id}`, said, { expirationTtl: 3600 });
export const decision = (kv: KVNamespace, id: string) => kv.get(`approval_said:${id}`) as Promise<"yes" | "no" | null>;
export const dropApproval = (kv: KVNamespace, id: string) => Promise.all([kv.delete(`approval:${id}`), kv.delete(`approval_said:${id}`)]);
