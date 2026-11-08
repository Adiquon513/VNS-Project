/* ============================================================
   WCVS — paywall
   One-time $3 unlock. The checkout issues a licence key per
   buyer; the key is checked against the licence API, then kept
   in localStorage so access survives a refresh and works on
   any device that has the key.

   Set these two values from your checkout dashboard:
     checkoutUrl — the hosted checkout link (shareable)
     productId   — the numeric product ID (licence keys enabled)
   Until both are set the site stays open, so an unfinished
   store can never brick the page.
   ============================================================ */
(function () {
  'use strict';

  var CONFIG = {
    checkoutUrl: '',
    productId: '',
    api: 'https://api.lemonsqueezy.com/v1/licenses/validate',
    storageKey: 'wcvs.license',
    graceMs: 72 * 60 * 60 * 1000 /* re-check weekly-ish; unlocks offline for 3 days */
  };

  var root = document.documentElement;
  var gate = null, statusEl = null, form = null, input = null, buy = null;

  /* ── stored key ───────────────────────────────────────── */
  var store = {
    read: function () {
      try { return JSON.parse(localStorage.getItem(CONFIG.storageKey) || 'null'); }
      catch (e) { return null; }
    },
    write: function (key) {
      try {
        localStorage.setItem(CONFIG.storageKey, JSON.stringify({ key: key, at: Date.now() }));
      } catch (e) { /* private mode: unlock lasts this visit only */ }
    },
    clear: function () {
      try { localStorage.removeItem(CONFIG.storageKey); } catch (e) {}
    }
  };

  /* ── gate state ───────────────────────────────────────── */
  function unlock() {
    root.classList.remove('pw-locked');
    if (gate) {
      gate.hidden = true;
      gate.setAttribute('aria-hidden', 'true');
    }
  }

  function lock(focus) {
    root.classList.add('pw-locked');
    if (!gate) return;
    gate.hidden = false;
    gate.removeAttribute('aria-hidden');
    if (focus && buy && document.activeElement !== buy) buy.focus({ preventScroll: true });
  }

  function setStatus(msg, kind) {
    if (!statusEl) return;
    statusEl.textContent = msg || '';
    statusEl.className = 'pw-status' + (kind ? ' ' + kind : '');
  }

  /* ── licence check ────────────────────────────────────── */
  function verify(key) {
    var payload = new URLSearchParams();
    payload.set('license_key', key);

    return fetch(CONFIG.api, {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/x-www-form-urlencoded'
      },
      body: payload
    }).then(function (res) {
      return res.json().catch(function () { return {}; });
    }).then(function (json) {
      var licence = json.license_key || {};

      if (!json.valid) {
        var unknown = new Error('That key was not recognised. Paste the whole key from your receipt.');
        unknown.rejected = true;
        throw unknown;
      }
      if (licence.status === 'expired' || licence.status === 'disabled') {
        var dead = new Error('That key has been ' + licence.status + '.');
        dead.rejected = true;
        throw dead;
      }
      var product = json.meta && json.meta.product_id;
      if (CONFIG.productId && product != null && String(product) !== String(CONFIG.productId)) {
        var wrong = new Error('That key belongs to a different product.');
        wrong.rejected = true;
        throw wrong;
      }
      return true;
    });
  }

  /* ── wiring ───────────────────────────────────────────── */
  function trap(e) {
    if (e.key !== 'Tab' || !gate || gate.hidden) return;
    var items = gate.querySelectorAll('a[href], button, input');
    var list = Array.prototype.filter.call(items, function (el) {
      return !el.disabled && el.offsetParent !== null;
    });
    if (!list.length) return;
    var first = list[0];
    var last = list[list.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  }

  function bind() {
    statusEl = gate.querySelector('[data-pw-status]');
    form = gate.querySelector('[data-pw-form]');
    input = gate.querySelector('#pwKey');
    buy = gate.querySelector('[data-pw-buy]');

    if (buy) buy.href = CONFIG.checkoutUrl;

    if (form && input) {
      form.addEventListener('submit', function (e) {
        e.preventDefault();
        var key = (input.value || '').trim();
        var btn = form.querySelector('button');
        if (!key) {
          setStatus('Paste the key from your receipt first.', 'err');
          input.focus();
          return;
        }
        if (btn) btn.disabled = true;
        setStatus('Checking your key…', '');
        verify(key).then(function () {
          store.write(key);
          setStatus('Unlocked.', 'ok');
          unlock();
        }).catch(function (err) {
          setStatus(
            err && err.rejected
              ? err.message
              : 'Could not reach the licence server. Check your connection and try again.',
            'err'
          );
          input.select();
        }).then(function () {
          if (btn) btn.disabled = false;
        });
      });
    }

    document.addEventListener('keydown', trap, true);
  }

  function boot() {
    gate = document.getElementById('paywall');
    if (!gate) return;

    if (!CONFIG.checkoutUrl || !CONFIG.productId) {
      unlock();
      try {
        console.warn('[WCVS] Paywall not configured: set checkoutUrl and productId in paywall.js. Site stays open until then.');
      } catch (e) {}
      return;
    }

    bind();

    var saved = store.read();
    if (!saved || !saved.key) { lock(true); return; }

    var fresh = Date.now() - saved.at < CONFIG.graceMs;
    if (fresh) unlock(); else lock(false);

    verify(saved.key).then(function () {
      store.write(saved.key);
      unlock();
      setStatus('', '');
    }).catch(function (err) {
      if (err && err.rejected) {
        store.clear();
        lock(true);
        setStatus('Your licence is no longer active. ' + err.message, 'err');
      } else if (!fresh) {
        lock(true);
        setStatus('Could not reach the licence server. Check your connection and try again.', 'err');
      }
      /* offline inside the grace window: stay unlocked */
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
