/**
 * Google Ads conversions and GA4 events — the one place every id and label lives.
 *
 * Changing a conversion action in Google Ads means editing `CONVERSIONS` below
 * and nothing else. The values are not secrets: they ship to the browser
 * inside the tag itself, which is why they are plain constants here rather
 * than environment variables. They used to be env vars, and that was the
 * problem — a label that lives only in a Vercel setting is invisible in the
 * diff, so nobody could tell from the code whether a conversion was wired up
 * or silently no-opping.
 *
 * Every function here is safe to call during server rendering: the module's
 * top level touches no browser API, so a Server Component may import the
 * constants. The `window` access is inside the functions, behind a guard.
 */

export const ADS_ID = "AW-18403246368";
export const GA4_ID = "G-ZTQJZJH1WZ";

/**
 * The conversion actions, as `send_to` values.
 *
 * `lead` is the "Website form" action and belongs to this site's contact form
 * alone. The invitations site reports its orders and enquiries to a different
 * action ("Submit lead form"); see its own `lib/tracking.ts`. One event never
 * fires two labels — that would count every lead twice and distort bidding.
 *
 * `phone` and `whatsapp` are separate actions because Ads counts and bids on a
 * call and a chat separately from a form fill.
 */
export const CONVERSIONS = {
  lead: `${ADS_ID}/HjDNCP-Aw-wcEKCCrcdE`,
  phone: `${ADS_ID}/pupRCLjeyu0cEKCCrcdE`,
  whatsapp: `${ADS_ID}/7rdJCKnQ2csdEKCCrcdE`,
} as const;

type Gtag = (...args: unknown[]) => void;

function gtag(): Gtag | null {
  if (typeof window === "undefined") return null;
  const fn = (window as { gtag?: Gtag }).gtag;
  return typeof fn === "function" ? fn : null;
}

/**
 * Whether the visitor has granted the "ads" cookie category.
 *
 * Held here rather than read from the consent library so that `setUserData`
 * does not have to pull the vanilla-cookieconsent singleton into every bundle
 * that tracks something. `<GoogleAds>` already listens for the `cc:ads` event
 * the banner broadcasts — on first consent, on every later page load, and on
 * every change — and hands the answer here.
 *
 * It starts `false`, which is the safe direction: an un-granted visitor whose
 * state has not arrived yet gets no `user_data`, rather than getting one sent
 * on a guess.
 */
let marketingConsent = false;

export function setMarketingConsent(granted: boolean) {
  marketingConsent = granted;
}

export function hasMarketingConsent() {
  return marketingConsent;
}

/**
 * A per-submission id, so Google discards duplicates.
 *
 * Without one, a visitor who reloads the success page — or a browser that
 * retries the beacon — is counted as a second lead. `randomUUID` needs a
 * secure context, which every page here is, but the fallback keeps this from
 * throwing on an old browser rather than leaving the conversion unsent.
 */
export function newTransactionId(): string {
  const cryptoObj = typeof crypto !== "undefined" ? crypto : undefined;
  if (cryptoObj?.randomUUID) return cryptoObj.randomUUID();
  return `t-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

/**
 * Reports one Google Ads conversion.
 *
 * Deliberately not gated on consent. Under Consent Mode v2 a denied visitor
 * still produces a cookieless ping, which is what lets Google model the
 * conversions it may not attribute directly; withholding the event would
 * throw that away as well. Only `setUserData` is gated, because that really
 * does send the visitor's own details.
 *
 * No `event_callback` and no navigation juggling: nothing here cancels a
 * click, and gtag sends over `sendBeacon`, so the ping survives a page that
 * unloads immediately afterwards.
 */
export function trackConversion(
  sendTo: string,
  opts: { value?: number; transactionId?: string; params?: Record<string, unknown> } = {},
) {
  const send = gtag();
  if (!send) return;
  if (sendTo.includes("REPLACE_")) {
    if (process.env.NODE_ENV !== "production") {
      console.warn(`[tracking] conversion label not configured yet: ${sendTo}`);
    }
    return;
  }

  try {
    send("event", "conversion", {
      send_to: sendTo,
      value: opts.value ?? 1.0,
      currency: "EUR",
      ...(opts.transactionId ? { transaction_id: opts.transactionId } : {}),
      ...opts.params,
    });
  } catch {
    // Measurement must never be the reason a form stops working.
  }
}

/** Sends one GA4 event. Never give this personal data — see `setUserData`. */
export function trackEvent(name: string, params: Record<string, unknown> = {}) {
  const send = gtag();
  if (!send) return;
  try {
    send("event", name, params);
  } catch {
    /* as above */
  }
}

/** Lowercased and trimmed, which is the form Google expects before hashing. */
function normalizeEmail(email: string): string | undefined {
  const value = email.trim().toLowerCase();
  return value.includes("@") ? value : undefined;
}

/**
 * E.164, which for this site's visitors means a Croatian number.
 *
 * Google rejects anything else outright, so a number it cannot read is better
 * left out than sent in a local format. `09…` is the domestic trunk form:
 * dropping the leading zero and prefixing +385 is the whole conversion.
 */
function normalizePhone(phone: string): string | undefined {
  const digits = phone.replace(/[^\d+]/g, "");
  if (!digits) return undefined;
  if (digits.startsWith("+")) return digits.length >= 8 ? digits : undefined;
  if (digits.startsWith("00")) return `+${digits.slice(2)}`;
  if (digits.startsWith("385")) return `+${digits}`;
  if (digits.startsWith("0")) return `+385${digits.slice(1)}`;
  return `+385${digits}`;
}

/**
 * Enhanced conversions: the visitor's own email and telephone number, so Ads
 * can match a conversion to the click that earned it even when the cookie is
 * gone.
 *
 * gtag hashes these itself, with the normalisation Google specifies, and the
 * raw values never leave the page unhashed — so this must not be pre-hashed
 * here, or it arrives double-hashed and matches nothing.
 *
 * Gated on marketing consent, unlike `trackConversion`: a cookieless ping is
 * anonymous, but this is the visitor's identity, and sending it under a denied
 * `ad_user_data` would be exactly the thing Consent Mode exists to prevent.
 * Call it immediately before the conversion event, so the identifiers are
 * attached to it.
 */
export function setUserData({ email, phone }: { email?: string; phone?: string }) {
  if (!marketingConsent) return;
  const send = gtag();
  if (!send) return;

  const normalized: Record<string, string> = {};
  const em = email ? normalizeEmail(email) : undefined;
  const ph = phone ? normalizePhone(phone) : undefined;
  if (em) normalized.email = em;
  if (ph) normalized.phone_number = ph;
  if (!Object.keys(normalized).length) return;

  try {
    send("set", "user_data", normalized);
  } catch {
    /* as above */
  }
}
