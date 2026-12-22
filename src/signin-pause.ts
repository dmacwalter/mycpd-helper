// After RACGP rejects a saved password (usually because it was changed), stop
// using it: every further try counts towards locking the RACGP account.
// Tapping Reconnect saves a new sign-in with its own ID, which isn't paused.
// Remembered in KV, and in memory because KV can take a minute to show a write.

import { SignInError, type Session } from "./racgp-auth";

const paused = new Map<string, string>();
const PAUSE = " Sign-in is paused so your RACGP account isn't locked.";

/** Connections made before 0.6.6 have no ID and share "old". */
export const pauseKey = (memberId: string, signInId?: string) => `signin_paused:${memberId}:${signInId ?? "old"}`;

export async function signInUnlessPaused(kv: KVNamespace, key: string, signIn: () => Promise<Session>): Promise<Session> {
  const why = paused.get(key) ?? (await kv.get(key));
  if (why) throw new SignInError(why + PAUSE, true);
  try {
    return await signIn();
  } catch (e) {
    if (e instanceof SignInError && e.rejected) {
      paused.set(key, e.message);
      await kv.put(key, e.message, { expirationTtl: 90 * 24 * 3600 }); // as long as a connection lasts unused
      throw new SignInError(e.message + PAUSE, true);
    }
    throw e;
  }
}
export const forgetPausesInMemory = () => paused.clear(); // tests
