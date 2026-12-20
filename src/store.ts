// What this instance keeps in its own KV: the user's profile, AVMO tags for
// entries whose titles can't be changed, and short-lived files (statement
// downloads, evidence waiting to be attached). Files expire within an hour.

import type { Profile } from "./rules";
import type { PendingKey } from "./keys";

const rand = (n = 18) => btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(n)))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

export async function getProfile(kv: KVNamespace, member: string): Promise<Profile | null> {
  const raw = (await kv.get(`profile:${member}`, "json")) as any;
  if (!raw) return null;
  const p: Profile = { role: raw.role === "none" ? "MO" : raw.role, ...(raw.acasm ? { acasm: raw.acasm } : {}) };
  // Older builds also kept name and employers: drop them.
  if (Object.keys(raw).some((k) => k !== "role" && k !== "acasm") || raw.role === "none") await setProfile(kv, member, p);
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

// ---------- evidence uploads ----------

export interface UploadSlot { member: string; created: number; files: { name: string; type: string; size: number }[] }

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
export async function addUploadFile(kv: KVNamespace, id: string, slot: UploadSlot, f: { name: string; type: string; data: ArrayBuffer }) {
  const n = slot.files.length;
  const ttl = Math.max(60, Math.round((slot.created + 3600_000 - Date.now()) / 1000));
  await kv.put(`upload:${id}:${n}`, f.data, { expirationTtl: ttl });
  slot.files.push({ name: f.name, type: f.type, size: f.data.byteLength });
  await kv.put(`upload:${id}`, JSON.stringify(slot), { expirationTtl: ttl });
}
export async function takeUploadFiles(kv: KVNamespace, id: string, slot: UploadSlot) {
  const out = [];
  for (let i = 0; i < slot.files.length; i++) {
    const data = await kv.get(`upload:${id}:${i}`, "arrayBuffer");
    if (data) out.push({ name: slot.files[i].name, type: slot.files[i].type, data });
  }
  return out;
}
export async function clearUploadSlot(kv: KVNamespace, id: string, slot: UploadSlot) {
  await Promise.all([kv.delete(`upload:${id}`), ...slot.files.map((_, i) => kv.delete(`upload:${id}:${i}`))]);
}
