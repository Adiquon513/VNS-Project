# Stripe integration — remaining steps

Hosted Stripe Checkout: the **Support** link posts to the Worker's `/api/checkout`, which
creates a Checkout Session on the server and redirects the supporter to Stripe's payment page.
Card, Apple Pay, Google Pay and Link all appear there automatically — no domain registration
and no client-side Stripe.js.

## Values to Replace

The following values are placeholders or site-specific defaults and should be reviewed before
going live.

**Files containing placeholders:**
- [server/worker.js](server/worker.js)

| Field | Current Value | What to Set |
|---|---|---|
| `mode` | `payment` | One-time charge, correct for a tip/donation. Use `subscription` only if you switch to recurring billing — pay-what-you-want can't be recurring. |
| `success_url` | `<origin>/thanks` | The Worker renders a thank-you page at `/thanks`. Point this at your own page instead if you'd rather host it. |
| `cancel_url` | `<origin>/` | Where a supporter lands if they back out. |
| `line_items[0][price]` | `price_1UZxFPEad0FUASXAjg9TwHhG` | Set as `DEFAULT_PRICE_ID` in [server/worker.js](server/worker.js) — this is the Studio sample's `{{PRICE_ID}}`. A different Price can be used without touching code by setting `STRIPE_PRICE_ID` in Sites → Secrets. |
| `line_items[0].price_data.product_data.name` | `Support WCVS research` | The product name shown on Stripe's page and on receipts. |
| `origin_context` | `mobile_app` | Set by Checkout Studio. This is a **web** page, so `web` is the accurate value; leaving `mobile_app` may apply in-app-purchase optimisations that don't fit. |
| `integration_identifier` | `hosted_mobile_app_0001` | Set by Checkout Studio. Free-form label (max 200 chars) used to group sessions in Stripe reporting; change it to something you'll recognise. |

## Configured Parameters

These were configured in Checkout Studio and are already set correctly.

**Files containing these parameters:**
- [server/worker.js](server/worker.js)

| Parameter | Value |
|---|---|
| `ui_mode` | `hosted_page` |
| `mode` | `payment` |
| `billing_address_collection` | `auto` |
| `phone_number_collection.enabled` | `false` |
| `automatic_tax.enabled` | `false` |
| `allow_promotion_codes` | `false` |
| `submit_type` | `auto` |
| `integration_identifier` | `hosted_mobile_app_0001` |
| `origin_context` | `mobile_app` |

`payment_method_collection` is deliberately absent: Stripe only accepts it in `subscription` mode.

## Setup and next steps

**1. Payment link (what the site uses now).** Support opens the Donation payment link, so the
site needs no key at all — `SUPPORT_URL` in [app.js](app.js) holds the `buy.stripe.com/…` URL.
Change that one line to change the destination, or set it to `''` to hide the links.

**1b. Secret key (only for the Worker path).** To create sessions server-side instead, add
`STRIPE_SECRET_KEY` in Sites → Secrets — a restricted `rk_test_…` key to try it, `rk_live_…` for
real money — and point `SUPPORT_URL` back at `/api/checkout`. Never paste a key into chat or
commit it. Until then `/api/checkout` answers 503 with a short page.

**Note from the Stripe Dashboard:** payment links were reported as paused on this account while
the business is verified. The page loads, but a payment may be refused until any pending action
items are cleared.

**2. API version.** The request pins `Stripe-Version: 2026-10-28.endive`, the version the Studio
sample targets, so `ui_mode: hosted_page` stays valid whatever the account's default is. Delete
that header to follow the account default instead (it must then be `2026-03-25` or later).

**3. Project structure.** The Studio sample's form posts to `/create-checkout-session`; here the
same route is `/api/checkout`, and the page reaches it with ordinary links instead of a form.

```
server/worker.js   – Worker: static assets + GET/POST /api/checkout → 303 to Stripe, + /thanks
app.js             – the Support links point at /api/checkout
STRIPE_INTEGRATION_TODO.md
```

**4. Flow (in use).** Visitor clicks Support (nav pill, menu row, or footer link) → the Stripe
payment link for the Donation product, set as `SUPPORT_URL` in [app.js](app.js) → supporter pays
with card, Apple Pay or Google Pay → Stripe shows its own confirmation page.

The Worker's `GET /api/checkout` is the alternative: it creates the Session server-side, redirects,
and returns to `/thanks` afterwards. It needs `STRIPE_SECRET_KEY`; whichever `SUPPORT_URL` points
at is what the buttons use.

**5. Testing.** Use a test secret key and card `4242 4242 4242 4242`, any future expiry, any CVC,
any postcode. Test-mode sessions are labelled TEST in the Stripe Dashboard. Apple Pay can't be
exercised from a test card in a browser wallet: check it on a real iPhone/Mac with a card in
Wallet against a live or test-mode account, and expect the button only on Apple devices.

**6. Fulfilment.** Nothing is granted, so there is no webhook and no order record: a tip is
complete when Stripe says it is. Payments appear in the Stripe Dashboard under Payments. If you
later sell access or goods, add a webhook endpoint that verifies `Stripe-Signature` and records
the session id before granting anything.

**7. Removing it.** Delete the `/api/checkout` route from `server/worker.js`, or set
`SUPPORT_URL = ''` in [app.js](app.js) to hide every Support link. Both are safe: the report is
static and unaffected.

**Resources:** https://support.stripe.com · https://docs.stripe.com/mcp
