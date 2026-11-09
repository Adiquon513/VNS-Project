/* Node harness for server/worker.js — no wrangler, no network.
   Uses real SQLite (node:sqlite) so the schema and SQL are
   exercised, and a stubbed ASSETS + fetch so nothing leaves
   the machine. Run: node server/test.mjs */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHmac } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';

const worker = (await import('./worker.js')).default;
const SCHEMA = readFileSync(new URL('./schema.sql', import.meta.url), 'utf8');

const ORIGIN = 'https://wcvs.test';
const SECRET = 'whsec_test_harness';

/* ── D1 stand-in over real SQLite ────────────────────────── */
function makeDB() {
  const db = new DatabaseSync(':memory:');
  db.exec(SCHEMA);
  return {
    db,
    prepare(sql) {
      const stmt = db.prepare(sql);
      let args = [];
      const api = {
        bind(...next) {
          args = next;
          return api;
        },
        async first() {
          const row = stmt.get(...args);
          return row === undefined ? null : row;
        },
        async run() {
          const info = stmt.run(...args);
          return { success: true, meta: { changes: Number(info.changes) } };
        },
        async all() {
          return { results: stmt.all(...args) };
        }
      };
      return api;
    }
  };
}

/* ── ASSETS stand-in ────────────────────────────────────── */
const REPORT = '<!DOCTYPE html><title>REPORT</title><h1>REPORT-CHAPTER-ONE</h1>';
const GATE = '<!DOCTYPE html><title>GATE</title><h1>This report is $3.</h1>';

function makeAssets() {
  const files = {
    '/index.html': ['text/html; charset=utf-8', REPORT],
    '/gate.html': ['text/html; charset=utf-8', GATE],
    '/styles.css': ['text/css', 'body{margin:0}'],
    '/app.js': ['text/javascript', 'console.log("app")'],
    '/assets/build/01-sketch-pack.jpg': ['image/jpeg', 'JPEGBYTES']
  };
  return {
    async fetch(request) {
      const path = new URL(request.url).pathname;
      const hit = files[path];
      if (!hit) return new Response('not found', { status: 404 });
      return new Response(hit[1], { status: 200, headers: { 'Content-Type': hit[0] } });
    }
  };
}

/* ── Stripe stand-in ────────────────────────────────────── */
const sessions = new Map();
const calls = [];

