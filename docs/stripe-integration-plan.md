# Stripe integration plan — vnsajc.site

Prepared against Stripe API `2026-10-28.endive` and Stripe's `stripe-best-practices`
skill (installed in `.agents/skills/`). This plan replaces the current client-side
Lemon Squeezy licence gate described in §11.

**Business:** vnsajc.site — a research report site (wearable cryothermal–vibrotactile device).
**Stripe surfaces requested:** Payments, Billing.

---

## 1. What gets sold

| Item | Stripe mode | Why |
| --- | --- | --- |
| Report access, **$3 one-time** | `mode: 'payment'` | The core product. One Checkout Session, one grant, access for good. |
| Optional **supporter tier**, monthly | `mode: 'subscription'` | Only if there is ongoing value (updated editions, new chapters, changelog). If there is no recurring deliverable, skip Billing entirely — a subscription you cannot justify churns and generates refunds. |

Billing is therefore **optional** in this plan. Payments is not.

## 2. The constraint that shapes the whole design

`index.html` + `app.js` are served to every visitor. **A Stripe secret key can never
live there**, and any check the browser performs on its own can be undone in devtools.
So the payment logic needs a server, and the current site has none.

The project already has a deployed Cloudflare Worker front end (Sites project
`VNS-Project`, preview live, D1/R2 available and unused). That is the natural home:

```
browser ──▶ Worker ──▶ D1 (entitlements)
              │
              ├──▶ Stripe API   (create Checkout Session, billing portal)
              └──◀─ Stripe webhook (signature-verified, source of truth)
```

- Worker serves the static assets exactly as today, plus `/api/*`.
- `STRIPE_SECRET_KEY` and `STRIPE_WEBHOOK_SECRET` live in **Sites → Secrets**, never in
  git, never in the client bundle.
- D1 table `entitlements` is the record of who paid. The signed cookie is a cache in
  front of it, not the source of truth.

## 3. Stripe objects to create

1. **Product** `WCVS Report` with one **Price** — `$3.00 USD`, one-time.
   One product per plan; never stack tiers onto one product.
2. **Product** `WCVS Supporter` with a monthly recurring Price (optional, §1).
3. **Webhook endpoint** `https://<site-origin>/api/stripe/webhook`, subscribed to
   exactly the events in §5.
4. **Restricted API key** (`rk_…`) for the Worker with the minimum permissions:
   Checkout Sessions write, Billing Portal Sessions write, Customers write/read,
   Prices/Products read. Prefer this over the secret key; if a restricted key blocks a
   call you need, add that one permission rather than switching keys.
5. **Statement descriptor** and public business details for `vnsajc.site`, so buyers
   recognise the charge and disputes stay low.
6. Refund policy and terms pages — Stripe requires reachable policy pages on a live
   account, and they reduce chargeback friction on a $3 digital item.

## 4. Endpoints to build

| Route | Method | Auth | Purpose |
| --- | --- | --- | --- |
| `/api/checkout` | POST | same-origin only | Create Checkout Session, return its URL. `mode: 'payment'` or `'subscription'`. |
| `/api/entitlement` | GET | cookie | Return `{access: true, until?}` for the gate to read on load. |
| `/api/stripe/webhook` | POST | Stripe signature | Verify and fulfil. **No cookie, no CSRF token, raw body.** |
| `/api/portal` | POST | cookie | Create a Billing Portal session (subscriptions only) so buyers can cancel/update cards themselves. |

Rules that apply to all of them:

- **Omit `payment_method_types` everywhere.** Dynamic payment methods are enabled by
  dashboard settings and convert better; hardcoding `['card']` is a documented trap.
- Pass `integration_identifier` on `checkout.sessions.create`, ending in 8 random
  letters, to separate flows in the dashboard.
- `success_url` returns to the report with `{CHECKOUT_SESSION_ID}`; the return page may
  *display* a receipt, but must **not** be what grants access.
- Verify `Origin`/`Sec-Fetch-Site` on the POST routes and set a CSP that allows
  `https://*.stripe.com` in `script-src`/`frame-src`/`connect-src`.

## 5. Fulfilment rules (this is the part that is not optional)

Fulfil only from the webhook, never from the success page: a buyer can pay and lose
their connection before the redirect lands.

Subscribe to and handle:

- `checkout.session.completed` **and** `checkout.session.async_payment_succeeded`,
  each gated on `payment_status !== 'unpaid'`. Fulfilling on `completed` alone grants
  access before delayed payment methods have actually cleared.
- `checkout.session.async_payment_failed` — mark the attempt failed, grant nothing.
- Subscriptions only: `customer.subscription.created|updated|deleted`, `invoice.paid`,
  `invoice.payment_failed` — renewals, dunning and cancellations happen asynchronously.
- Risk side: `charge.refunded`, `charge.dispute.created` (and
  `radar.early_fraud_warning.created` on live subscription volume) so a refund actually
  removes access instead of leaving it in place forever.
- `customer.updated` only if you keep a local copy of customer details.

Implementation notes:

- Verify the `Stripe-Signature` against the raw request body before parsing JSON.
- Make the handler idempotent (unique index on `session_id` / `event.id`) — Stripe
  retries, and duplicates must not double-grant or double-notify.
- Resolve events through Stripe's object graph to the Customer/Subscription, then map
  that ID into D1. Do not use `metadata` as the primary join key.

