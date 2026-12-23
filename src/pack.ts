// Checks on the query pack before anything is sent to RACGP with it. The pack
// comes from the maintainer's store, so if that store were ever taken over
// these stop it sending a user's RACGP token somewhere else, or swapping one
// request for another (a delete in place of a read, say).

/** What each request must be: its kind, and the one RACGP action it calls. */
export const EXPECTED = {
  saveQuickLog: ["mutation", "saveQuickLogActivity"],
  deleteQuickLog: ["mutation", "deleteQuickLogActivity"],
  activityByKey: ["query", "getMemberActivityByKey"],
  listActivities: ["query", "getMemberActivities"],
  uploadUrls: ["query", "getGeneratedUrlToUploadMemberAttachments"],
  requirements: ["query", "getRequirementsSummary"],
  pdp: ["query", "getPdpDetails"],
  savePdp: ["mutation", "savePdpDetails"],
  statement: ["query", "getCpdStatement"],
} as const;

export function isRacgpUrl(url: unknown): boolean {
  // Plain characters only, as in pack.py, so no parser can read the host differently.
  const host = typeof url === "string" ? /^https:\/\/([a-z0-9.-]+)(?:\/[A-Za-z0-9._/-]*)?$/.exec(url)?.[1] : undefined;
  return host === "racgp.org.au" || !!host?.endsWith(".racgp.org.au");
}

/** True when the text is one operation of this kind that calls this action and
 * nothing else. Fixed text values, comments, fragments and directives are
 * refused: none of the real requests use them. */
export function isExpectedQuery(text: unknown, kind: string, action: string): boolean {
  if (typeof text !== "string" || /["#@]|\.\.\./.test(text)) return false;
  const head = /^\s*(query|mutation)\s+\w+\s*(?:\([^(){}]*\)\s*)?\{/.exec(text);
  if (head?.[1] !== kind) return false;
  let depth = 1, i = head[0].length, top = "";
  for (; i < text.length && depth > 0; i++) {
    if (text[i] === "{") depth++;
    else if (text[i] === "}") depth--;
    else if (depth === 1) top += text[i];
  }
  // One closed operation, and only the action (with its arguments) at the top.
  return depth === 0 && !text.slice(i).trim() && new RegExp(`^\\s*${action}\\s*(?:\\([^()]*\\))?\\s*$`).test(top);
}

/** What's wrong with a pack, or null if it's safe to use. */
export function packProblem(pack: any): string | null {
  if (!isRacgpUrl(pack?.graphql_url)) return "its address isn't RACGP's";
  for (const [name, [kind, action]] of Object.entries(EXPECTED))
    if (!isExpectedQuery(pack.queries?.[name], kind, action)) return `the ${name} request isn't what it should be`;
  return null;
}
