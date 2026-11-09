/* ============================================================
   WCVS — Sites Worker (vnsajc.site)

   The report is only served to buyers. Stripe Checkout is
   created server-side so the secret key never reaches a
   browser, and the D1 row — not the cookie, not the URL — is
   the source of truth for access.

   Bindings, set in Sites → Secrets / Storage:
     STRIPE_SECRET_KEY      rk_test_… or rk_live_…   (server only)
     STRIPE_WEBHOOK_SECRET  whsec_…                  (server only)
     DB                     D1 database              (server/schema.sql)
     PAYWALL_MODE           off | auto | on          (optional)

   auto  — paywall on when both STRIPE_SECRET_KEY and DB exist,
           off otherwise, so a half-configued deploy can never
           take the site down.
   off   — serve everything, no gate. This is how to remove it.
   on    — always gate (checkout still needs the key).
   ============================================================ */

const MODE_FALLBACK = 'auto';
const PRICE_CENTS = 300;
const CURRENCY = 'usd';
const PRODUCT_NAME = 'WCVS — The Autonomic Bridge';
const COOKIE_NAME = 'wcvs_access';
const COOKIE_MAX_AGE = 60 * 60 * 24 * 365;
const STRIPE_API = 'https://api.stripe.com/v1';
const SIGNATURE_TOLERANCE = 300;

/* Only these stay readable without paying. Everything else —
   the report HTML, app.js, the 24 build-log photos — is gated
   by default, so a new file is protected unless listed here. */
const PUBLIC_PATHS = new Set(['/styles.css', '/gate.html', '/favicon.ico', '/robots.txt']);

const encoder = new TextEncoder();

/* ── small helpers ───────────────────────────────────────── */

const hex = (bytes) => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');

function randomToken() {
  return hex(crypto.getRandomValues(new Uint8Array(24)));
}

function equal(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

async function hmacHex(secret, message) {
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', key, encoder.encode(message));
  return hex(new Uint8Array(sig));
}

function json(body, status = 200, headers = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...headers
    }
  });
}

function readCookie(request, name) {
  const raw = request.headers.get('Cookie') || '';
  for (const part of raw.split(';')) {
    const trimmed = part.trim();
    const eq = trimmed.indexOf('=');
    if (eq === -1) continue;
    if (trimmed.slice(0, eq) === name) {
      try {
        return decodeURIComponent(trimmed.slice(eq + 1));
      } catch {
        return trimmed.slice(eq + 1);
      }
    }
  }
  return null;
}

function cookieHeader(token) {
  return `${COOKIE_NAME}=${encodeURIComponent(token)}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${COOKIE_MAX_AGE}`;
}

/* ── Stripe ──────────────────────────────────────────────── */

async function stripe(env, path, params, method = 'POST') {
  const res = await fetch(STRIPE_API + path, {
    method,
    headers: {
      Authorization: `Bearer ${env.STRIPE_SECRET_KEY}`,
      'Content-Type': 'application/x-www-form-urlencoded'
    },
    body: method === 'GET' ? undefined : new URLSearchParams(params).toString()
  });

  const text = await res.text();
  let data = {};
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    data = {};
  }
  if (!res.ok) {
    const err = new Error((data.error && data.error.message) || `Stripe ${res.status}`);
    err.status = res.status;
    err.code = data.error && data.error.code;
    throw err;
  }
  return data;
}

async function verifySignature(rawBody, header, secret) {
  if (!header || !secret) return false;

  let timestamp = null;
  const signatures = [];
  for (const part of header.split(',')) {
    const [k, v] = part.split('=');
    if (!k || !v) continue;
    if (k.trim() === 't') timestamp = v.trim();
    else if (k.trim() === 'v1') signatures.push(v.trim());
  }
  if (!timestamp || !signatures.length) return false;

  const age = Math.abs(Math.floor(Date.now() / 1000) - Number(timestamp));
  if (!Number.isFinite(age) || age > SIGNATURE_TOLERANCE) return false;

  const expected = await hmacHex(secret, `${timestamp}.${rawBody}`);
  return signatures.some((sig) => equal(sig, expected));
}

/* ── entitlements (D1 is authoritative) ──────────────────── */

async function isEntitled(env, token) {
  if (!token || !env.DB) return false;
  const row = await env.DB.prepare('SELECT status FROM entitlements WHERE token = ?').bind(token).first();
  return !!row && row.status === 'active';
}

function paymentIntentOf(session) {
  const pi = session.payment_intent;
  if (!pi) return null;
  return typeof pi === 'string' ? pi : pi.id || null;
}

async function grant(env, session) {
  if (!env.DB || !session || !session.id) return null;

  const email = (session.customer_details && session.customer_details.email) || null;

  await env.DB.prepare(
    `INSERT INTO entitlements (token, session_id, email, payment_intent, amount_total, status)
     VALUES (?, ?, ?, ?, ?, 'active')
     ON CONFLICT(session_id) DO NOTHING`
  )
    .bind(randomToken(), session.id, email, paymentIntentOf(session), session.amount_total ?? null)
    .run();

  const row = await env.DB.prepare('SELECT token FROM entitlements WHERE session_id = ?')
    .bind(session.id)
    .first();

  return row ? row.token : null;
}

async function revoke(env, charge) {
  const pi = charge && charge.payment_intent;
  const id = typeof pi === 'string' ? pi : pi && pi.id;
  if (!id || !env.DB) return;
  await env.DB.prepare("UPDATE entitlements SET status = 'revoked' WHERE payment_intent = ?").bind(id).run();
}

/* ── routes ──────────────────────────────────────────────── */

