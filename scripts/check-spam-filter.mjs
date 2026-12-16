#!/usr/bin/env node
/**
 * Checks `lib/spam-filter.ts` against real traffic.
 *
 *   node scripts/check-spam-filter.mjs
 *
 * The spam cases below are verbatim from the campaign that prompted the
 * filter - the one that arrived in pairs, one DE and one EN, every fifteen
 * minutes. The legitimate cases are the shapes of enquiry this form actually
 * receives, including the two that look most like spam to a naive rule: a
 * prospect linking the site they want rebuilt, and someone who has not
 * decided on a service or a budget yet.
 *
 * That second list is the point. Catching the spam is easy; the threshold is
 * only defensible if the real enquiries sit clearly below it. Run this after
 * changing any weight in the filter.
 *
 * No build step: Node strips the types from the .ts import on the fly.
 */

import { SPAM_THRESHOLD, scoreSubmission } from "../lib/spam-filter.ts";

const empty = { name: "", email: "", company: "", service: "", budget: "", message: "" };

/** Verbatim from the inbox. */
const spam = [
  {
    ...empty,
    name: "thomas martin",
    email: "sumitsinghshgh0@gmail.com",
    company: "Burger King",
    message:
      ">> https://share.google/poWDC52E5wrjAOjZD <<< Important: your status is currently to a new level. Take note. This creates new opportunities",
  },
  {
    ...empty,
    name: "Robert white",
    email: "sumitsinghshgh0@gmail.com",
    company: "Audi",
    message:
      "> https://share.google/lJcPCLxYg5yxPTwFh < Important: your status is currently to a new level. Take note.",
  },
  {
    ...empty,
    name: "Linda Miller",
    email: "spam@gmail.com",
    company: "Adobe",
    message: "-> https://share.google/flW8uTzEU8gjqw <- This creates new opportunities",
  },
  {
    ...empty,
    name: "Christopher perez",
    email: "spam@gmail.com",
    company: "Pfizer",
    message: ">> https://exampletest.com <<< Take note. This creates new opportunities",
  },
  {
    ...empty,
    name: "Patricia Williams",
    email: "spam@gmail.com",
    company: "Bosch",
    message: ">> https://share.google/e5l8xz2DB4 <<< your status is currently to a new level",
  },
  // Variants the campaign would plausibly move to next.
  {
    ...empty,
    name: "SEO Services",
    email: "seo@example.ru",
    company: "Rank Boost",
    message:
      "Hello! We can boost your rankings!!! Visit https://bit.ly/abc and https://tinyurl.com/xyz today!!!",
  },
  {
    ...empty,
    name: "Иван Петров",
    email: "x@mail.ru",
    company: "Marketing",
    message: "Предлагаем услуги продвижения сайта. Подробности на сайте.",
  },
  {
    // The barest shape there is: a link and nothing else. Only just clears
    // the schema's 12-character minimum on the message.
    ...empty,
    name: "John",
    email: "x@example.com",
    company: "",
    message: "https://promo.example.com/offer",
  },
  {
    ...empty,
    name: "Dave",
    email: "dave@example.com",
    company: "",
    message: "Check this out [url=https://spam.example.com]great offer[/url] for your business",
  },
];

