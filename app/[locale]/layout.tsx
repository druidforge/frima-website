import type { Metadata } from "next";
import { NextIntlClientProvider, hasLocale } from "next-intl";
import {
  getMessages,
  getTranslations,
  setRequestLocale,
} from "next-intl/server";
import { notFound } from "next/navigation";

import { ClickTracking } from "@/components/click-tracking";
import { CookieConsentLoader } from "@/components/cookie-consent-loader";
import { Footer } from "@/components/footer";
import { GoogleAds } from "@/components/google-ads";
import { GoogleAnalytics } from "@/components/google-analytics";
import { GoogleTagBootstrap } from "@/components/google-tag-bootstrap";
import { RoutePrefetcher } from "@/components/route-prefetcher";
import { SiteHeader } from "@/components/site-header";
import { StructuredData } from "@/components/structured-data";
import { locales, routing, type Locale } from "@/i18n/routing";
import { bricolage, instrument, jetbrains } from "@/lib/fonts";
import { buildAlternates } from "@/lib/metadata";
import { siteUrl } from "@/lib/site";

import "../globals.css";

export function generateStaticParams() {
  return locales.map((locale) => ({ locale }));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();

  const t = await getTranslations({ locale, namespace: "meta.home" });

  return {
    metadataBase: new URL(siteUrl),
    title: {
      default: `Druid Forge — ${t("title")}`,
      template: "%s — Druid Forge",
    },
    description: t("description"),
    alternates: buildAlternates("/", locale),
    robots: {
      index: true,
      follow: true,
      googleBot: { index: true, follow: true, "max-image-preview": "large" },
    },
    // Icons and social images come from the file conventions in `app/`
    // (icon.svg, apple-icon.tsx, opengraph-image.tsx), so no manual list here.
    manifest: "/manifest.webmanifest",
    formatDetection: { telephone: false },
    // Search Console's "HTML tag" verification method. Unset until a
    // property is verified - DNS TXT is the other supported method and
    // doesn't need this at all, so this is optional either way.
    verification: process.env.GOOGLE_SITE_VERIFICATION
      ? { google: process.env.GOOGLE_SITE_VERIFICATION }
      : undefined,
  };
}

export default async function LocaleLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();

  // Opts every page in this segment into static rendering.
  setRequestLocale(locale);

  const t = await getTranslations({ locale, namespace: "common" });

  /**
   * Only the namespaces a Client Component actually reads.
   *
   * `NextIntlClientProvider` serialises whatever it is given into the HTML of
   * every page. Handed the whole catalogue it shipped ~16KB per request,
   * including the full privacy and cookie policies - text that is rendered
   * exclusively on the server, on two pages out of nine.
   *
   * Anything used only through `getTranslations` or in a Server Component
   * stays out: `legal`, `about`, `meta`, `notFound` and `footer`.
   *
   * Adding `useTranslations("x")` to a file marked "use client" means adding
   * "x" here too, or it throws at runtime.
   */
  const messages = await getMessages();
  const clientNamespaces = [
    "common",
    "nav",
    "home",
    "services",
    "contact",
    "cookies",
    "error",
  ] as const;
  const clientMessages = Object.fromEntries(
    clientNamespaces
      .filter((key) => key in messages)
      .map((key) => [key, messages[key as keyof typeof messages]]),
  );

  /**
   * `services` has to stay in the list above - four Client Components read it
   * - but `services.items` is the biggest object in the catalogue and they
   * only ever touch three keys of each service.
   *
   * `name` and `short` are the card labels (`services-showcase`,
   * `home/services-stack`, `other-services-carousel`, `contact-form`), and the
   * whole `tiers` subtree belongs to `service-tiers`, which renders a tier's
   * name, tagline, description, note and inclusion list on the client.
   *
   * Everything else is read on the server and was being serialised into every
   * page for nothing: `metaDescription` (used only in `generateMetadata`), the
   * top-level `included` list, and now `process` and `faq`, which are six
   * services' worth of prose per locale. `service-tiers` gets the service's
   * own `description` as a prop from the page, not from here.
   *
   * Adding a `useTranslations("services.items")` call to a file marked "use
   * client" means checking this projection, or the key arrives `undefined`.
   */
  const clientItemKeys = ["name", "short", "tiers"] as const;
  const items = (messages.services as Record<string, Record<string, unknown>>)
    ?.items;
  if (items) {
    clientMessages.services = {
      ...(clientMessages.services as Record<string, unknown>),
      items: Object.fromEntries(
        Object.entries(items).map(([id, item]) => [
          id,
          Object.fromEntries(
            clientItemKeys
              .filter((key) => key in (item as Record<string, unknown>))
              .map((key) => [key, (item as Record<string, unknown>)[key]]),
          ),
        ]),
      ),
    };
  }

  return (
    <html
      lang={locale}
      className={`${bricolage.variable} ${instrument.variable} ${jetbrains.variable}`}
      suppressHydrationWarning
    >
      <body className="flex min-h-dvh flex-col bg-background text-foreground">
        <NextIntlClientProvider messages={clientMessages}>
          <a
            href="#main"
            className="sr-only focus-visible:not-sr-only focus-visible:fixed focus-visible:left-4 focus-visible:top-4 focus-visible:z-100 focus-visible:rounded-sm focus-visible:bg-ink focus-visible:px-4 focus-visible:py-2 focus-visible:text-paper"
          >
            {t("skipToContent")}
          </a>
          <StructuredData locale={locale as Locale} />
          <SiteHeader />
          <main id="main" className="flex-1">
            {children}
          </main>
          <Footer />
          <CookieConsentLoader />
          <GoogleAnalytics />
          <GoogleAds />
          {/* One delegated listener for every tel:, WhatsApp and mailto link
              on the site - in the layout so it covers pages that have not
              been written yet. */}
          <ClickTracking />
          {/* Lives in the layout so the queue survives navigation: it is worked
              through once per visit, not restarted on every page. */}
          <RoutePrefetcher />
        </NextIntlClientProvider>
        {/* Consent Mode v2 defaults, ahead of both tags. `beforeInteractive`
            only works from the root layout - see
            components/google-tag-bootstrap.tsx. */}
        <GoogleTagBootstrap />
      </body>
    </html>
  );
}
