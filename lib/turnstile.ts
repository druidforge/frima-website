import "server-only";

/**
 * Cloudflare Turnstile: the proof-of-human gate in front of the contact form.
 *
 * Chosen over reCAPTCHA because it sets no cookie and does no cross-site
 * profiling, which keeps it out of the consent banner entirely - a reCAPTCHA
 * badge would need its own category in `vanilla-cookieconsent` and would stop
 * working for everyone who declines, which is exactly the audience a bot
 * pretends to be in.
 *
 * Two environment variables, both from dash.cloudflare.com > Turnstile:
 *   NEXT_PUBLIC_TURNSTILE_SITE_KEY   rendered into the widget
 *   TURNSTILE_SECRET_KEY             never leaves the server
 *
 * Cloudflare's test keys, for local work:
 *   always passes  1x00000000000000000000AA / 1x0000000000000000000000000000000AA
 *   always blocks  2x00000000000000000000AB / 2x0000000000000000000000000000000AA
 */

const VERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";

/**
 * How recently the challenge must have been solved for the submission to look
 * automated. Turnstile solves on page load, so this measures the gap between
 * the page appearing and the form being posted - a person has not finished
 * reading the first label in three seconds.
 */
const MIN_FILL_MS = 3000;

export const siteKey = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY || "";

export function turnstileConfigured(): boolean {
  return Boolean(process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY && process.env.TURNSTILE_SECRET_KEY);
}

export type TurnstileResult = {
  /**
   * `ok`      Cloudflare vouched for this submission.
   * `failed`  Cloudflare rejected it, or the widget sent nothing. The visitor
   *           is shown an error and can retry - a person whose widget failed
   *           to load must not be silently quarantined.
   * `skipped` No keys configured, or Cloudflare could not be reached. The
   *           submission continues on the content heuristics alone.
   */
  outcome: "ok" | "failed" | "skipped";
  /** Solved and submitted within `MIN_FILL_MS`. A scoring signal, not a block. */
  tooFast: boolean;
};

let warnedUnconfigured = false;

/**
 * Never throws.
 *
 * The failure modes are deliberately asymmetric. A token Cloudflare *rejects*
 * is a hard failure, because that is the whole point of the gate. Cloudflare
 * being unreachable is not: an outage there must not mean the studio stops
 * receiving enquiries, so it degrades to `skipped` and the heuristics decide.
 */
export async function verifyTurnstile(
  token: string,
  ip: string,
): Promise<TurnstileResult> {
  const secret = process.env.TURNSTILE_SECRET_KEY;

  if (!secret || !process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY) {
    if (!warnedUnconfigured) {
      warnedUnconfigured = true;
      console.warn(
        "[turnstile] not configured - the contact form is protected by content heuristics only. " +
          "Set NEXT_PUBLIC_TURNSTILE_SITE_KEY and TURNSTILE_SECRET_KEY.",
      );
    }
    return { outcome: "skipped", tooFast: false };
  }

  // Configured, but the browser sent no token: the script was blocked, the
  // widget errored, or this is a bot posting straight at the action.
  if (!token) return { outcome: "failed", tooFast: false };

  const body = new URLSearchParams({ secret, response: token });
  // Cloudflare rejects anything that is not an address, and "unknown" is what
  // the action falls back to when no forwarding header is present.
  if (ip && ip !== "unknown") body.set("remoteip", ip);
  // Lets a retried verification of the same token return the same answer
  // instead of failing as a replay.
  body.set("idempotency_key", crypto.randomUUID());

  try {
    const response = await fetch(VERIFY_URL, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body,
      cache: "no-store",
      signal: AbortSignal.timeout(5000),
    });

    if (!response.ok) {
      console.error(`[turnstile] siteverify answered ${response.status}`);
      return { outcome: "skipped", tooFast: false };
    }

    const result = (await response.json()) as {
      success?: boolean;
      challenge_ts?: string;
      "error-codes"?: string[];
    };

    if (!result.success) {
      console.warn(`[turnstile] rejected: ${(result["error-codes"] ?? []).join(", ")}`);
      return { outcome: "failed", tooFast: false };
    }

    const solvedAt = result.challenge_ts ? Date.parse(result.challenge_ts) : NaN;
    const tooFast = Number.isFinite(solvedAt) && Date.now() - solvedAt < MIN_FILL_MS;

    return { outcome: "ok", tooFast };
  } catch (error) {
    // Timeout, DNS, TLS - anything that means we never got an answer.
    console.error("[turnstile] could not be reached", error);
    return { outcome: "skipped", tooFast: false };
  }
}
