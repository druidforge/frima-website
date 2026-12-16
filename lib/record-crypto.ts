import "server-only";

import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

/**
 * Encryption at rest for anything holding a person's details.
 *
 * The blob store is public - it is shared with the invitations project, whose
 * published invitations serve their photographs from the CDN - and a lead's
 * only other protection is a filename nobody can guess. That is obscurity,
 * not access control: a URL in a log, a browser history or a forwarded link
 * is enough to read somebody's name, email address and enquiry, with no
 * sign-in anywhere. Under GDPR that is our problem, not the visitor's.
 *
 * Vercel's own answer, a private store, is set per store and cannot be mixed
 * with the public one those photographs need, so it would mean provisioning a
 * second store. Encrypting the record instead needs no new infrastructure and
 * covers the same ground: a leaked URL yields ciphertext.
 *
 * AES-256-GCM, which authenticates as well as encrypts - a record that has
 * been tampered with fails to open rather than returning altered contents.
 */

const ALG = "aes-256-gcm";
const IV_BYTES = 12; // 96 bits, what GCM is specified for.
const KEY_BYTES = 32;

type Envelope = { v: 1; alg: "A256GCM"; iv: string; ct: string; tag: string };

let warned = false;

/**
 * The key, or null when none is configured.
 *
 * `RECORD_ENCRYPTION_KEY` is 32 bytes, base64. Generate one with:
 *   node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
 *
 * Losing it means losing every stored record, so it belongs in the project's
 * environment variables and in whatever holds the rest of the passwords - not
 * only in Vercel, which has no way to show it to you again.
 */
export function recordKey(): Buffer | null {
  const raw = process.env.RECORD_ENCRYPTION_KEY;
  if (!raw) return null;

  try {
    const key = Buffer.from(raw, "base64");
    if (key.length !== KEY_BYTES) {
      if (!warned) {
        warned = true;
        console.error(
          `RECORD_ENCRYPTION_KEY must be ${KEY_BYTES} bytes of base64; got ${key.length}. Records will be stored unencrypted.`,
        );
      }
      return null;
    }
    return key;
  } catch {
    return null;
  }
}

export const encryptionConfigured = () => recordKey() !== null;

/**
 * Serialises a record for storage, encrypted when a key is configured.
 *
 * Without a key it falls back to plain JSON and says so, loudly and once.
 * Refusing to write would be worse: an enquiry that was never stored is a
 * lead lost for good, which is the failure this whole store exists to
 * prevent. The /admin page shows the same warning, so it cannot go unnoticed
 * for long.
 */
export function sealRecord(record: unknown): string {
  const key = recordKey();
  const json = JSON.stringify(record, null, 2);
  if (!key) {
    if (!warned) {
      warned = true;
      console.error(
        "RECORD_ENCRYPTION_KEY is not set - leads are being stored unencrypted in a public blob store.",
      );
    }
    return json;
  }

  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv(ALG, key, iv);
  const ct = Buffer.concat([cipher.update(json, "utf8"), cipher.final()]);
  const envelope: Envelope = {
    v: 1,
    alg: "A256GCM",
    iv: iv.toString("base64"),
    ct: ct.toString("base64"),
    tag: cipher.getAuthTag().toString("base64"),
  };
  return JSON.stringify(envelope);
}

function isEnvelope(value: unknown): value is Envelope {
  if (!value || typeof value !== "object") return false;
  const e = value as Partial<Envelope>;
  return e.v === 1 && e.alg === "A256GCM" && typeof e.iv === "string" && typeof e.ct === "string";
}

/**
 * Reads a stored record back.
 *
 * Accepts both shapes on purpose. Records written before this existed are
 * plain JSON, and they have to keep opening - otherwise turning encryption on
 * would hide every enquiry already taken. There is no converter for them: the
 * store is private, reachable only from the running site, so they stay as
 * they were written and are read in place.
 *
 * Returns null rather than throwing on a record that will not open, so one
 * unreadable file cannot empty the whole inbox.
 */
export function openRecord<T>(text: string): T | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return null;
  }

  if (!isEnvelope(parsed)) return parsed as T;

  const key = recordKey();
  if (!key) {
    console.error("An encrypted record was found but RECORD_ENCRYPTION_KEY is not set.");
    return null;
  }

  try {
    const decipher = createDecipheriv(ALG, key, Buffer.from(parsed.iv, "base64"));
    decipher.setAuthTag(Buffer.from(parsed.tag, "base64"));
    const plain = Buffer.concat([
      decipher.update(Buffer.from(parsed.ct, "base64")),
      decipher.final(),
    ]).toString("utf8");
    return JSON.parse(plain) as T;
  } catch {
    // Wrong key, or the record was altered. Either way it is not ours to read.
    console.error("A stored record could not be decrypted - check RECORD_ENCRYPTION_KEY.");
    return null;
  }
}