## 6. Access control

- On fulfilment, write the entitlement row and set an `HttpOnly; Secure; SameSite=Lax`
  cookie containing `customer_id` + expiry, signed with an HMAC secret from the
  Worker env. The gate asks `/api/entitlement`; it never decides on its own.
- For subscriptions, access lasts while `status` is `active`/`trialing` and drops when
  it becomes `canceled`/`unpaid` at period end.
- `localStorage` must not be the record of purchase: it is copyable between machines
  and survives refunds. Replace the current licence-key storage with the cookie.

## 7. Soft gate vs hard gate

Even with Stripe wired up, `index.html` still contains the whole report, so anyone can
read the source. To make the $3 real, the Worker must withhold content:

- Serve a locked shell (title, abstract, price, checkout button) at `/` for requests
  without a valid entitlement cookie.
- Serve the chapter content only when the cookie verifies — either as a separate
  authenticated route (`/report`) or by inserting the chapter sections server-side.

Treat this as a separate step from the Stripe wiring; both are needed for a paywall
that actually holds, and the shell must still render correctly with JS disabled.

## 8. Security checklist

- Restricted key in the platform secret store (`rk_`), separate keys for test and live.
- No key, price ID or webhook secret in `app.js`, HTML, `localStorage`, logs or errors.
- Webhook endpoint allowlisted to Stripe IPs as defence in depth, on top of signature
  verification.
- Rotate keys if anyone with access leaves; audit the repo for `sk_live_` / `rk_live_`
  strings before launch (a pre-commit hook is worth the ten minutes).
- Use a sandbox for development instead of the shared test-mode sandbox, so test
  settings and data stay isolated.

## 9. Tax

Do not enable `automatic_tax` unless a registration is actually active for the buyer's
jurisdiction — Stripe silently collects nothing while looking switched on. For a $3
digital download, decide deliberately: US state economic-nexus thresholds, and EU VAT
(OSS) if selling into the EU. If tax is not being handled, say so on the checkout page
rather than implying it is included.

## 10. Test plan

1. `stripe listen --forward-to localhost:8787/api/stripe/webhook` and use the printed
   signing secret locally.
2. Success: `4242 4242 4242 4242` → entitlement row, cookie set, report visible.
3. 3DS challenge: `4000 0000 0000 3220` → `async_payment_succeeded` path, not `completed`.
4. Decline: `4000 0000 0000 0002` → no entitlement, no console errors.
5. Refund in the dashboard → `charge.refunded` → access revoked on next load.
6. Replay a webhook event → still exactly one entitlement.
7. Signed-out / no cookie → `/api/entitlement` returns `{access:false}`, gate shows.
8. Foreign `Origin` POST to `/api/checkout` → rejected.
9. Kill JS → locked shell still readable and explains the price.

## 11. Review of the existing integration (the $3 Lemon Squeezy gate)

| Area | Current state | Verdict against this plan |
| --- | --- | --- |
| Secret handling | No server key at all; licence checked from the browser against Lemon Squeezy's public validate endpoint | Safe but limited — fine as a soft gate, cannot support refunds, accounts or subscriptions |
| Grant of access | `localStorage` key + 72h offline grace | Copyable between devices, survives refunds; replace with an HttpOnly cookie backed by D1 |
| Fulfilment | No webhook, no email, buyer must copy the key from the receipt | Stripe webhook + emailed receipt/link is strictly better |
| Content protection | Whole report in `index.html`; the class on `<html>` is the only lock | Soft only; §7 is required for a real gate |
| Refunds/revocation | Licence status re-checked, so a disabled key relocks | Shape is right; needs to become a server check |
| Subscriptions | None | Billing is unimplemented |
| Tax | Not handled | Unchanged decision needed |
| Failure mode | Unconfigured → site stays open | Keep this pattern: a missing env var must fail open, never brick the site |

What carries over: the gate markup, focus trap, styles and the UX language. What goes:
the licence form, `localStorage` persistence and the third-party CORS dependency. The
buy button becomes a `POST /api/checkout` → redirect.

## 12. Go-live checklist

- [ ] Stripe account activated, business details and `vnsajc.site` verified
- [ ] Products/Prices created; price IDs in Worker env, not hardcoded in HTML copy
- [ ] Restricted live key + webhook secret in the secret store
- [ ] Webhook endpoint subscribed, signature verification on, one live test event received
- [ ] D1 schema migrated; entitlements table indexed on `session_id` and `customer_id`
- [ ] Emails/receipts working (Stripe sends receipts when enabled on the account)
- [ ] Terms, privacy and refund policy pages published
- [ ] Tax decision recorded
- [ ] Refund of a real $3 purchase confirmed to remove access
- [ ] Test-mode artifacts cleared before switching live keys

## 13. What is needed to start building

1. **A key in the platform secret store**, not in chat: Sites → Secrets →
   `STRIPE_SECRET_KEY` (start with a test/sandbox `rk_test_…`), plus
   `STRIPE_WEBHOOK_SECRET` once the endpoint exists.
2. **A hosting decision** for the Stripe backend: the existing Sites Worker (recommended,
   already provisioned, D1 included) or a separate serverless function.
3. **A decision on Billing**: is there a recurring deliverable worth a monthly price, or
   is this $3 one-time only for now?
