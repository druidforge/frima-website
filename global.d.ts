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
}
