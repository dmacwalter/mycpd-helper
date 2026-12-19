// How tool answers are shaped for Claude. Kept apart so tests can check that
// a shorter reply carries exactly the same information.
import type { Activity } from "./mycpd";

/** Tool answers go to Claude as compact JSON: no indentation, same content. */
export const toText = (out: unknown) => (typeof out === "string" ? out : JSON.stringify(out));

/** Leaves out fields with no value (null, undefined), which only cost tokens. */
export const dropEmpty = <T extends object>(o: T) =>
  Object.fromEntries(Object.entries(o).filter(([, v]) => v !== null && v !== undefined)) as Partial<T>;

export interface ListOptions { title_contains?: string; since?: string; limit?: number }

/** list_activities: optional filters, then newest first. `count` is every
 * match; when `limit` cuts the list, `more` says how many were left out. */
export function shapeActivities(year: number, acts: Activity[], o: ListOptions = {}) {
  let rows = acts;
  if (o.title_contains) rows = rows.filter((x) => x.title?.toLowerCase().includes(String(o.title_contains).toLowerCase()));
  if (o.since) rows = rows.filter((x) => String(x.date) >= String(o.since));
  const count = rows.length;
  const limit = Number(o.limit) > 0 ? Math.floor(Number(o.limit)) : 0;
  if (limit && rows.length > limit) rows = rows.slice(0, limit);
  return { year, count, activities: rows.map(dropEmpty), ...(rows.length < count ? { more: count - rows.length } : {}) };
}
