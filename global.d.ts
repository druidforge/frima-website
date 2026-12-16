/**
 * The Google tag's two globals.
 *
 * gtag.js is loaded as a plain script rather than a typed package, so nothing
 * else in the project declares these. `dataLayer` holds `arguments` objects
 * pushed by the stub in `public/gtag-bootstrap.js`, not a tidy union, which is
 * why it is `unknown[]` — anything narrower would be a guess that only makes
 * the casts noisier.
 */
interface Window {
  dataLayer?: unknown[];
  gtag?: (...args: unknown[]) => void;
  /**
   * Cloudflare Turnstile, loaded as a plain script on the contact page.
   *
   * `reset` re-challenges after a rejected submission: a token is single-use,
   * so one the server turned down leaves a spent widget behind.
   *
   * `remove` tears the widget down when the form unmounts. Turnstile keeps
   * its own registry of live widgets keyed by container, and React takes the
   * container away without telling it - on a successful submission the form
   * is replaced by the thank-you panel, and the script then logs "Cannot find
   * Widget" for something it still believes it is managing.
   */
  turnstile?: {
    reset: (container?: string | HTMLElement) => void;
    remove: (container?: string | HTMLElement) => void;
  };
}
