import { GA4_ID } from "@/lib/tracking";

/**
 * GA4 measurement id, "G-XXXXXXXXXX" - Admin > Data Streams in the property.
 *
 * Not a secret: it ships to the browser inside the tag itself. Lives here
 * rather than inside the component so `<GoogleTagBootstrap>` can ask whether
 * there is any Google tag at all to bootstrap.
 *
 * The constant in `lib/tracking.ts` is the real source, alongside the Ads id
 * and every conversion label; the environment variable only overrides it, for
 * a preview deployment that should report to a different property. It used to
 * be the other way round, and that was a liability: an id that lives only in
 * a Vercel setting is invisible in the diff, so nothing in the code said
 * whether measurement was configured or silently off.
 */
export const GA_ID = process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID || GA4_ID;
