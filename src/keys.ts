// Activity keys. saveQuickLogActivity answers with a temporary key
// ("23-50#completed#<uuid>#self_recorded") that myCPD can't open; the real key
// ("23-50#completed#10000001") shows in the activity list a few seconds later.
// For a moment the list can also show the temporary key itself, so it never
// counts as the real one.

export const isProvisionalKey = (key: string | null | undefined) => /#self_recorded$/.test(String(key ?? ""));

export const PROVISIONAL_KEY_ERROR = "That's a temporary key from quick_log and myCPD hasn't shown the entry's real key yet. Call list_activities and use the key shown there.";

/** What quick_log saved, kept so a later call with the temporary key can find the entry. */
export interface PendingKey { date: string; title: string; before: string[]; real?: string }

/** The new entry's real key in a list, or null: same date and title, not there before, not temporary. */
export function findNewKey(acts: { key: string; date: string; title: string }[], p: PendingKey): string | null {
  const old = new Set(p.before);
  return acts.find((x) => !old.has(x.key) && !isProvisionalKey(x.key) && x.date === p.date && x.title === p.title)?.key ?? null;
}
