"use client";

import { useEffect } from "react";

import { CONVERSIONS, newTransactionId, trackConversion, trackEvent } from "@/lib/tracking";

/**
 * One delegated listener for every telephone, WhatsApp and email link on the
 * site.
 *
 * Mounted once in the root layout, so a new "call us" button is counted
 * without anyone remembering to wire it up — which is the failure this
 * replaces. Tracking used to live on a `<CallLink>` component, and so any
 * plain `<a href="tel:">` added anywhere else was silently uncounted.
 *
 * Capture phase, because a link inside a closing drawer or a modal can be
 * unmounted by the time a bubbling listener on `document` would see the event.
 * Nothing is cancelled: no `preventDefault`, no `event_callback`, no timeout.
 * gtag sends over `sendBeacon`, which is not cancelled by the navigation or
 * the hand-off to the dialer that the same click triggers.
 */

/**
 * A short hint about where on the page the link was, for GA4 only — it reads
 * far better in a report than a bare count. Nearest explicit
 * `data-track-location` wins; failing that the closest landmark's id, which
 * covers the sections that already have one.
 */
function locationOf(link: Element): string {
  const tagged = link.closest("[data-track-location]");
  const explicit = tagged?.getAttribute("data-track-location");
  if (explicit) return explicit;

  const landmark = link.closest("header, footer, section[id], main, dialog");
  if (!landmark) return "unknown";
  if (landmark.id) return landmark.id;
  return landmark.tagName.toLowerCase();
}

export function ClickTracking() {
  useEffect(() => {
    const onClick = (event: MouseEvent) => {
      const target = event.target as Element | null;
      const link = target?.closest?.("a[href]");
      if (!link) return;

      // The attribute, not `link.href`: the DOM property resolves a relative
      // URL against the page, which would turn a mailto typo into a same-site
      // link and lose the scheme this match depends on.
      const href = link.getAttribute("href") ?? "";
      const where = locationOf(link);

      if (href.startsWith("tel:")) {
        trackConversion(CONVERSIONS.phone, { transactionId: newTransactionId() });
        trackEvent("click_to_call", { location: where });
        return;
      }

      if (href.includes("wa.me") || href.includes("api.whatsapp.com")) {
        trackConversion(CONVERSIONS.whatsapp, { transactionId: newTransactionId() });
        trackEvent("whatsapp_click", { location: where });
        return;
      }

      // No Ads conversion action for this one: an email click is a weaker
      // signal than a call, and bidding on it would be bidding on a visitor
      // who may never actually send anything.
      if (href.startsWith("mailto:")) {
        trackEvent("email_click", { location: where });
      }
    };

    document.addEventListener("click", onClick, { capture: true });
    return () => document.removeEventListener("click", onClick, { capture: true });
  }, []);

  return null;
}
