/**
 * Content heuristics for contact-form submissions.
 *
 * Turnstile (`lib/turnstile.ts`) is the real gate; this is the layer behind
 * it. It exists for three reasons: Turnstile fails open when it is
 * unconfigured or Cloudflare is unreachable, a token-solving service can buy
 * a bot past it, and a human paid to paste links is not a bot at all.
 *
 * Deliberately scored rather than rule-based. The campaign this was written
 * against sends a message that is nothing but a shortened link, from a
 * made-up contact at a famous brand, with service and budget left empty - but
 * each of those signals on its own also describes a real enquiry. A founder
 * linking their current site, or writing from a Gmail address, or not knowing
 * their budget yet, must never be enough. Only the combination is.
 *
 * No imports: `scripts/check-spam-filter.mjs` loads this file directly under
 * Node's type stripping to tune the threshold against real examples, and an
 * `@/` alias would not resolve there.
 */

/**
 * At or above this, a submission is quarantined: stored, but never emailed
 * and never counted as a conversion. See `scripts/check-spam-filter.mjs` for
 * what real traffic on either side of the line actually scores.
 *
 * Four is chosen so that no single signal can reach it. The heaviest weight
 * here is 3.
 */
export const SPAM_THRESHOLD = 4;

/**
 * Hosts that effectively never appear in a genuine enquiry to a web studio.
 *
 * Mostly link shorteners and redirectors - the point of using one in spam is
 * that the destination cannot be read from the message, which is also what
 * makes the host itself such a clean signal. `share.google` is the one this
 * campaign uses.
 *
 * Matched on the host and any parent domain, so `share.google` also catches
 * `foo.share.google`. Extend this list as the campaign moves.
 */
export const SPAM_HOSTS = [
  "share.google",
  "bit.ly",
  "tinyurl.com",
  "cutt.ly",
  "rb.gy",
  "shorturl.at",
  "t.me",
  "is.gd",
  "ow.ly",
  "buff.ly",
  "rebrand.ly",
  "shorte.st",
  "adf.ly",
  "bc.vc",
  "clck.ru",
  "vk.cc",
  "goo.su",
  "surl.li",
  "lnkd.in",
  "exampletest.com",
];

/**
 * Global brands nobody in this market writes in from.
 *
 * This is a weak signal on its own - weighted 2, so it never crosses the
 * threshold alone - because a real employee of any of these could in
 * principle fill the form in. In practice the bot picks a famous name at
 * random to look substantial, and a genuine enquiry from Audi would not also
 * be a bare link from a Gmail address.
 */
export const BRAND_COMPANIES = [
  "burger king",
  "mcdonalds",
  "coca cola",
  "pepsi",
  "audi",
  "bmw",
  "mercedes",
  "volkswagen",
  "honda",
  "toyota",
  "ford",
  "tesla",
  "nike",
  "adidas",
  "puma",
  "reebok",
  "adobe",
  "microsoft",
  "google",
  "apple",
  "amazon",
  "meta",
  "facebook",
  "netflix",
  "samsung",
  "sony",
  "intel",
  "nvidia",
  "ibm",
  "oracle",
  "bosch",
  "siemens",
  "philips",
  "pfizer",
  "johnson & johnson",
  "johnson and johnson",
  "nestle",
  "unilever",
  "loreal",
  "l'oreal",
  "starbucks",
  "walmart",
  "visa",
  "mastercard",
  "paypal",
  "uber",
  "spotify",
  "disney",
  "shell",
  "ikea",
  "zara",
];

/**
 * Only links a reader could actually click: an explicit scheme, or a
 * `www.` host.
 *
 * Bare hostnames are deliberately not matched. A pattern loose enough to see
 * `example.com` also sees `Next.js`, `Node.js` and `React.js`, which is
 * exactly the vocabulary of a genuine enquiry to this studio - it would put
 * a point on the most promising leads the form receives.
 */
const URL_PATTERN = /(?:https?:\/\/|www\.)[^\s<>()[\]"']+/gi;

/** Markup wrapping a link - a forum-spam habit, never a person typing. */
const LINK_MARKUP = /\[url[=\]]|\[link[=\]]|<a\s+href/i;

/**
 * Obfuscated links: `hxxps://`, `example[dot]com`, `example (dot) com`.
 * Writing a URL so it survives a filter is not something a customer does.
 */
const OBFUSCATED_LINK = /hxxp|\[(?:dot|\.)\]|\((?:dot)\)|\s\(\s*dot\s*\)\s/i;

/**
 * Scripts no visitor writing to a Croatian studio in hr, de or en uses.
 * Catches the Cyrillic and CJK campaigns that arrive alongside this one.
 */
const FOREIGN_SCRIPT =
  /[\p{Script=Cyrillic}\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Thai}\p{Script=Arabic}]/gu;

/**
 * How much of the text has to be in one of those scripts before it counts.
 *
 * Measured as a share rather than a presence, and with a floor, because
 * Croatia is not a monolingual country: a reader called Иван, or an enquiry
 * quoting a few Chinese characters, is writing a perfectly ordinary message.
 * A submission that is *mostly* in a script the site is not published in is
 * a different thing, and that is what these two numbers separate.
 */
