// After RACGP rejects a saved password (usually because it was changed), stop
// using it: every further try counts towards locking the RACGP account.
// Tapping Reconnect saves a new sign-in with its own ID, which isn't paused.
// Remembered in KV, and in memory because KV can take a minute to show a write.

import { SignInError, type Session } from "./racgp-auth";

const paused = new Map<string, string>();
const running = new Map<string, Promise<Session>>();
const PAUSE = " Sign-in is paused so your RACGP account isn't locked.";

/** Connections made before 0.6.6 have no ID and share "old". */
export const pauseKey = (memberId: string, signInId?: string) => `signin_paused:${memberId}:${signInId ?? "old"}`;

/** Tools called at the same time wait for one sign-in. Each would otherwise send
 * the password itself, which RACGP limits and, if it's wrong, locks. */
export function signInUnlessPaused(kv: KVNamespace, key: string, signIn: () => Promise<Session>): Promise<Session> {
  const going = running.get(key);
  if (going) return withinLimit(key, going);
  const mine = signInOnce(kv, key, signIn).finally(() => { if (running.get(key) === mine) running.delete(key); });
  running.set(key, mine);
  return mine;
}

// If the request that is signing in is cut off, its answer never comes: stop
// waiting, and let the next call sign in afresh.
let waitMs = 30_000;
export const setSignInWaitMs = (ms: number) => { waitMs = ms; }; // tests
function withinLimit(key: string, p: Promise<Session>): Promise<Session> {
  let timer: ReturnType<typeof setTimeout>;
  const late = new Promise<never>((_, no) => {
    timer = setTimeout(() => {
      if (running.get(key) === p) running.delete(key);
      no(new SignInError("RACGP sign-in is taking too long. Try again in a minute."));
    }, waitMs);
  });
  return Promise.race([p, late]).finally(() => clearTimeout(timer));
}

async function signInOnce(kv: KVNamespace, key: string, signIn: () => Promise<Session>): Promise<Session> {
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
