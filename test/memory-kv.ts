/** An in-memory stand-in for the Worker's KV storage. */
export function memoryKv(start: Record<string, unknown> = {}) {
  const m = new Map<string, { v: any; metadata?: any }>(Object.entries(start).map(([k, v]) => [k, { v: JSON.stringify(v) }]));
  return {
    m,
    async get(k: string, t?: string | { type?: string }) { const v = m.get(k)?.v ?? null; return v && (typeof t === "object" ? t.type : t) === "json" ? JSON.parse(v) : v; },
    async getWithMetadata(k: string) { const e = m.get(k); return { value: e?.v ?? null, metadata: e?.metadata ?? null }; },
    async put(k: string, v: any, o: any = {}) { m.set(k, { v, metadata: o.metadata }); },
    async delete(k: string) { m.delete(k); },
  } as unknown as KVNamespace & { m: Map<string, { v: any; metadata?: any }> };
}
