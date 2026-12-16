# Conversion tracking — druid-forge.hr

Everything Google Ads and GA4 see from this site, and how to check it still works.

## Where the constants live

`lib/tracking.ts`, at the top. That is the only file to edit when a conversion
action changes in Google Ads.

| Constant | Value | Fires on |
|---|---|---|
| `ADS_ID` | `AW-18403246368` | — |
| `GA4_ID` | `G-ZTQJZJH1WZ` | — |
| `CONVERSIONS.lead` | `AW-18403246368/HjDNCP-Aw-wcEKCCrcdE` ("Website form") | a delivered contact-form enquiry |
| `CONVERSIONS.phone` | `AW-18403246368/pupRCLjeyu0cEKCCrcdE` ("Click to call") | a click on any `tel:` link |
| `CONVERSIONS.whatsapp` | `AW-18403246368/7rdJCKnQ2csdEKCCrcdE` ("WhatsApp click") | a click on any `wa.me` link |

The invitations site reports its leads to a **different** action
(`B3G5CJOZu4sdEKCCrcdE`, "Submit lead form"). One event never fires two
labels — that would count every lead twice and Smart Bidding would learn from
the double.

`tJESCI2E0ssdEKCCrcdE` is a duplicate "Phone click" action in the Ads account
and is deliberately unused.

## What fires, and when

| Event | Google Ads | GA4 | Trigger |
|---|---|---|---|
| Contact form | `CONVERSIONS.lead` | `generate_lead` `{form, service, budget, lang}` | after the server action returns success **and** the enquiry was really delivered |
| Phone click | `CONVERSIONS.phone` | `click_to_call` `{location}` | any `a[href^="tel:"]` |
| WhatsApp click | `CONVERSIONS.whatsapp` | `whatsapp_click` `{location}` | any `a[href*="wa.me"]` or `api.whatsapp.com` |
| Email click | — | `email_click` `{location}` | any `a[href^="mailto:"]` |

Link clicks are handled by one delegated listener, `components/click-tracking.tsx`,
mounted once in the root layout. Do not add tracking to individual links: it
would fire twice. `location` comes from the nearest `data-track-location`
attribute, falling back to the closest landmark's id.

Every conversion carries `value: 1.0`, `currency: 'EUR'` and a
`transaction_id` (a UUID). The transaction id is what stops a reload of the
success page, or a retried beacon, from being counted twice.

The form conversion fires only when the server action returns `counted: true`.
The honeypot branch also answers "success" — on purpose, so a bot learns
nothing — and without that marker every bot submission would be fed to Smart
Bidding as a paid lead.

## Enhanced conversions

`setUserData({ email })` runs immediately before the lead conversion, and only
when the visitor granted the **ads** cookie category. gtag hashes the value
itself; never pre-hash it, or it arrives double-hashed and matches nothing.
The contact form has no telephone field, so email is all there is to match on.

`trackConversion` is deliberately **not** gated on consent — see below.

## Consent Mode v2, and the thing that was actually broken

Defaults are set in `public/gtag-bootstrap.js` (loaded `beforeInteractive`)
and repeated behind the same `if (!window.gtag)` guard in `public/gtag-init.js`
and `lib/google-consent.ts`. Everything non-essential starts `denied`. The
banner (`components/cookie-consent.tsx`, vanilla-cookieconsent) broadcasts
`cc:analytics` and `cc:ads`, which `<GoogleAnalytics>` and `<GoogleAds>` turn
into `consent update` calls.

**This is why Google Ads reported "no tag pings".** The events were firing
correctly all along. But with `ad_storage: denied`, gtag sends the conversion
to `pagead2.googlesyndication.com` and gets a `204` — a cookieless ping that
feeds conversion *modelling* and is never recorded against the conversion
action. Only once consent is granted does the same event go to
`googleadservices.com/pagead/conversion` and count.

No code change can alter that; it is how Consent Mode is designed. The only
lever is how many visitors actively accept. If the account still shows little
data, that is the number to work on, not the tag.

| Consent | `gcs` in the request | Endpoint | Counted? |
|---|---|---|---|
| rejected / ignored | `G100` | `pagead2.googlesyndication.com` → 204 | no, modelling only |
| ads only | `G110` | `googleadservices.com` → 200 | yes |
| ads + analytics | `G111` | `googleadservices.com` → 200 | yes |

## Testing with Tag Assistant

1. Open <https://tagassistant.google.com>, **Add domain**, enter
   `https://druid-forge.hr`, and connect. A tagged window opens.
2. **Reject** the cookie banner first. Click the telephone number. In Tag
   Assistant the request should show `gcs=G100` — proof the denied path still
   sends something, and proof it will not be counted.
