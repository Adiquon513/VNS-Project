/* ============================================================
   WCVS — Sites Worker (vnsajc.site)

   Serves the static report, and starts a Stripe Checkout Session
   for the optional "Support this work" link.

   The secret key lives in Sites → Secrets as STRIPE_SECRET_KEY and
   is only ever read here, on the server. No key, no checkout: the
   endpoint answers 503 and the report is unaffected.
   ============================================================ */

const STRIPE_API = 'https://api.stripe.com/v1';

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }
  });
}

/* A small page in the site's own look, so a click that cannot start
   checkout reads as a sentence rather than a wall of JSON. */
function notice(title, detail, status) {
  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<meta name="robots" content="noindex" />
<title>${title} — WCVS</title>
<style>
  :root { color-scheme: dark; }
  body {
    margin: 0; min-height: 100svh; display: grid; place-items: center;
    padding: 28px; background: #05060a; color: #f2efe9;
    font-family: "Space Grotesk", system-ui, -apple-system, sans-serif;
    background-image:
      radial-gradient(70% 55% at 50% -10%, rgba(94, 44, 190, 0.35), transparent 70%),
      radial-gradient(55% 45% at 92% 105%, rgba(9, 92, 84, 0.3), transparent 72%);
  }
  main {
    width: min(430px, 100%); padding: 30px; border-radius: 22px;
    border: 1px solid rgba(255, 255, 255, 0.12);
    background: rgba(11, 9, 24, 0.6);
    -webkit-backdrop-filter: blur(24px); backdrop-filter: blur(24px);
  }
  h1 { margin: 0 0 12px; font-size: 24px; font-weight: 400; letter-spacing: -0.02em; }
  p { margin: 0 0 22px; font-size: 14px; line-height: 1.6; color: rgba(242, 239, 233, 0.6); }
  a {
    display: inline-block; font-family: ui-monospace, monospace; font-size: 10px;
    letter-spacing: 0.16em; text-transform: uppercase; text-decoration: none;
    color: #fff; padding: 12px 20px; border-radius: 100px;
    border: 1px solid rgba(155, 140, 255, 0.45);
    background: rgba(155, 140, 255, 0.12);
  }
</style>
</head>
<body>
<main>
  <h1>${title}</h1>
  <p>${detail}</p>
  <a href="/">Back to the report</a>
</main>
</body>
</html>`;

  return new Response(html, {
    status,
    headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' }
  });
}

/* ── Stripe Checkout ────────────────────────────────────── */

async function createCheckoutSession(env, url) {
  if (!env.STRIPE_SECRET_KEY) {
    return notice(
      'Support isn’t switched on yet',
      'Payments aren’t connected to this site right now — nothing has been charged. The report is free either way.',
      503
    );
  }

  const origin = url.origin;

  /* A $5 tip — the amount is in cents. Checkout Sessions price inline
     prices with unit_amount only, so a pay-what-you-want amount needs a
     custom Price from the Dashboard, passed as { price: 'price_…' }. */
  const form = new URLSearchParams({
    ui_mode: 'hosted_page',
    mode: 'payment',
    billing_address_collection: 'auto',
    'phone_number_collection[enabled]': 'false',
    'automatic_tax[enabled]': 'false',
    allow_promotion_codes: 'false',
    submit_type: 'auto',
    integration_identifier: 'hosted_mobile_app_0001',
    origin_context: 'mobile_app',
    success_url: `${origin}/thanks`,
    cancel_url: `${origin}/`,
    'line_items[0][quantity]': '1'
  });

  /* A Price from the Dashboard — the Studio sample's {{PRICE_ID}} — wins
     when configured, and is the only way to offer a customer-entered
     amount (a "customers choose what to pay" Price). Otherwise the tip
     is a flat $5, which needs no catalogue setup at all. */
  if (env.STRIPE_PRICE_ID) {
    form.set('line_items[0][price]', env.STRIPE_PRICE_ID);
  } else {
    form.set('line_items[0][price_data][currency]', 'usd');
    form.set('line_items[0][price_data][unit_amount]', '500');
    form.set('line_items[0][price_data][product_data][name]', 'Support WCVS research');
  }

  let res;
  let data = {};
  try {
    res = await fetch(`${STRIPE_API}/checkout/sessions`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${env.STRIPE_SECRET_KEY}`,
        'Content-Type': 'application/x-www-form-urlencoded',
        /* Pinned to the version the Studio sample targets, so the
           ui_mode enum is stable regardless of the account default. */
        'Stripe-Version': '2026-10-28.endive'
      },
      body: form.toString()
    });
    data = await res.json().catch(() => ({}));
  } catch (err) {
    console.error('[wcvs] stripe request failed:', err && err.message);
    return notice('Payments are unavailable', 'Stripe could not be reached. Please try again in a moment.', 502);
  }

  if (!res.ok || !data.url) {
    console.error('[wcvs] stripe error:', res.status, data && data.error && data.error.message);
    return notice('Payments are unavailable', 'Stripe declined to start checkout. Please try again later.', 502);
  }

  return Response.redirect(data.url, 303);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname;

    if (path === '/thanks') {
      return notice(
        'Thank you',
        'Your support keeps this work independent, and it changes nothing about the report — that stays free for everyone.',
        200
      );
    }

    if (path === '/api/checkout') {
      if (request.method !== 'GET' && request.method !== 'POST') {
        return json({ error: 'method_not_allowed' }, 405);
      }
      return createCheckoutSession(env, url);
    }

    /* Unknown API paths should 404 rather than fall through to the
       report: a fetch() that receives HTML looks like a success. */
    if (path.startsWith('/api/')) return json({ error: 'not_found' }, 404);

    const response = await env.ASSETS.fetch(request);

    /* Hashed build images and fonts can be cached hard; the HTML
       should revalidate so an edit shows up immediately. */
    const headers = new Headers(response.headers);
    if (path === '/' || path.endsWith('.html')) {
      headers.set('Cache-Control', 'public, max-age=0, must-revalidate');
    }

    return new Response(response.body, { status: response.status, headers });
  }
};
