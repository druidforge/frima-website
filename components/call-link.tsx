"use client";

/**
 * A phone link.
 *
 * It owns the `tel:` formatting: the href has to be stripped of the spaces
 * that make `site.phone` readable, and that `replace` was otherwise repeated
 * at all four call sites.
 *
 * It no longer reports the conversion itself. `<ClickTracking>` in the root
 * layout now counts every `tel:` link on the site through one delegated
 * listener, so doing it here as well would report two clicks for one tap.
 * What is left is still worth a component: the four call sites sit in Server
 * Components, and the header drawer needs an `onClick` to close itself.
 */
export function CallLink({
  phone,
  className,
  onClick,
  children,
}: {
  phone: string;
  className?: string;
  /**
   * The header drawer uses it to close itself, the same way its ordinary
   * links do - without it, returning from the dialer lands the visitor back
   * on an open menu.
   *
   * Only a Client Component may pass this. The footer and the contact page
   * render `CallLink` from the server, where a function prop does not
   * serialise across the boundary - they pass `phone` and `children` alone,
   * which is why this stays optional rather than becoming part of the shape
   * every caller has to satisfy.
   */
  onClick?: () => void;
  children: React.ReactNode;
}) {
  return (
    <a
      href={`tel:${phone.replace(/\s/g, "")}`}
      className={className}
      onClick={onClick}
    >
      {children}
    </a>
  );
}