3. Reload, **Accept** the banner, and check `gcs=G111`.
4. Then, for each of these, confirm exactly one request with the right
   `label=` and a unique `oid=`:
   - **Contact form** — fill `/hr/kontakt/` and submit. Expect
     `label=HjDNCP-Aw-wcEKCCrcdE`, plus GA4 `generate_lead`. It must fire
     *after* the success panel appears, never on the button press and never
     when a field fails validation.
   - **Telephone** — click any number. Expect `label=pupRCLjeyu0cEKCCrcdE`
     exactly once. Twice means something re-added tracking to a link.
   - **WhatsApp** — click the WhatsApp link. Expect
     `label=7rdJCKnQ2csdEKCCrcdE`.
   - **Email** — click a `mailto:` link. Expect GA4 `email_click` and **no**
     Ads conversion.
5. Navigate between pages afterwards and confirm nothing re-fires: a
   client-side route change must not repeat a conversion.

A conversion can take a few hours to appear in the Ads interface. Tag
Assistant and the browser's network panel are the live check; the account is
not.

---

# Where the leads are kept

The contact form used to send two emails and keep nothing. A Resend outage, a
refused message or a misconfigured sending domain meant the enquiry ceased to
exist — and the visitor was shown an error and asked to try again.

Now every submission is written to storage **before** either email is
attempted (`lib/lead-store.ts`), so a mail failure costs a notification rather
than a lead.

## Reading them

`/admin` is the only reader — see below. The store is private, so a record can
be fetched only by the running site, using credentials Vercel injects into it;
there is no local command that reaches them any more.

A lead badged **E-mail nije poslan** was stored but never notified — nobody
has seen it, so it needs chasing. The server log also carries
`[contact] lead <id> is stored but NOT notified` for the same case.

## One setup step

Connect a Blob store to this Vercel project (Storage → Connect project). A
private store sets `BLOB_STORE_ID`, and the site authenticates to it with the
OIDC token Vercel gives the deployment — there is no long-lived token to paste
or to leak. An older store sets `BLOB_READ_WRITE_TOKEN` instead; either one is
enough. Connecting it does not reach the running site until the next deploy.

**Until that is done, leads are not durably stored**: they fall back to a
`[lead] {...}` line in the server log, which Vercel keeps for days rather than
years. The message body is deliberately left out of that line.

The form's behaviour follows the store:

| store | email | visitor sees | lead |
|---|---|---|---|
| ok | ok | success | kept |
| ok | fails | success | kept, flagged unnotified |
| unavailable | ok | success | email only |
| unavailable | fails | error, values preserved | lost — the case the store exists to remove |

## Reading them in the browser

`/admin` lists them newest first, behind `ADMIN_USERNAME` and
`ADMIN_PASSWORD`. The username is optional and enforced only once set, so an
environment that has not been given one is not locked out of its own leads;
where it is set, both have to be right and the form never says which was
wrong. The page is `noindex, nofollow, nocache`, excluded from the locale
proxy, and not linked from anywhere on the site. Sessions last 12 hours;
changing either credential signs every one of them out. Sign-in is rate
limited to 8 attempts per 10 minutes per IP.

## Encryption at rest

Storage paths are `leads/<id>-<16 hex>.json`, and the store is **private**: a
blob is reachable only by the deployment holding the store's credentials, not
by anyone who learns its URL.

The records are still sealed on top of that, because the two protect against
different things. Private access is a property of the store, and a store that
is private today was public yesterday; encryption at rest means a store
reconnected wrongly, a token that escapes, or a record copied somewhere else
is not the same event as a leaked inbox.

Each record is now sealed with AES-256-GCM before upload
(`lib/record-crypto.ts`) under `RECORD_ENCRYPTION_KEY`. Fetching a blob
directly returns only:

```json
{"v":1,"alg":"A256GCM","iv":"…","ct":"…"}
```

`/admin` decrypts with the key; nothing else can.

**Generate the key once and keep a copy somewhere other than Vercel**, which
cannot show it to you again:

```
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
```

Lose it and every stored lead is lost with it. Rotating it makes older records
unreadable, so decrypt and re-encrypt them first if you ever need to.

If the key is missing the record is stored as plain JSON instead, with a loud
warning in the log. That is deliberate: an unreadable lead is recoverable, a
lost one is not.

## Records written before the key

`openRecord()` reads both shapes, plaintext and sealed. That is what makes
turning encryption on safe: anything written before `RECORD_ENCRYPTION_KEY`
existed keeps opening, and everything written after the key reaches a
deployment is sealed.

There is no converter for the older ones. The script that did this walked blob
URLs with a standalone token, which a private store does not hand out, so the
few plaintext records that predate the key stay plaintext — readable, just not
sealed. If that ever needs fixing, the place to do it is a route inside the
app, which already runs where the store's credentials are.