/** The shapes of enquiry this form is actually for. */
const legitimate = [
  {
    ...empty,
    name: "Ana Horvat",
    email: "ana@pekarnicahorvat.hr",
    company: "Pekarnica Horvat",
    service: "web",
    budget: "1kTo5k",
    message:
      "Pozdrav, imamo malu pekarnicu u Zagrebu i trebamo novu web stranicu s katalogom proizvoda i kontakt obrascem. Postojeća stranica je stara skoro deset godina i ne radi dobro na mobitelu. Kada biste imali vremena za razgovor?",
  },
  {
    // The one a naive "no links" rule would lose: a real prospect linking the
    // site they want replaced.
    ...empty,
    name: "Marko Babić",
    email: "marko@studiobabic.hr",
    company: "Studio Babić",
    service: "web",
    budget: "5kTo15k",
    message:
      "Dobar dan, naša trenutna stranica je https://www.studiobabic.hr i htjeli bismo je potpuno redizajnirati. Zanima nas i integracija webshopa. Možete li poslati okvirnu ponudu i rokove?",
  },
  {
    // Short, no service, no budget - a perfectly ordinary first enquiry.
    ...empty,
    name: "Petra Novak",
    email: "petra.novak@gmail.com",
    company: "",
    message: "Zanima me izrada web stranice za mali obrt. Koliko bi to otprilike koštalo?",
  },
  {
    ...empty,
    name: "Thomas Müller",
    email: "t.mueller@handwerk-mueller.de",
    company: "Handwerk Müller GmbH",
    service: "web",
    budget: "undecided",
    message:
      "Guten Tag, wir suchen eine Agentur für eine neue Firmenwebsite. Budget steht noch nicht fest, wir würden uns gern zunächst beraten lassen. Wie sieht Ihr üblicher Ablauf aus?",
  },
  {
    ...empty,
    name: "Sarah Jensen",
    email: "sarah@northlight.io",
    company: "Northlight",
    service: "other",
    budget: "over15k",
    message:
      "Hi! We're a small SaaS company and need help with a marketing site plus ongoing design work. We use Next.js and Node.js already, so a React-based stack would be ideal. Are you taking on new clients this quarter?",
  },
  {
    // Croatia is not monolingual. A Cyrillic *name* on an otherwise ordinary
    // Croatian enquiry must not read as a Cyrillic *campaign* - this is the
    // case the share-and-floor in FOREIGN_MIN_SHARE exists for.
    ...empty,
    name: "Иван Петровић",
    email: "ivan@gradnja-petrovic.hr",
    company: "Gradnja Petrović",
    message:
      "Poštovani, zanima me izrada web stranice za našu građevinsku tvrtku. Imamo oko dvadeset referenci koje bismo htjeli prikazati s fotografijama. Javite mi se kada stignete.",
  },
  {
    // An employee of a global brand really could write in. On its own that
    // must never be enough.
    ...empty,
    name: "Julia Weber",
    email: "julia.weber@bosch.com",
    company: "Bosch",
    service: "web",
    budget: "over15k",
    message:
      "Hello, I'm reaching out from our regional marketing team about a landing page project for the Croatian market. Could we arrange a call next week to discuss scope and timelines?",
  },
];

/**
 * The worst benign case: every signal a real enquiry can innocently trip, at
 * once. One link to their own site, neither select touched, and a Turnstile
 * challenge that happened to auto-refresh just before they pressed submit.
 *
 * This must stay below the threshold. It is the case that decides the weight
 * of `tooFast` in lib/spam-filter.ts - see the note there.
 */
const worstBenign = {
  ...empty,
  name: "Ivan Kovač",
  email: "ivan@kovac-obrt.hr",
  company: "Kovač obrt",
  message:
    "Dobar dan, naša stranica je https://www.kovac-obrt.hr i htjeli bismo nešto novo. Možete li se javiti?",
};

let failures = 0;

const report = (label, cases, expectSpam) => {
  console.log(`\n${label}`);
  for (const submission of cases) {
    const { score, reasons, isSpam } = scoreSubmission(submission);
    const ok = isSpam === expectSpam;
    if (!ok) failures += 1;
    const who = `${submission.name || "(no name)"}${submission.company ? ` / ${submission.company}` : ""}`;
    console.log(`  ${ok ? "ok  " : "FAIL"}  ${String(score).padStart(2)}  ${who}`);
    if (!ok) console.log(`          ${reasons.join(" · ") || "no signals"}`);
  }
};

console.log(`threshold: ${SPAM_THRESHOLD}`);
report("spam (expected at or above the threshold)", spam, true);
report("legitimate (expected below the threshold)", legitimate, false);

{
  const { score, reasons } = scoreSubmission(worstBenign, { tooFast: true });
  const ok = score < SPAM_THRESHOLD;
  if (!ok) failures += 1;
  console.log("\nworst benign case (every innocent signal at once)");
  console.log(`  ${ok ? "ok  " : "FAIL"}  ${String(score).padStart(2)}  ${reasons.join(" · ")}`);
}

if (failures > 0) {
  console.error(`\n${failures} case(s) on the wrong side of the threshold.`);
  process.exit(1);
}
console.log("\nAll cases fall on the expected side of the threshold.");
