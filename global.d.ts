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
   * Cloudflare Turnstile, loaded as a plain script on the contact page and
   * rendered explicitly (`?render=explicit`) rather than by class name.
   *
   * Explicit rendering is what lets the form pass real function references as
   * callbacks. The declarative form only accepts the *names* of functions on
   * `window`, which would mean leaking globals out of a React component and
   * keeping them in step with its lifetime.
   */
  turnstile?: {
    /** Returns the widget id used by every other call here. */
    render: (
      container: string | HTMLElement,
      options: {
        sitekey: string;
        language?: string;
        size?: "normal" | "flexible" | "compact";
        theme?: "light" | "dark" | "auto";
        /** Fires with a fresh token each time the challenge is solved. */
        callback?: (token: string) => void;
        /** The token passed its five-minute life and is now worthless. */
        "expired-callback"?: () => void;
        /** The challenge itself could not be completed. */
        "error-callback"?: () => void;
        /** The visitor took too long over an interactive challenge. */
        "timeout-callback"?: () => void;
      },
    ) => string;
    /** Re-runs the challenge, replacing any spent or expired token. */
    reset: (widget?: string | HTMLElement) => void;
    /** Tears the widget down so the script stops tracking a dead container. */
    remove: (widget?: string | HTMLElement) => void;
  };
}
