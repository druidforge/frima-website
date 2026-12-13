import type { Metadata } from "next";

import { bricolage, instrument, jetbrains } from "@/lib/fonts";

import "../globals.css";

/**
 * A root layout of its own.
 *
 * /admin sits outside `app/[locale]`, so nothing here is translated and the
 * locale layout never wraps it - which also keeps the site header, footer,
 * cookie banner and Google tag off a page that is nobody's but ours. The
 * matcher in `proxy.ts` excludes it from next-intl's redirect for the same
 * reason.
 */
export const metadata: Metadata = {
  title: "Leads — Druid Forge",
  // Never in an index, and never summarised in a result even if a URL leaks.
  robots: { index: false, follow: false, nocache: true },
};

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  return (
    <html
      lang="hr"
      className={`${bricolage.variable} ${instrument.variable} ${jetbrains.variable}`}
      suppressHydrationWarning
    >
      <body className="min-h-dvh bg-background text-foreground">{children}</body>
    </html>
  );
}
