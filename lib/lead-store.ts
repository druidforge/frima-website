import "server-only";

import { del, get, list, put } from "@vercel/blob";

import type { ContactValues } from "@/lib/contact-schema";
import { openRecord, sealRecord } from "@/lib/record-crypto";

/**
 * Where contact-form enquiries are kept.
 *
 * Until now there was nowhere: the form sent two emails and kept nothing, so
 * a Resend outage, a refused message or a typo in the sending domain meant
 * the enquiry simply ceased to exist. The visitor was shown an error and
 * asked to try again, which the serious ones do and the rest do not.
 *
 * Written *before* either email is attempted, so the enquiry survives a mail
 * failure rather than depending on one.
 *
 * Vercel Blob, in a *private* store of this project's own (`frima-leads`) -
 * not the public one the invitations project serves its photographs from.
 * That difference is why reads go through `get` rather than fetching a blob's
 * URL: a private blob's URL answers an unauthenticated request with a 401,
 * and the old code read `response.ok` and quietly returned nothing, so every
 * lead would have been stored and then listed as absent.
 *
 * Authentication comes from whichever of Vercel's two models is present.
 * Connecting a private store no longer issues a long-lived
 * `BLOB_READ_WRITE_TOKEN`: it sets `BLOB_STORE_ID` and mints a short-lived
 * `VERCEL_OIDC_TOKEN` per request instead, and the SDK falls back to that
 * pair on its own. Checking only for the token is what left enquiries
 * sitting in the server log while /admin reported the store unconfigured.
 *
 * With neither present this degrades to a structured line in the log rather
 * than failing: a log is a poor archive - Vercel keeps it for days, not
 * years - but it is the difference between a recoverable lead and a lost
 * one, and it means the site works unchanged before a store is connected.
 */

const LEAD_PREFIX = "leads/";

export type StoredLead = ContactValues & {
  id: string;
  receivedAt: string;
  locale: string;
  /** Whether our own notification left. False means nobody has been told. */
  emailed: boolean;
  /**
   * Set only when the spam filter flagged this submission. Present means no
   * email was sent for it and no conversion was counted - it is kept so a
   * false positive can still be read and answered from /admin, rather than
   * having been thrown away on a heuristic.
   */
  spam?: { score: number; reasons: string[] };
};

export function leadStoreConfigured(): boolean {
  // Either model will do: a read-write token, or the store id that comes with
  // OIDC. `VERCEL_OIDC_TOKEN` is deliberately not checked - it is minted per
  // request and is not guaranteed to be in the environment at module scope.
  return Boolean(process.env.BLOB_READ_WRITE_TOKEN || process.env.BLOB_STORE_ID);
}

/** A short reference, quotable in a reply. */
export const newLeadId = () =>
  `L${Date.now().toString(36).toUpperCase().slice(-5)}${Math.random()
    .toString(36)
    .toUpperCase()
    .slice(2, 5)}`;

/**
 * 16 hex characters, so the filename cannot be guessed from the reference.
 *
 * Less load-bearing than it once was: the store this writes to is private, so
 * a path is no longer the only thing between an enquiry and anyone who sees
 * its URL. Kept because defence in depth costs nothing here, and because it
 * is part of the record rather than a suffix the store invents - re-writing
 * the same lead replaces it instead of leaving two copies.
 */
export const newLeadSecret = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");

/**
 * Writes the lead down. Returns whether it is durably stored.
 *
 * Never throws: the caller still has two emails to fall back on, and a
 * storage outage must not be the reason a visitor is told their enquiry
 * failed.
 */
