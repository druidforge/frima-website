import { z } from "zod";

import { services } from "@/lib/services";

export const budgetKeys = [
  "under1k",
  "1kTo5k",
  "5kTo15k",
  "over15k",
  "undecided",
] as const;

const serviceIds = services.map((service) => service.id);

/**
 * `name` and `company` both end up in an email *subject* line
 * (`lib/email-templates.ts`), which - unlike the HTML body - is never
 * HTML-escaped, because it isn't HTML. That makes it the field classic
 * email-header injection targets: a value containing a newline could attempt
 * to smuggle extra header-like content into the outgoing message. Stripping
 * control characters here, once, covers every downstream use (both email
 * subjects, both bodies, the values echoed back into the form) without
 * relying on the sending API to have sanitized it first.
 *
 * `\p{Cc}` is the Unicode "control character" category - every C0 control
 * (including \r and \n) plus the C1 range, in one readable pattern rather
 * than an easy-to-typo hex range.
 */
const stripControlChars = (value: string) => value.replace(/\p{Cc}/gu, "");

/**
 * Validation messages are message *keys*, not sentences. The action runs on the
 * server where the visitor's locale is known only from the route, so the client
 * resolves each key through next-intl and the same schema serves all three
 * languages.
 */
export const contactSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, { message: "nameShort" })
    .max(120, { message: "nameLong" })
    .transform(stripControlChars),
  email: z.string().trim().email({ message: "emailInvalid" }).max(200),
  company: z
    .string()
    .trim()
    .max(160)
    .transform(stripControlChars)
    .optional()
    .or(z.literal("")),
  service: z
    .string()
    .refine((v) => v === "other" || serviceIds.includes(v), {
      message: "serviceInvalid",
    })
    .optional()
    .or(z.literal("")),
  budget: z.enum(budgetKeys).optional().or(z.literal("")),
  message: z
    .string()
    .trim()
    .min(12, { message: "messageShort" })
    .max(2000, { message: "messageLong" }),
  consent: z.literal("on", { message: "consentRequired" }),
  /** Honeypot. Real people never fill a hidden field. */
  website: z.literal("").optional(),
});

/** Everything the visitor typed, echoed back so a rejected form keeps it. */
export type ContactValues = {
  name: string;
  email: string;
  company: string;
  service: string;
  budget: string;
  message: string;
  consent: boolean;
};

export type ContactState = {
  status: "idle" | "success" | "error";
  /** Field name -> message key. */
  errors?: Record<string, string>;
  /**
   * Message key for a form-level failure.
   *
   * `errorCaptcha` is deliberately a visible error rather than a silent
   * quarantine: it fires when Turnstile is configured and the browser sent no
   * token or Cloudflare rejected it, which is a bot almost every time - but
   * the remaining cases are a real person whose widget was blocked by an
   * extension or expired on a slow connection, and they need to be told to
   * retry rather than thanked for an enquiry nobody will read.
   */
  formError?: "errorGeneric" | "errorRateLimit" | "errorCaptcha";
  email?: string;
  /**
   * The two classifying answers, echoed back on success so the client can
   * report them to GA4 alongside the conversion.
   *
   * They are not personal data - a service id and a budget band - which is
   * what makes them safe to send to Analytics at all. The visitor's name,
   * address and message deliberately stay on the server.
   */
  service?: string;
  budget?: string;
  /**
   * Set only when an enquiry was really delivered, and the one thing the
   * client checks before reporting a Google Ads conversion.
   *
   * The honeypot branch also answers "success" - on purpose, so a bot cannot
   * tell a rejection from a delivery - and without this marker those
   * submissions would each be counted as a paid lead. Bot conversions do not
   * merely inflate a number: Smart Bidding learns from them and spends the
   * budget chasing more of the same traffic.
   *
   * It is a deliberate trade: a bot that parses this response could in
   * principle notice the field is missing and infer it was caught. Almost
   * none read the response at all, and poisoned bidding data is the more
   * expensive of the two risks.
   */
  counted?: boolean;
  /**
   * React resets an uncontrolled form once its action resolves, so without
   * sending the submitted values back every field empties itself the moment one
   * of them fails validation - the visitor retypes everything to fix a typo in
   * one field. The form re-seeds its defaults from this.
   */
  values?: ContactValues;
};
