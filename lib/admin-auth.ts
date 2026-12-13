import "server-only";

import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";

/**
 * The gate on /admin.
 *
 * One password, in an environment variable. This site has no user accounts
 * and never will, so a full identity system would be more surface to get
 * wrong than the thing it protects - but the leads behind this page are
 * people's names, addresses and enquiries, so "no gate at all" was not an
 * option either.
 *
 * The session is a signed cookie rather than a server-side store: there is
 * nowhere to keep one, and a value this short-lived does not need revoking.
 * Changing `ADMIN_PASSWORD` invalidates every existing session, because the
 * signing key is derived from it - which is the behaviour you want from a
 * password change.
 */

const COOKIE = "df_admin";
const SESSION_HOURS = 12;

export const adminConfigured = () => Boolean(process.env.ADMIN_PASSWORD);

/**
 * Compares in constant time, over digests so the two can differ in length.
 *
 * `timingSafeEqual` throws on a length mismatch, and the lengths themselves
 * would leak how long the password is, so both sides are hashed to a fixed
 * 32 bytes first.
 */
function sameSecret(a: string, b: string): boolean {
  const ha = createHash("sha256").update(a).digest();
  const hb = createHash("sha256").update(b).digest();
  return timingSafeEqual(ha, hb);
}

function signingKey(): string | null {
  const password = process.env.ADMIN_PASSWORD;
  if (!password) return null;
  // A separate secret would be another variable to set and lose. Deriving it
  // means the cookie cannot be forged without the password, and rotating the
  // password rotates the key.
  return createHash("sha256").update(`df-admin-session:${password}`).digest("hex");
}

function sign(payload: string, key: string): string {
  return createHmac("sha256", key).update(payload).digest("base64url");
}

/** The cookie value for a session that expires `SESSION_HOURS` from now. */
export function newSessionValue(): string | null {
  const key = signingKey();
  if (!key) return null;
  const expiry = String(Date.now() + SESSION_HOURS * 60 * 60 * 1000);
  return `${expiry}.${sign(expiry, key)}`;
}

export const SESSION_COOKIE = COOKIE;
export const SESSION_MAX_AGE = SESSION_HOURS * 60 * 60;

/** Whether the password is the configured one. */
export function passwordMatches(attempt: string): boolean {
  const password = process.env.ADMIN_PASSWORD;
  if (!password || !attempt) return false;
  return sameSecret(attempt, password);
}

/** Whether the request carries a valid, unexpired session. */
export async function signedIn(): Promise<boolean> {
  const key = signingKey();
  if (!key) return false;

  const value = (await cookies()).get(COOKIE)?.value;
  if (!value) return false;

  const [expiry, signature] = value.split(".");
  if (!expiry || !signature) return false;
  if (!/^\d+$/.test(expiry) || Number(expiry) < Date.now()) return false;

  return sameSecret(signature, sign(expiry, key));
}

/**
 * How often one address may try the password.
 *
 * In memory, so it counts per server instance - a speed bump rather than a
 * real control, which is all a single strong password needs. The password
 * itself is what keeps people out; this only makes guessing it slow enough
 * to be pointless.
 */
const attempts = new Map<string, number[]>();
const MAX_ATTEMPTS = 8;
const WINDOW_MS = 10 * 60 * 1000;

export function loginAllowed(key: string): boolean {
  const now = Date.now();
  const recent = (attempts.get(key) ?? []).filter((at) => now - at < WINDOW_MS);
  if (recent.length >= MAX_ATTEMPTS) {
    attempts.set(key, recent);
    return false;
  }
  attempts.set(key, [...recent, now]);
  if (attempts.size > 1000) {
    for (const [k, times] of attempts) {
      if (!times.some((at) => now - at < WINDOW_MS)) attempts.delete(k);
    }
  }
  return true;
}
