/* ============================================================
   WCVS — Sites Worker (vnsajc.site), simplified gate

   Serves the report only to buyers. Stripe Checkout is created
   here, so the secret key never reaches a browser. There is no
   database and no webhook: a buyer gets an HttpOnly cookie that
   is an expiry timestamp signed with HMAC, and the Worker
   verifies that signature on every request.

   Bindings, set in Sites → Secrets:
     STRIPE_SECRET_KEY  rk_test_… or rk_live_…   (required)
     PAYWALL_SECRET     optional, see note below
     PAYWALL_MODE       off | auto | on          (optional)

   PAYWALL_SECRET signs the access cookie. If unset the Stripe
   key is used, which means rolling the Stripe key logs every
   buyer out (they keep access only by buying again — so set
   PAYWALL_SECRET if that matters).

   auto  — gate when STRIPE_SECRET_KEY exists, open when it does
           not, so a half-configued deploy cannot take the site
           down. off — serve everything; this is how to remove
           it. on — always gate.

   Trade-off of this version: a refund cannot revoke access,
   because nothing listens for the refund. The full version with
   a D1 ledger and a verified webhook is commit 7da1401.
   ============================================================ */

const MODE_FALLBACK = 'auto';
const PRICE_CENTS = 300;
const CURRENCY = 'usd';
const PRODUCT_NAME = 'WCVS — The Autonomic Bridge';
const COOKIE_NAME = 'wcvs_access';
const COOKIE_DAYS = 365;
const STRIPE_API = 'https://api.stripe.com/v1';

/* Only these stay readable without paying. The report HTML,
   app.js and all 24 photos are gated by default, so a new file
   is protected unless added here. */
const PUBLIC_PATHS = new Set(['/styles.css', '/gate.html', '/favicon.ico', '/robots.txt']);

const encoder = new TextEncoder();
const DAY_MS = 24 * 60 * 60 * 1000;

const hex = (bytes) => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');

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

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }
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

/* ── the access cookie: "<expiry ms>.<hmac>" ─────────────── */

function cookieSecret(env) {
  return env.PAYWALL_SECRET || env.STRIPE_SECRET_KEY || '';
}

async function issueToken(env) {
  const expiry = String(Date.now() + COOKIE_DAYS * DAY_MS);
  const sig = await hmacHex(cookieSecret(env), expiry);
  return `${expiry}.${sig}`;
}

async function hasAccess(env, token) {
  if (!token || !cookieSecret(env)) return false;
  const cut = token.lastIndexOf('.');
  if (cut <= 0) return false;

  const expiry = token.slice(0, cut);
  const sig = token.slice(cut + 1);
  const when = Number(expiry);
  if (!Number.isFinite(when) || when < Date.now()) return false;

  return equal(sig, await hmacHex(cookieSecret(env), expiry));
}

function cookieHeader(token) {
  return `${COOKIE_NAME}=${encodeURIComponent(token)}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${
    COOKIE_DAYS * 86400
  }`;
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
    throw err;
  }
  return data;
}

/* ── routes ──────────────────────────────────────────────── */

function paywallMode(env) {
  const mode = String(env.PAYWALL_MODE || MODE_FALLBACK).toLowerCase();
  if (mode === 'off' || mode === 'open' || mode === 'disabled') return 'off';
  if (mode === 'on' || mode === 'enforce') return 'on';
  return env.STRIPE_SECRET_KEY ? 'on' : 'off';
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
    new Request(new URL('/gate.html', request.url), { method: 'GET', headers: request.headers })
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
  if (!env.STRIPE_SECRET_KEY) {
    return json({ error: 'not_configured', message: 'Payments are not switched on yet.' }, 503);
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
      'metadata[sku]': 'wcvs-report'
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
      const token = await issueToken(env);
      return new Response(null, {
        status: 302,
        headers: {
          Location: '/?welcome=1',
          'Set-Cookie': cookieHeader(token),
          'Cache-Control': 'no-store'
        }
      });
    }
  } catch (err) {
    console.error('[wcvs] return check failed:', err && err.message);
  }

  return gate(request, env);
}

async function entitlementRoute(request, env) {
  const mode = paywallMode(env);
  if (mode === 'off') return json({ entitled: true, paywall: 'off' });
  return json({ entitled: await hasAccess(env, readCookie(request, COOKIE_NAME)), paywall: mode });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname;
    const mode = paywallMode(env);

    if (path === '/api/checkout') return checkoutRoute(request, env, url);
    if (path === '/api/entitlement') return entitlementRoute(request, env);
    /* Unknown API paths must not fall through to the gate page: a
       webhook poster that gets HTML 200 stops retrying. */
    if (path.startsWith('/api/')) return json({ error: 'not_found' }, 404);

    if (mode === 'off') return asset(request, env, path);

    const sessionId = url.searchParams.get('session_id');
    if (sessionId) return returnRoute(request, env, url, sessionId);

    if (PUBLIC_PATHS.has(path)) return asset(request, env, path);

    if (await hasAccess(env, readCookie(request, COOKIE_NAME))) {
      return asset(request, env, path);
    }

    return gate(request, env);
  }
};