function paywallMode(env) {
  const mode = String(env.PAYWALL_MODE || MODE_FALLBACK).toLowerCase();
  if (mode === 'off' || mode === 'open' || mode === 'disabled') return 'off';
  if (mode === 'on' || mode === 'enforce') return 'on';
  return env.STRIPE_SECRET_KEY && env.DB ? 'on' : 'off';
}

async function asset(request, env, path) {
  const target = path === '/' || path === '' ? '/index.html' : path;
  const upstream = await env.ASSETS.fetch(
    new Request(new URL(target, request.url), {
      method: request.method === 'HEAD' ? 'HEAD' : 'GET',
      headers: request.headers
    })
  );

  const headers = new Headers(upstream.headers);
  if (!PUBLIC_PATHS.has(path)) {
    headers.set('Cache-Control', 'private, no-store');
    headers.set('X-Robots-Tag', 'noindex');
  }
  return new Response(upstream.body, { status: upstream.status, headers });
}

async function gate(request, env) {
  const upstream = await env.ASSETS.fetch(
    new Request(new URL('/gate.html', request.url), {
      method: 'GET',
      headers: request.headers
    })
  );
  if (upstream.status !== 200) {
    return new Response('This report is paid content.', { status: 402 });
  }
  const headers = new Headers(upstream.headers);
  headers.set('Content-Type', 'text/html; charset=utf-8');
  headers.set('Cache-Control', 'no-store');
  headers.set('X-Robots-Tag', 'noindex');
  return new Response(upstream.body, { status: 200, headers });
}

async function checkoutRoute(request, env, url) {
  if (request.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);
  if (!env.STRIPE_SECRET_KEY || !env.DB) {
    return json(
      { error: 'not_configured', message: 'Payments are not switched on yet.' },
      503
    );
  }

  const origin = url.origin;

  try {
    const session = await stripe(env, '/checkout/sessions', {
      mode: 'payment',
      success_url: `${origin}/?session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${origin}/?canceled=1`,
      'line_items[0][quantity]': 1,
      'line_items[0][price_data][currency]': CURRENCY,
      'line_items[0][price_data][unit_amount]': PRICE_CENTS,
      'line_items[0][price_data][product_data][name]': PRODUCT_NAME,
      'payment_intent_data[description]': 'WCVS field report — one-time access',
      'metadata[sku]': 'wcvs-report',
      'payment_intent_data[metadata][sku]': 'wcvs-report'
    });

    if (!session || !session.url) throw new Error('Stripe returned no checkout url');
    return json({ url: session.url });
  } catch (err) {
    console.error('[wcvs] checkout failed:', err && err.message);
    return json({ error: 'checkout_failed', message: 'Could not start checkout. Try again.' }, 502);
  }
}

async function returnRoute(request, env, url, sessionId) {
  if (!/^cs_[A-Za-z0-9_]+$/.test(sessionId) || !env.STRIPE_SECRET_KEY) {
    return gate(request, env);
  }

  try {
    const session = await stripe(env, `/checkout/sessions/${sessionId}`, {}, 'GET');

    if (session && session.payment_status === 'paid') {
      const token = await grant(env, session);
      if (token) {
        return new Response(null, {
          status: 302,
          headers: { Location: '/?welcome=1', 'Set-Cookie': cookieHeader(token), 'Cache-Control': 'no-store' }
        });
      }
    }
  } catch (err) {
    console.error('[wcvs] return check failed:', err && err.message);
  }

  return gate(request, env);
}

async function webhookRoute(request, env) {
  if (request.method !== 'POST') return new Response('method not allowed', { status: 405 });
  if (!env.STRIPE_WEBHOOK_SECRET) return new Response('webhook not configured', { status: 503 });

  const raw = await request.text();
  const ok = await verifySignature(raw, request.headers.get('stripe-signature'), env.STRIPE_WEBHOOK_SECRET);
  if (!ok) return new Response('bad signature', { status: 400 });

  let event;
  try {
    event = JSON.parse(raw);
  } catch {
    return new Response('bad payload', { status: 400 });
  }

  const object = event && event.data && event.data.object;
  if (!object) return json({ received: true });

  try {
    if (
      (event.type === 'checkout.session.completed' || event.type === 'checkout.session.async_payment_succeeded') &&
      object.payment_status === 'paid'
    ) {
      await grant(env, object);
    } else if (event.type === 'charge.refunded' || event.type === 'charge.dispute.created') {
      await revoke(env, object);
    }
  } catch (err) {
    console.error('[wcvs] webhook handling failed:', err && err.message);
    return new Response('handler error', { status: 500 });
  }

  return json({ received: true });
}

async function entitlementRoute(request, env) {
  const mode = paywallMode(env);
  if (mode === 'off') return json({ entitled: true, paywall: 'off' });
  const entitled = await isEntitled(env, readCookie(request, COOKIE_NAME));
  return json({ entitled, paywall: mode });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname;
    const mode = paywallMode(env);

    if (path === '/api/checkout') return checkoutRoute(request, env, url);
    if (path === '/api/stripe/webhook') return webhookRoute(request, env);
    if (path === '/api/entitlement') return entitlementRoute(request, env);

    if (mode === 'off') return asset(request, env, path);

    const sessionId = url.searchParams.get('session_id');
    if (sessionId) return returnRoute(request, env, url, sessionId);

    if (PUBLIC_PATHS.has(path)) return asset(request, env, path);

    if (await isEntitled(env, readCookie(request, COOKIE_NAME))) {
      return asset(request, env, path);
    }

    return gate(request, env);
  }
};