function installFetch() {
  globalThis.fetch = async (input, init = {}) => {
    const url = typeof input === 'string' ? input : input.url;
    const method = init.method || 'GET';
    calls.push({ url, method, body: init.body ? String(init.body) : null });

    if (url.endsWith('/v1/checkout/sessions') && method === 'POST') {
      return new Response(
        JSON.stringify({
          id: 'cs_test_created',
          object: 'checkout.session',
          url: 'https://checkout.stripe.com/c/pay/cs_test_created'
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    const m = url.match(/\/v1\/checkout\/sessions\/([^/?]+)/);
    if (m && method === 'GET') {
      const session = sessions.get(m[1]);
      if (!session) {
        return new Response(JSON.stringify({ error: { message: 'No such session' } }), { status: 404 });
      }
      return new Response(JSON.stringify(session), { status: 200 });
    }

    return new Response(JSON.stringify({ error: { message: 'unexpected call ' + url } }), { status: 500 });
  };
}

/* ── helpers ─────────────────────────────────────────────── */
function makeEnv(overrides = {}) {
  return {
    ASSETS: makeAssets(),
    DB: makeDB(),
    STRIPE_SECRET_KEY: 'rk_test_harness',
    STRIPE_WEBHOOK_SECRET: SECRET,
    ...overrides
  };
}

const call = (env, path, init = {}) =>
  worker.fetch(new Request(ORIGIN + path, init), env);

function signature(payload, { secret = SECRET, timestamp = Math.floor(Date.now() / 1000) } = {}) {
  const sig = createHmac('sha256', secret).update(`${timestamp}.${payload}`).digest('hex');
  return `t=${timestamp},v1=${sig}`;
}

async function postWebhook(env, event) {
  const payload = JSON.stringify(event);
  return call(env, '/api/stripe/webhook', {
    method: 'POST',
    headers: { 'stripe-signature': signature(payload), 'Content-Type': 'application/json' },
    body: payload
  });
}

let passed = 0;
async function test(name, fn) {
  try {
    await fn();
    passed += 1;
    console.log(`  ok   ${name}`);
  } catch (err) {
    console.error(`  FAIL ${name}`);
    throw err;
  }
}

installFetch();

/* ── tests ───────────────────────────────────────────────── */
await test('auto mode without a key stays open (cannot brick the site)', async () => {
  const env = makeEnv({ STRIPE_SECRET_KEY: undefined });
  const res = await call(env, '/');
  assert.equal(res.status, 200);
  assert.match(await res.text(), /REPORT-CHAPTER-ONE/);
});

await test('unentitled / gets the gate, not the report', async () => {
  const env = makeEnv();
  const res = await call(env, '/');
  const body = await res.text();
  assert.match(body, /This report is \$3/);
  assert.doesNotMatch(body, /REPORT-CHAPTER-ONE/);
  assert.equal(res.headers.get('cache-control'), 'no-store');
});

await test('gated files are withheld: app.js and photos', async () => {
  const env = makeEnv();
  for (const path of ['/app.js', '/assets/build/01-sketch-pack.jpg']) {
    const res = await call(env, path);
    assert.doesNotMatch(await res.text(), /JPEGBYTES|console\.log/, path);
  }
});

await test('public allowlist still loads for the gate page', async () => {
  const env = makeEnv();
  assert.equal((await call(env, '/styles.css')).status, 200);
  const gate = await call(env, '/gate.html');
  assert.equal(gate.status, 200);
  assert.match(await gate.text(), /This report is \$3/);
});

await test('checkout creates a $3 one-time session and returns its url', async () => {
  const env = makeEnv();
  calls.length = 0;
  const res = await call(env, '/api/checkout', { method: 'POST' });
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.url, 'https://checkout.stripe.com/c/pay/cs_test_created');

  const sent = new URLSearchParams(calls[0].body);
  assert.equal(sent.get('mode'), 'payment');
  assert.equal(sent.get('line_items[0][price_data][unit_amount]'), '300');
  assert.equal(sent.get('line_items[0][price_data][currency]'), 'usd');
  assert.match(sent.get('success_url'), /\{CHECKOUT_SESSION_ID\}$/);
  assert.equal(sent.get('payment_method_types'), null, 'must not pin payment methods');
});

await test('checkout refuses cleanly when unconfigured', async () => {
  const env = makeEnv({ STRIPE_SECRET_KEY: undefined, PAYWALL_MODE: 'on' });
  const res = await call(env, '/api/checkout', { method: 'POST' });
  assert.equal(res.status, 503);
  assert.equal((await res.json()).error, 'not_configured');
});

await test('returning from Stripe with a paid session sets a cookie and unlocks', async () => {
  const env = makeEnv();
  sessions.set('cs_test_paid', {
    id: 'cs_test_paid',
    payment_status: 'paid',
    amount_total: 300,
    customer_details: { email: 'buyer@example.com' },
    payment_intent: 'pi_paid'
  });

  const res = await call(env, '/?session_id=cs_test_paid');
  assert.equal(res.status, 302);
  const setCookie = res.headers.get('set-cookie');
  assert.match(setCookie, /wcvs_access=[0-9a-f]{48}/);
  assert.match(setCookie, /HttpOnly/);
  assert.match(setCookie, /Secure/);

  const cookie = setCookie.split(';')[0];
  const report = await call(env, '/', { headers: { Cookie: cookie } });
  assert.match(await report.text(), /REPORT-CHAPTER-ONE/);

  const photo = await call(env, '/assets/build/01-sketch-pack.jpg', { headers: { Cookie: cookie } });
  assert.equal(await photo.text(), 'JPEGBYTES');

  const ent = await call(env, '/api/entitlement', { headers: { Cookie: cookie } });
  assert.equal((await ent.json()).entitled, true);
});

await test('an unpaid session does not unlock', async () => {
  const env = makeEnv();
  sessions.set('cs_test_open', { id: 'cs_test_open', payment_status: 'unpaid' });
  const res = await call(env, '/?session_id=cs_test_open');
  assert.equal(res.status, 200);
  assert.match(await res.text(), /This report is \$3/);
  assert.equal(res.headers.get('set-cookie'), null);
});

await test('a forged session id is ignored without calling Stripe', async () => {
  const env = makeEnv();
  calls.length = 0;
  const res = await call(env, '/?session_id=../evil');
  assert.equal(res.status, 200);
  assert.equal(calls.length, 0);
});

await test('webhook rejects a bad signature and writes nothing', async () => {
  const env = makeEnv();
  const payload = JSON.stringify({
    type: 'checkout.session.completed',
    data: { object: { id: 'cs_forged', payment_status: 'paid' } }
  });
  const res = await call(env, '/api/stripe/webhook', {
    method: 'POST',
    headers: { 'stripe-signature': 't=1,v1=deadbeef' },
    body: payload
  });
  assert.equal(res.status, 400);
  const rows = env.DB.db.prepare('SELECT COUNT(*) AS n FROM entitlements').get();
  assert.equal(rows.n, 0);
});

await test('webhook rejects a stale timestamp (replay)', async () => {
  const env = makeEnv();
  const payload = JSON.stringify({ type: 'checkout.session.completed', data: { object: { id: 'cs_x', payment_status: 'paid' } } });
  const res = await call(env, '/api/stripe/webhook', {
    method: 'POST',
    headers: { 'stripe-signature': signature(payload, { timestamp: Math.floor(Date.now() / 1000) - 3600 }) },
    body: payload
  });
  assert.equal(res.status, 400);
});

await test('a valid webhook grants access without any browser involved', async () => {
  const env = makeEnv();
  const res = await postWebhook(env, {
    type: 'checkout.session.completed',
    data: {
      object: {
        id: 'cs_from_webhook',
        payment_status: 'paid',
        amount_total: 300,
        customer_details: { email: 'webhook@example.com' },
        payment_intent: 'pi_webhook'
      }
    }
  });
  assert.equal(res.status, 200);

  const row = env.DB.db.prepare('SELECT * FROM entitlements WHERE session_id = ?').get('cs_from_webhook');
  assert.equal(row.status, 'active');
  assert.equal(row.amount_total, 300);

  const report = await call(env, '/', { headers: { Cookie: `wcvs_access=${row.token}` } });
  assert.match(await report.text(), /REPORT-CHAPTER-ONE/);
});

await test('replayed webhook does not mint a second entitlement', async () => {
  const env = makeEnv();
  const event = {
    type: 'checkout.session.completed',
    data: { object: { id: 'cs_once', payment_status: 'paid', payment_intent: 'pi_once' } }
  };
  await postWebhook(env, event);
  await postWebhook(env, event);
  const n = env.DB.db.prepare('SELECT COUNT(*) AS n FROM entitlements').get().n;
  assert.equal(n, 1);
});

await test('async payment success also grants', async () => {
  const env = makeEnv();
  await postWebhook(env, {
    type: 'checkout.session.async_payment_succeeded',
    data: { object: { id: 'cs_async', payment_status: 'paid', payment_intent: 'pi_async' } }
  });
  const row = env.DB.db.prepare('SELECT status FROM entitlements WHERE session_id = ?').get('cs_async');
  assert.equal(row.status, 'active');
});

await test('a refund revokes the cookie it was granted to', async () => {
  const env = makeEnv();
  await postWebhook(env, {
    type: 'checkout.session.completed',
    data: { object: { id: 'cs_refund', payment_status: 'paid', payment_intent: 'pi_refund' } }
  });
  const row = env.DB.db.prepare('SELECT token FROM entitlements WHERE session_id = ?').get('cs_refund');
  const cookie = `wcvs_access=${row.token}`;
  assert.match(await (await call(env, '/', { headers: { Cookie: cookie } })).text(), /REPORT-CHAPTER-ONE/);

  const res = await postWebhook(env, {
    type: 'charge.refunded',
    data: { object: { payment_intent: 'pi_refund', refunded: true } }
  });
  assert.equal(res.status, 200);

  const after = await call(env, '/', { headers: { Cookie: cookie } });
  assert.match(await after.text(), /This report is \$3/);
});

await test('PAYWALL_MODE=off removes the gate entirely', async () => {
  const env = makeEnv({ PAYWALL_MODE: 'off' });
  assert.match(await (await call(env, '/')).text(), /REPORT-CHAPTER-ONE/);
  assert.equal((await call(env, '/app.js')).status, 200);
  assert.equal((await call(env, '/api/entitlement')).status, 200);
});

await test('a garbage cookie is just not entitled', async () => {
  const env = makeEnv();
  const res = await call(env, '/', { headers: { Cookie: 'wcvs_access=deadbeef' } });
  assert.match(await res.text(), /This report is \$3/);
});

console.log(`\n${passed} checks passed`);
