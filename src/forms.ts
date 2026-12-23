// Blank official year-end forms (IAM and Serco AHS) from the maintainer's
// store. They're for people who can sign in to RACGP. That's proved once: the
// store is shown this sign-in's RACGP access token, which carries the user's
// name and member number, and hands back a forms pass that is the same for
// everyone. The pass is kept in the user's own KV and is all that's sent after.

import type { Session } from "./racgp-auth";
import { STORE_URL } from "./mycpd";

export const FORM_SETS = {
  iam: [["iam_coversheet", "IAM coversheet"], ["iam_log", "IAM CPD log"]],
  serco_ahs: [["ahs_coversheet", "Serco AHS coversheet"], ["ahs_log", "Serco AHS CPD log"]],
} as const;
export type FormSet = keyof typeof FORM_SETS;
export interface BlankForm { title: string; type: string; ext: string; data: ArrayBuffer }

const PASS_KEY = "store:forms_pass";
const MAX = 10 * 1024 * 1024;

async function newPass(kv: KVNamespace, session: () => Promise<Session>): Promise<string | null> {
  const s = await session();
  const r = await fetch(STORE_URL + "/v1/forms-pass", { method: "POST", headers: { Authorization: "Bearer " + s.accessToken } });
  if (!r.ok) return null;
  const pass = ((await r.json().catch(() => null)) as any)?.pass;
  if (typeof pass !== "string" || !/^[\w-]{8,200}$/.test(pass)) return null;
  await kv.put(PASS_KEY, pass);
  return pass;
}

/** ACAsM's registrar log book. It isn't yearly; 2026 names this layout. Only ask
 * for it when the profile says registrar: the store can't tell who is one. */
export const blankLog = async (kv: KVNamespace, session: () => Promise<Session>): Promise<BlankForm | undefined> =>
  (await fetchForms(kv, session, [["acasm_log", "ACAsM registrar log book"]], 2026))[0];
/** One of ACAsM's registrar forms (see acasm-forms.ts), on the same terms. */
export const blankAcasmForm = async (kv: KVNamespace, session: () => Promise<Session>, form: string): Promise<BlankForm | undefined> =>
  (await fetchForms(kv, session, [["acasm_" + form, form]], 2026))[0];

/** The set's blank forms for a year; empty if the store hasn't got them or can't be reached. */
export const blankForms = (kv: KVNamespace, session: () => Promise<Session>, set: FormSet, year: number) => fetchForms(kv, session, FORM_SETS[set], year);

async function fetchForms(kv: KVNamespace, session: () => Promise<Session>, forms: readonly (readonly [string, string])[], year: number): Promise<BlankForm[]> {
  const ask = (id: string, pass: string) => fetch(`${STORE_URL}/v1/templates/${id}/${year}`, { headers: { Authorization: "Bearer " + pass } });
  try {
    let pass = await kv.get(PASS_KEY);
    let fresh = false; // a new pass is asked for once at most
    const out: BlankForm[] = [];
    for (const [id, title] of forms) {
      if (!pass) { pass = await newPass(kv, session); fresh = true; }
      if (!pass) return out;
      let r = await ask(id, pass);
      if (r.status === 401 && !fresh) { // withdrawn by the store
        pass = await newPass(kv, session); fresh = true;
        if (!pass) return out;
        r = await ask(id, pass);
      }
      if (!r.ok) continue;
      const data = await r.arrayBuffer();
      const type = r.headers.get("Content-Type") ?? "application/octet-stream";
      if (data.byteLength <= MAX) out.push({ title, type, ext: type === "application/pdf" ? "pdf" : type.endsWith("spreadsheetml.sheet") ? "xlsx" : "docx", data });
    }
    return out;
  } catch (e) {
    if ((e as Error)?.name === "TypeError") return []; // the store can't be reached
    throw e;
  }
}