export async function storeLead(record: StoredLead, secret: string): Promise<boolean> {
  if (!leadStoreConfigured()) {
    // Not an error: an unconfigured store is the expected state until one is
    // connected. The lead is still recoverable from the log.
    console.warn(`[lead] ${JSON.stringify(redact(record))}`);
    return false;
  }

  try {
    // Encrypted when a key is configured; see lib/record-crypto.ts. The store
    // is public, so the record must not be readable from its URL alone.
    // `private` must match the store. A private store rejects nothing here,
    // but a blob written as public would be readable by URL alone, which is
    // the exposure this store exists to remove.
    await put(`${LEAD_PREFIX}${record.id}-${secret}.json`, sealRecord(record), {
      access: "private",
      contentType: "application/json",
      addRandomSuffix: false,
      allowOverwrite: true,
      cacheControlMaxAge: 60,
    });
    return true;
  } catch (error) {
    console.error(`[lead] could not be stored`, error);
    console.error(`[lead] ${JSON.stringify(redact(record))}`);
    return false;
  }
}

/**
 * What goes in the log when the store is unavailable: enough to make contact
 * again, and not the message body, which is the part most likely to hold
 * something the sender would not want in a log aggregator.
 */
function redact(record: StoredLead) {
  return {
    id: record.id,
    receivedAt: record.receivedAt,
    name: record.name,
    email: record.email,
    company: record.company,
    service: record.service,
    budget: record.budget,
    locale: record.locale,
  };
}

/**
 * Every stored lead, newest first.
 *
 * Read server-side only. Flagged spam is returned alongside everything else -
 * `/admin` splits the two, so a false positive is never hidden from the one
 * page that could rescue it.
 */
export async function listLeads(): Promise<StoredLead[]> {
  if (!leadStoreConfigured()) return [];

  try {
    const found: StoredLead[] = [];
    let cursor: string | undefined;

    for (;;) {
      const page = await list({ prefix: LEAD_PREFIX, cursor, limit: 1000 });
      const records = await Promise.all(
        page.blobs.map(async (blob) => {
          try {
            /**
             * By pathname through `get`, not by URL through `fetch`.
             *
             * A private blob's URL is not a public address: fetching it
             * unauthenticated answers 401, and the previous code treated any
             * non-ok response as "no record" and dropped it. That failed
             * silently in the worst possible way - /admin would have shown
             * "no enquiries yet" with a full store behind it.
             *
             * `useCache: false` because this list is the record of who has
             * written in: a lead answered and deleted a minute ago must not
             * come back from a CDN edge, and a brand new one must not be
             * missing from it.
             */
            const result = await get(blob.pathname, {
              access: "private",
              useCache: false,
            });
            if (!result || result.statusCode !== 200) return null;
            return openRecord<StoredLead>(await new Response(result.stream).text());
          } catch {
            return null;
          }
        }),
      );
      found.push(...records.filter((r): r is StoredLead => r !== null));
      if (!page.hasMore || !page.cursor) break;
      cursor = page.cursor;
    }

    return found.sort((a, b) => b.receivedAt.localeCompare(a.receivedAt));
  } catch {
    return [];
  }
}

/**
 * Removes one lead, once it has been dealt with.
 *
 * Matched by its short reference: the random half of the filename is not
 * something the admin page needs to carry around, and listing already gives
 * us every pathname.
 */
export async function deleteLead(id: string): Promise<boolean> {
  if (!/^L[A-Z0-9]{5,12}$/.test(id) || !leadStoreConfigured()) return false;

  try {
    const exact = new RegExp(`^${LEAD_PREFIX}${id}-[a-f0-9]+\\.json$`);
    let cursor: string | undefined;

    for (;;) {
      const page = await list({ prefix: `${LEAD_PREFIX}${id}`, cursor, limit: 1000 });
      // By pathname, for the same reason `listLeads` reads by pathname: a
      // private blob's URL is not a handle anything can be done with on its
      // own, and `del` takes either.
      const paths = page.blobs.filter((b) => exact.test(b.pathname)).map((b) => b.pathname);
      if (paths.length) {
        await del(paths);
        return true;
      }
      if (!page.hasMore || !page.cursor) return false;
      cursor = page.cursor;
    }
  } catch {
    return false;
  }
}
