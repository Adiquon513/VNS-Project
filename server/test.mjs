/* Node harness for the simplified server/worker.js — no wrangler,
   no network, no database. Run: node server/test.mjs */

import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';

const worker = (await import('./worker.js')).default;

const ORIGIN = 'https://wcvs.test';
const KEY = 'rk_test_harness';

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

const sessions = new Map();
const calls = [];

globalThis.fetch = async (input, init = {}) => {
  const url = typeof input === 'string' ? input : input.url;
  const method = init.method || 'GET';
  calls.push({ url, method, body: init.body ? String(init.body) : null });

  if (url.endsWith('/v1/checkout/sessions') && method === 'POST') {
    return new Response(
      JSON.stringify({
        id: 'cs_test_created',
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

const makeEnv = (overrides = {}) => ({ ASSETS: makeAssets(), STRIPE_SECRET_KEY: KEY, ...overrides });

const call = (env, path, init = {}) => worker.fetch(new Request(ORIGIN + path, init), env);

function forgeToken({ secret = KEY, expiry = Date.now() + 864e5 } = {}) {
  const exp = String(expiry);
  const sig = createHmac('sha256', secret).update(exp).digest('hex');
  return `${exp}.${sig}`;
}

let passed = 0;
async function test(name, fn) {
  await fn();
  passed += 1;
  console.log(`  ok   ${name}`);
}

await test('auto mode without a key stays open (cannot brick the site)', async () => {
  const env = makeEnv({ STRIPE_SECRET_KEY: undefined });
  const res = await call(env, '/');
  assert.match(await res.text(), /REPORT-CHAPTER-ONE/);
});

await test('unentitled / gets the gate, not the report', async () => {
  const res = await call(makeEnv(), '/');
  const body = await res.text();
  assert.match(body, /This report is \$3/);
  assert.doesNotMatch(body, /REPORT-CHAPTER-ONE/);
  assert.equal(res.headers.get('cache-control'), 'no-store');
});

await test('app.js and the photos are withheld', async () => {
  const env = makeEnv();
  for (const path of ['/app.js', '/assets/build/01-sketch-pack.jpg']) {
    const body = await (await call(env, path)).text();
    assert.doesNotMatch(body, /JPEGBYTES|console\.log/, path);
  }
});

await test('styles.css and the gate page stay public', async () => {
  const env = makeEnv();
  assert.equal((await call(env, '/styles.css')).status, 200);
  assert.match(await (await call(env, '/gate.html')).text(), /This report is \$3/);
});

await test('checkout creates a $3 one-time session and returns its url', async () => {
  const env = makeEnv();
  calls.length = 0;
  const res = await call(env, '/api/checkout', { method: 'POST' });
  assert.equal(res.status, 200);
  assert.equal((await res.json()).url, 'https://checkout.stripe.com/c/pay/cs_test_created');

  const sent = new URLSearchParams(calls[0].body);
  assert.equal(sent.get('mode'), 'payment');
  assert.equal(sent.get('line_items[0][price_data][unit_amount]'), '300');
  assert.match(sent.get('success_url'), /\{CHECKOUT_SESSION_ID\}$/);
  assert.equal(sent.get('payment_method_types'), null, 'must not pin payment methods');
});

await test('checkout refuses cleanly when unconfigured', async () => {
  const env = makeEnv({ STRIPE_SECRET_KEY: undefined, PAYWALL_MODE: 'on' });
  const res = await call(env, '/api/checkout', { method: 'POST' });
  assert.equal(res.status, 503);
  assert.equal((await res.json()).error, 'not_configured');
});

await test('a paid session sets an HttpOnly cookie and unlocks', async () => {
  const env = makeEnv();
  sessions.set('cs_test_paid', { id: 'cs_test_paid', payment_status: 'paid' });

  const res = await call(env, '/?session_id=cs_test_paid');
  assert.equal(res.status, 302);

  const setCookie = res.headers.get('set-cookie');
  assert.match(setCookie, /wcvs_access=\d+\.[0-9a-f]{64}/);
  assert.match(setCookie, /HttpOnly/);
  assert.match(setCookie, /Secure/);
  assert.match(setCookie, /SameSite=Lax/);

  const cookie = setCookie.split(';')[0];
  assert.match(await (await call(env, '/', { headers: { Cookie: cookie } })).text(), /REPORT-CHAPTER-ONE/);
  assert.equal(
    await (await call(env, '/assets/build/01-sketch-pack.jpg', { headers: { Cookie: cookie } })).text(),
    'JPEGBYTES'
  );
  assert.equal((await (await call(env, '/api/entitlement', { headers: { Cookie: cookie } })).json()).entitled, true);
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
  calls.length = 0;
  const res = await call(makeEnv(), '/?session_id=../evil');
  assert.equal(res.status, 200);
  assert.equal(calls.length, 0);
});

await test('a hand-made but correctly signed cookie works (signature is the gate)', async () => {
  const env = makeEnv();
  const cookie = `wcvs_access=${encodeURIComponent(forgeToken())}`;
  assert.match(await (await call(env, '/', { headers: { Cookie: cookie } })).text(), /REPORT-CHAPTER-ONE/);
});

await test('a cookie signed with the wrong secret is refused', async () => {
  const env = makeEnv();
  const cookie = `wcvs_access=${encodeURIComponent(forgeToken({ secret: 'not-the-key' }))}`;
  assert.match(await (await call(env, '/', { headers: { Cookie: cookie } })).text(), /This report is \$3/);
});

await test('an expired cookie is refused', async () => {
  const env = makeEnv();
  const cookie = `wcvs_access=${encodeURIComponent(forgeToken({ expiry: Date.now() - 1000 }))}`;
  assert.match(await (await call(env, '/', { headers: { Cookie: cookie } })).text(), /This report is \$3/);
});

await test('a tampered expiry is refused', async () => {
  const env = makeEnv();
  const [, sig] = forgeToken().split('.');
  const cookie = `wcvs_access=${encodeURIComponent(`${Date.now() + 10 * 864e5}.${sig}`)}`;
  assert.match(await (await call(env, '/', { headers: { Cookie: cookie } })).text(), /This report is \$3/);
});

await test('unknown API paths 404 instead of returning the gate page', async () => {
  const res = await call(makeEnv(), '/api/stripe/webhook', { method: 'POST' });
  assert.equal(res.status, 404);
  assert.equal((await res.json()).error, 'not_found');
});

await test('a garbage cookie is just not entitled', async () => {
  const env = makeEnv();
  assert.match(
    await (await call(env, '/', { headers: { Cookie: 'wcvs_access=deadbeef' } })).text(),
    /This report is \$3/
  );
});

await test('PAYWALL_SECRET signs the cookie when set', async () => {
  const env = makeEnv({ PAYWALL_SECRET: 'separate-signing-secret' });
  const cookie = `wcvs_access=${encodeURIComponent(forgeToken({ secret: 'separate-signing-secret' }))}`;
  assert.match(await (await call(env, '/', { headers: { Cookie: cookie } })).text(), /REPORT-CHAPTER-ONE/);
  const wrong = `wcvs_access=${encodeURIComponent(forgeToken())}`;
  assert.match(await (await call(env, '/', { headers: { Cookie: wrong } })).text(), /This report is \$3/);
});

await test('PAYWALL_MODE=off removes the gate entirely', async () => {
  const env = makeEnv({ PAYWALL_MODE: 'off' });
  assert.match(await (await call(env, '/')).text(), /REPORT-CHAPTER-ONE/);
  assert.equal((await call(env, '/app.js')).status, 200);
  assert.equal((await (await call(env, '/api/entitlement')).json()).entitled, true);
});

console.log(`\n${passed} checks passed`);
