// Smaller AIs often send a tool's inputs in nearly the right shape: one name
// where a list is expected, "2026" for 2026, "false" for false, or a list
// written out as text. This puts them right from the tool's own schema, and
// leaves anything it can't be sure of for the tool to answer.

type Schema = { type?: string; enum?: unknown[]; items?: Schema; properties?: Record<string, Schema>; required?: string[] };

const parsed = (s: string) => { try { return JSON.parse(s); } catch { return undefined; } };
/** A list written as text, such as iam, serco_ahs or ['iam']. */
const names = (s: string) => { const l = s.replace(/^\[|\]$/g, "").split(",").map((x) => x.trim().replace(/^["']|["']$/g, "")).filter(Boolean); return l.length ? l : undefined; };
const plain = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

function fix(v: unknown, s: Schema): unknown {
  const text = typeof v === "string" ? v.trim() : null;
  switch (s.type) {
    case "array": {
      const list = Array.isArray(v) ? v : text === null ? [v] : Array.isArray(parsed(text)) ? parsed(text) : names(text);
      return list?.map((x: unknown) => fix(x, s.items ?? {}));
    }
    case "integer": case "number":
      return text === null ? v : text === "" ? undefined : Number.isFinite(Number(text)) ? Number(text) : v;
    case "boolean":
      return text === null ? v : text === "" ? undefined : /^(true|yes)$/i.test(text) ? true : /^(false|no)$/i.test(text) ? false : v;
    case "object":
      return text === null ? v : text === "" ? undefined : plain(parsed(text)) ? parsed(text) : v;
    default:
      if (text !== null && s.enum && !s.enum.includes(v)) return text === "" ? undefined : s.enum.find((e) => String(e).toLowerCase() === text.toLowerCase()) ?? v;
      return v;
  }
}

export function fixArgs(args: unknown, schema: Schema): Record<string, unknown> {
  const given = typeof args === "string" ? parsed(args) : args;
  if (!plain(given)) return {};
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(given)) {
    const s = schema.properties?.[k];
    const now = v === null ? undefined : s ? fix(v, s) : v;
    if (now !== undefined) out[k] = now;
  }
  return out;
}