const FOREIGN_MIN_CHARS = 8;
const FOREIGN_MIN_SHARE = 0.3;

/** Everything the scorer looks at. A subset of `ContactValues`, by design. */
export type ScorableSubmission = {
  name: string;
  email: string;
  company: string;
  service: string;
  budget: string;
  message: string;
};

export type SpamVerdict = {
  score: number;
  /** Short machine-ish labels, shown in /admin and in the server log. */
  reasons: string[];
  isSpam: boolean;
};

function hostOf(url: string): string {
  const withScheme = /^https?:\/\//i.test(url) ? url : `https://${url}`;
  try {
    return new URL(withScheme).hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return "";
  }
}

/** `share.google` matches `share.google` and `x.share.google`, not `notshare.google`. */
function matchesHost(host: string, listed: string): boolean {
  return host === listed || host.endsWith(`.${listed}`);
}

/** Lowercase, punctuation and spacing flattened, so "Burger-King!" still matches. */
function normalizeCompany(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9&' ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function scoreSubmission(
  submission: ScorableSubmission,
  options: { tooFast?: boolean } = {},
): SpamVerdict {
  const reasons: string[] = [];
  let score = 0;

  const add = (points: number, reason: string) => {
    score += points;
    reasons.push(`${reason} (+${points})`);
  };

  const message = submission.message ?? "";
  const urls = message.match(URL_PATTERN) ?? [];
  const hosts = urls.map(hostOf).filter(Boolean);

  // --- Links -------------------------------------------------------------
  // The campaign's entire payload is a link, so this is where most of the
  // weight sits - but a single link is only worth a point, because a real
  // prospect linking the site they want rebuilt is the single most common
  // reason to paste a URL into this form.
  const spamHost = hosts.find((host) =>
    SPAM_HOSTS.some((listed) => matchesHost(host, listed)),
  );
  if (spamHost) add(3, `link shortener or known spam host: ${spamHost}`);

  if (urls.length >= 2) add(3, `${urls.length} links in the message`);
  else if (urls.length === 1) add(1, "a link in the message");

  if (LINK_MARKUP.test(message)) add(3, "bbcode or html link markup");
  if (OBFUSCATED_LINK.test(message)) add(3, "obfuscated link");

  /**
   * A link with barely any message around it.
   *
   * Measured on the text with the URLs removed, not on the whole message.
   * Total length is the wrong thing to count: a Croatian enquiry reading
   * "our site is https://… and we would like something new, can you call?"
   * is short, entirely ordinary, and was quarantined by the first version of
   * this rule. What actually distinguishes a drive-by is that once the link
   * is taken out there is no enquiry left at all.
   */
  const withoutLinks = message.replace(URL_PATTERN, " ").trim();
  if (urls.length > 0 && withoutLinks.length < 30) {
    add(2, "a link with next to no message around it");
  }

  // --- Who it claims to be from -----------------------------------------
  if (
    submission.company &&
    BRAND_COMPANIES.includes(normalizeCompany(submission.company))
  ) {
    add(2, `global brand as company: ${submission.company}`);
  }

  const text = `${submission.name} ${submission.company} ${message}`;
  const foreign = (text.match(FOREIGN_SCRIPT) ?? []).length;
  const letters = (text.match(/\p{L}/gu) ?? []).length;
  if (
    foreign >= FOREIGN_MIN_CHARS &&
    letters > 0 &&
    foreign / letters >= FOREIGN_MIN_SHARE
  ) {
    // Weighted 3 rather than 2: a message written wholesale in a script this
    // site is not published in is about as strong as the link signals, and at
    // 2 the Cyrillic campaigns slipped under the threshold with nothing else
    // to add - they carry no link at all.
    add(3, "written in a script not used in hr, de or en");
  }

  // --- Shape of the submission ------------------------------------------
  // Both selects untouched. Weak alone - plenty of real enquiries skip them,
  // which is why they are optional - but the bot never fills either.
  if (!submission.service && !submission.budget) {
    add(1, "no service and no budget chosen");
  }

  /**
   * Weighted 1, not 2, and the reason is worth writing down.
   *
   * This measures the gap since Turnstile *solved*, not since the page
   * loaded, and the widget re-solves itself every few minutes
   * (`refresh-expired="auto"` on the form). So a visitor who takes their time
   * writing a long enquiry can have their challenge silently refresh moments
   * before they press submit, and look instantaneous through no fault of
   * their own.
   *
   * At 1 the benign combination cannot reach the threshold on its own: a
   * single link, no service or budget chosen, and an unlucky refresh comes to
   * 3. At 2 it came to 4, and the most careful writers would have been the
   * ones quarantined.
   */
  if (options.tooFast) add(1, "submitted moments after the page was verified");

  // --- Tone --------------------------------------------------------------
  const latin = message.replace(/[^a-zA-Z]/g, "");
  if (latin.length > 20 && latin === latin.toUpperCase()) {
    add(1, "written entirely in capitals");
  }
  if ((message.match(/!/g) ?? []).length > 3) add(1, "excessive exclamation marks");

  return { score, reasons, isSpam: score >= SPAM_THRESHOLD };
}
