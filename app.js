/* ============================================================
   WCVS — interactions
   ============================================================ */
(function () {
  'use strict';

  var reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var clamp = function (v, a, b) { return Math.min(b, Math.max(a, v)); };
  var lerp = function (a, b, t) { return a + (b - a) * t; };
  var $ = function (s, c) { return (c || document).querySelector(s); };
  var $$ = function (s, c) { return Array.prototype.slice.call((c || document).querySelectorAll(s)); };

  /* ── light / dark ─────────────────────────────────────── */
  (function mode() {
    var root = document.documentElement;
    var btn = $('#modeBtn');
    if (!btn) return;

    var paint = function (m) {
      root.setAttribute('data-mode', m);
      var light = m === 'light';
      btn.setAttribute('aria-pressed', String(light));
      btn.setAttribute('aria-label', light ? 'Switch to dark mode' : 'Switch to light mode');
    };

    paint(root.getAttribute('data-mode') === 'light' ? 'light' : 'dark');

    btn.addEventListener('click', function () {
      var next = root.getAttribute('data-mode') === 'light' ? 'dark' : 'light';
      paint(next);
      try { localStorage.setItem('wcvs-mode', next); } catch (e) {}
    });
  })();

  /* ── support link ────────────────────────────────────── */
  /* Stripe payment link for the Donation product. Set it to '' to
     hide every Support link; point it at '/api/checkout' instead
     to use the Worker endpoint (that path needs STRIPE_SECRET_KEY). */
  var SUPPORT_URL = 'https://buy.stripe.com/14A00j5x5cVz0nq7g20oM00';
  (function support() {
    var links = $$('[data-support]');
    if (!links.length) return;
    var url = SUPPORT_URL.trim();
    if (!/^(https:\/\/|\/)/.test(url)) {
      links.forEach(function (a) { if (a.parentNode) a.parentNode.removeChild(a); });
      return;
    }
    var external = /^https:\/\//.test(url);
    links.forEach(function (a) {
      a.href = url;
      if (external) {
        a.target = '_blank';
        a.rel = 'noopener';
      }
      a.removeAttribute('hidden');
    });
  })();

  /* ── loader ──────────────────────────────────────────── */
  (function loader() {
    var el = $('#loader');
    if (!el) return;
    var num = $('[data-load-num]');
    var bar = $('.loader-line i');

    var done = function () {
      el.classList.add('done');
      document.body.classList.add('loaded');
      window.setTimeout(function () { el.classList.add('gone'); }, 1400);
    };

    if (reduce) { el.classList.add('gone'); document.body.classList.add('loaded'); return; }

    var t0 = performance.now(), dur = 820;
    function tick(t) {
      var p = clamp((t - t0) / dur, 0, 1);
      var e = 1 - Math.pow(1 - p, 3);
      if (num) num.textContent = String(Math.round(e * 100)).padStart(3, '0');
      if (bar) bar.style.width = (e * 100) + '%';
      if (p < 1) requestAnimationFrame(tick);
      else window.setTimeout(done, 160);
    }
    requestAnimationFrame(tick);
  })();

  /* ── nav / menu ──────────────────────────────────────── */
  (function nav() {
    var bar = $('#nav');
    var btn = $('#menuBtn');
    var menu = $('#menu');

    var onScroll = function () {
      if (bar) bar.classList.toggle('solid', window.scrollY > 40);
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    onScroll();

    if (btn && menu) {
      var setOpen = function (open) {
        btn.classList.toggle('open', open);
        menu.classList.toggle('open', open);
        btn.setAttribute('aria-expanded', String(open));
        menu.setAttribute('aria-hidden', String(!open));
        document.body.style.overflow = open ? 'hidden' : '';
      };
      btn.addEventListener('click', function () { setOpen(!menu.classList.contains('open')); });
      $$('[data-menu-link]').forEach(function (a) {
        a.addEventListener('click', function () { setOpen(false); });
      });
      document.addEventListener('keydown', function (e) {
        if (e.key === 'Escape') setOpen(false);
      });
    }
  })();

  /* ── progress rail ───────────────────────────────────── */
  (function progress() {
    var fill = $('#progressFill');
    var num = $('#progressNum');
    if (!fill) return;
    var update = function () {
      var h = document.documentElement.scrollHeight - window.innerHeight;
      var p = h > 0 ? clamp(window.scrollY / h, 0, 1) : 0;
      fill.style.height = (p * 100) + '%';
      if (num) num.textContent = String(Math.round(p * 100)).padStart(2, '0');
    };
    window.addEventListener('scroll', update, { passive: true });
    window.addEventListener('resize', update);
    update();
  })();

  /* ── ambient field ───────────────────────────────────── */
  (function field() {
    var cv = $('#field');
    if (!cv) return;
    var ctx = cv.getContext('2d');
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    var w = 0, h = 0, parts = [], raf = null;

    function size() {
      var nw = window.innerWidth, nh = window.innerHeight;
      if (nw === w && nh === h) return; // iOS fires resize on toolbar movement
      w = nw; h = nh;
      cv.width = w * dpr; cv.height = h * dpr;
      cv.style.width = w + 'px'; cv.style.height = h + 'px';
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      var n = clamp(Math.round((w * h) / 26000), 24, 74);
      parts = [];
      for (var i = 0; i < n; i++) {
        parts.push({
          x: Math.random() * w,
          y: Math.random() * h,
          vx: (Math.random() - 0.5) * 0.16,
          vy: (Math.random() - 0.5) * 0.16,
          r: Math.random() * 1.5 + 0.5,
          c: Math.random() > 0.72 ? '155,140,255' : '63,240,210'
        });
      }
    }

    function frame() {
      ctx.clearRect(0, 0, w, h);
      for (var i = 0; i < parts.length; i++) {
        var p = parts[i];
        p.x += p.vx; p.y += p.vy;
        if (p.x < -20) p.x = w + 20; if (p.x > w + 20) p.x = -20;
        if (p.y < -20) p.y = h + 20; if (p.y > h + 20) p.y = -20;

        for (var j = i + 1; j < parts.length; j++) {
          var q = parts[j];
          var dx = p.x - q.x, dy = p.y - q.y;
          var d2 = dx * dx + dy * dy;
          if (d2 < 22000) {
            var a = (1 - d2 / 22000) * 0.14;
            ctx.beginPath();
            ctx.moveTo(p.x, p.y); ctx.lineTo(q.x, q.y);
            ctx.strokeStyle = 'rgba(63,240,210,' + a.toFixed(3) + ')';
            ctx.lineWidth = 0.6;
            ctx.stroke();
          }
        }
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(' + p.c + ',0.5)';
        ctx.fill();
      }
      raf = requestAnimationFrame(frame);
    }

    size();
    window.addEventListener('resize', size);
    if (!reduce) frame();
    else {
      // single static frame
      for (var i = 0; i < parts.length; i++) {
        ctx.beginPath();
        ctx.arc(parts[i].x, parts[i].y, parts[i].r, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(63,240,210,0.3)';
        ctx.fill();
      }
    }
    document.addEventListener('visibilitychange', function () {
      if (reduce) return;
      if (document.hidden) { if (raf) cancelAnimationFrame(raf); raf = null; }
      else if (!raf) frame();
    });
  })();

  /* ── hero schematic ──────────────────────────────────── */
  (function rig() {
    var svg = $('#rig');
    if (!svg) return;
    var NS = 'http://www.w3.org/2000/svg';
    var cx = 230;

    function el(name, attrs) {
      var n = document.createElementNS(NS, name);
      for (var k in attrs) n.setAttribute(k, attrs[k]);
      return n;
    }

    var g = el('g', {});

    // two 10 mm braided copper cold straps, two Peltiers bonded to each
    [-26, 26].forEach(function (sx) {
      g.appendChild(el('line', {
        x1: cx + sx, y1: 126, x2: cx + sx, y2: 712, class: 'rig-strap'
      }));
      g.appendChild(el('line', {
        x1: cx + sx, y1: 126, x2: cx + sx, y2: 712, class: 'rig-strap-core'
      }));
      [252, 556].forEach(function (py) {
        g.appendChild(el('rect', {
          x: cx + sx - 11, y: py, width: 22, height: 30, rx: 2, class: 'rig-peltier'
        }));
      });
    });

    // spine
    g.appendChild(el('line', { x1: cx, y1: 112, x2: cx, y2: 720, class: 'rig-spine' }));

    // ticks T1–T12
    for (var i = 0; i < 12; i++) {
      var y = 132 + i * 49;
      g.appendChild(el('line', { x1: cx - 15, y1: y, x2: cx + 15, y2: y, class: 'rig-tick' }));
      var lab = el('text', { x: cx + 26, y: y + 3, class: 'rig-label' });
      lab.textContent = 'T' + (i + 1);
      if (i % 2 === 0) g.appendChild(lab);
    }

    // eight nodes down the midline of the frame
    for (var k = 0; k < 8; k++) {
      var ny = 150 + k * 72;
      var grp = el('g', { class: 'rig-node-group', style: 'animation-delay:' + (k * 0.18) + 's' });
      grp.appendChild(el('circle', { cx: cx, cy: ny, r: 12, class: 'node-halo', stroke: 'rgba(63,240,210,.32)' }));
      grp.appendChild(el('circle', { cx: cx, cy: ny, r: 4.4, class: 'node' }));
      g.appendChild(grp);
    }

    // four more attached outboard of the frame
    [[-58, 300], [58, 300], [-58, 520], [58, 520]].forEach(function (p, j) {
      var ag = el('g', { class: 'rig-node-group', style: 'animation-delay:' + (j * 0.3 + 0.2) + 's' });
      ag.appendChild(el('line', {
        x1: cx + p[0], y1: p[1], x2: cx, y2: p[1],
        stroke: 'rgba(63,240,210,.24)', 'stroke-width': '1'
      }));
      ag.appendChild(el('circle', { cx: cx + p[0], cy: p[1], r: 11, class: 'node-halo', stroke: 'rgba(63,240,210,.3)' }));
      ag.appendChild(el('circle', { cx: cx + p[0], cy: p[1], r: 4.2, class: 'node' }));
      g.appendChild(ag);
    });

    // tragus pods — separate actuators in holders, stuck on with adhesive pads
    [118, 342].forEach(function (wx, idx) {
      var pg = el('g', { class: 'rig-node-group', style: 'animation-delay:' + (idx * 0.9 + 0.4) + 's' });
      pg.appendChild(el('path', {
        d: 'M' + cx + ' 128 C ' + (cx + (wx - cx) * 0.5) + ' 92, ' + (wx + (wx > cx ? 24 : -24)) + ' 72, ' + wx + ' 54',
        class: 'rig-wing'
      }));
      pg.appendChild(el('rect', { x: wx - 13, y: 22, width: 26, height: 30, rx: 9, class: 'rig-pad' }));
      pg.appendChild(el('circle', { cx: wx, cy: 37, r: 5, fill: '#9b8cff' }));
      g.appendChild(pg);
    });

    var wl = el('text', { x: 230, y: 12, class: 'rig-label', 'text-anchor': 'middle' });
    wl.textContent = 'TRAGUS PADS · ADHESIVE';
    g.appendChild(wl);

    var sl = el('text', { x: 230, y: 752, class: 'rig-label', 'text-anchor': 'middle' });
    sl.textContent = '19 IN · 8 + 4 NODES · 2 CU STRAPS · 4 PELTIERS';
    g.appendChild(sl);

    svg.appendChild(g);

    // pointer parallax
    var frame = $('.fig-frame');
    var hero = $('.hero');
    if (frame && hero && !reduce && window.matchMedia('(pointer:fine)').matches) {
      hero.addEventListener('mousemove', function (e) {
        var r = hero.getBoundingClientRect();
        var dx = (e.clientX - r.left) / r.width - 0.5;
        var dy = (e.clientY - r.top) / r.height - 0.5;
        frame.style.transform = 'rotateY(' + (dx * 7).toFixed(2) + 'deg) rotateX(' + (-dy * 7).toFixed(2) + 'deg)';
      });
      hero.addEventListener('mouseleave', function () { frame.style.transform = ''; });
    }
  })();

  /* ── cursor ──────────────────────────────────────────── */
  (function cursor() {
    if (reduce || !window.matchMedia('(pointer:fine)').matches) return;
    var dot = $('#cursor'), ring = $('#cursorRing');
    if (!dot || !ring) return;
    var mx = 0, my = 0, rx = 0, ry = 0;

    document.body.classList.add('has-cursor');
    window.addEventListener('mousemove', function (e) {
      mx = e.clientX; my = e.clientY;
      dot.style.transform = 'translate3d(' + (mx - 2.5) + 'px,' + (my - 2.5) + 'px,0)';
      if (!document.body.classList.contains('cursor-active')) document.body.classList.add('cursor-active');
    }, { passive: true });

    (function loop() {
      rx = lerp(rx, mx, 0.16); ry = lerp(ry, my, 0.16);
      ring.style.transform = 'translate3d(' + (rx - ring.offsetWidth / 2) + 'px,' + (ry - ring.offsetHeight / 2) + 'px,0)';
      requestAnimationFrame(loop);
    })();

    var hot = 'a, button, .card, .panel, .storm-btn, .dash-btn, [data-tilt]';
    document.addEventListener('mouseover', function (e) {
      if (e.target.closest && e.target.closest(hot)) ring.classList.add('hot');
    });
    document.addEventListener('mouseout', function (e) {
      if (e.target.closest && e.target.closest(hot)) ring.classList.remove('hot');
    });
    document.addEventListener('mouseleave', function () {
      document.body.classList.remove('cursor-active');
    });
  })();

  /* ── reveal + counters ───────────────────────────────── */
  (function reveals() {
    var items = $$('[data-reveal]');
    if (!items.length) return;

    function countUp(node) {
      var target = parseFloat(node.getAttribute('data-count')) || 0;
      var from = parseFloat(node.getAttribute('data-from')) || 0;
      var dur = 1500, t0 = performance.now();
      var fmt = function (v) {
        var s = Math.round(v);
        return target >= 1000 ? s.toLocaleString('en-US') : String(s);
      };
      if (reduce) { node.textContent = fmt(target); return; }
      (function step(t) {
        var p = clamp((t - t0) / dur, 0, 1);
        var e = 1 - Math.pow(1 - p, 4);
        node.textContent = fmt(lerp(from, target, e));
        if (p < 1) requestAnimationFrame(step);
        else node.textContent = fmt(target);
      })(t0);
    }

    var reveal = function (el) {
      if (el.classList.contains('in')) return;
      el.classList.add('in');
      $$('[data-count]', el).forEach(function (n) {
        if (!n.dataset.done) { n.dataset.done = '1'; countUp(n); }
      });
    };

    if (!('IntersectionObserver' in window)) {
      items.forEach(reveal);
      return;
    }

    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) {
        if (!en.isIntersecting) return;
        reveal(en.target);
        io.unobserve(en.target);
      });
    }, { threshold: 0.14, rootMargin: '0px 0px -6% 0px' });

    items.forEach(function (el) { io.observe(el); });

    /* A deep link or a restored scroll position can skip whole sections; anything
       already at or above the fold is revealed instead of staying invisible. */
    var queued = false;
    var onScroll = function () {
      if (queued) return;
      queued = true;
      requestAnimationFrame(sweep);
    };
    var sweep = function () {
      queued = false;
      var vh = window.innerHeight, pending = 0;
      items.forEach(function (el) {
        if (el.classList.contains('in')) return;
        if (el.getBoundingClientRect().top < vh) {
          reveal(el);
          io.unobserve(el);
        } else {
          pending++;
        }
      });
      if (!pending) {
        window.removeEventListener('scroll', onScroll);
        window.removeEventListener('resize', onScroll);
      }
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll);
    window.addEventListener('hashchange', onScroll);
    onScroll();
  })();

  /* ── mechanism scroll scene ──────────────────────────── */
  (function mechanism() {
    var sec = $('[data-mech]');
    var svg = $('#mechSvg');
    if (!sec || !svg) return;

    // populate the thoracic schematic: 12 vertebral ticks, 8 midline + 4 attached nodes
    (function buildSpine() {
      var NS = 'http://www.w3.org/2000/svg';
      var g = document.getElementById('spineTicks');
      if (!g) return;
      var mk = function (name, attrs) {
        var n = document.createElementNS(NS, name);
        for (var k in attrs) n.setAttribute(k, attrs[k]);
        return n;
      };
      for (var i = 0; i < 12; i++) {
        var ty = 200 + i * 37;
        g.appendChild(mk('line', {
          x1: 316, y1: ty, x2: 344, y2: ty,
          stroke: 'rgba(242,239,233,.15)', 'stroke-width': '1'
        }));
      }
      for (var n = 0; n < 8; n++) {
        var ny = 214 + n * 48;
        g.appendChild(mk('circle', {
          cx: 330, cy: ny, r: 8, fill: 'none',
          stroke: 'rgba(168,140,255,.30)'
        }));
        g.appendChild(mk('circle', {
          cx: 330, cy: ny, r: 3.2, fill: '#a88cff', opacity: '0.9'
        }));
      }
      [[-34, 302], [34, 302], [-34, 490], [34, 490]].forEach(function (p) {
        g.appendChild(mk('line', {
          x1: 330 + p[0], y1: p[1], x2: 330, y2: p[1],
          stroke: 'rgba(168,140,255,.22)', 'stroke-width': '1'
        }));
        g.appendChild(mk('circle', {
          cx: 330 + p[0], cy: p[1], r: 7, fill: 'none',
          stroke: 'rgba(168,140,255,.30)'
        }));
        g.appendChild(mk('circle', {
          cx: 330 + p[0], cy: p[1], r: 2.8, fill: '#a88cff', opacity: '0.9'
        }));
      });
    })();

    var traces = ['#t1', '#t2', '#t3', '#t4'].map(function (s) { return $(s); });
    var pulse = $('#pulse');
    var steps = $$('[data-step]');
    var read = $$('[data-fr]');
    var lens = [];

    traces.forEach(function (p) {
      if (!p) return;
      var len = p.getTotalLength();
      lens.push(len);
      p.style.strokeDasharray = len;
      p.style.strokeDashoffset = len;
    });

    var ranges = [[0, 0.26], [0.24, 0.54], [0.52, 0.78], [0.76, 1]];

    function frame() {
      var rect = sec.getBoundingClientRect();
      var total = sec.offsetHeight - window.innerHeight;
      if (total <= 0) return;
      var p = clamp(-rect.top / total, 0, 1);

      traces.forEach(function (tr, i) {
        if (!tr) return;
        var a = ranges[i][0], b = ranges[i][1];
        var local = clamp((p - a) / (b - a), 0, 1);
        tr.style.strokeDashoffset = lens[i] * (1 - local);
      });

      var active = p < 0.28 ? 0 : p < 0.56 ? 1 : p < 0.8 ? 2 : 3;
      var tr = traces[active];
      if (tr && pulse) {
        var len = lens[active];
        var a2 = ranges[active][0], b2 = ranges[active][1];
        var local2 = clamp((p - a2) / (b2 - a2), 0, 1);
        var pt = tr.getPointAtLength(len * local2);
        pulse.setAttribute('cx', pt.x);
        pulse.setAttribute('cy', pt.y);
        pulse.style.opacity = p > 0.02 && p < 0.995 ? '1' : '0';
      }

      steps.forEach(function (s, i) { s.classList.toggle('on', i === active); });
      read.forEach(function (r, i) { r.classList.toggle('on', i === active); });
    }

    var ticking = false;
    function onScroll() {
      if (ticking) return;
      ticking = true;
      requestAnimationFrame(function () { frame(); ticking = false; });
    }
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', function () { frame(); });
    frame();
  })();

  /* ── device gallery: sideways only ─────────────────────
     The page scrolls straight past this section. The panels
     themselves move left and right: drag, horizontal swipe,
     shift-wheel, arrow keys or the buttons. */
  (function device() {
    var wrap = $('[data-pin]');
    if (!wrap) return;
    var track = $('[data-track]', wrap);
    var fill = $('[data-pin-fill]');
    var dots = $$('.pin-dots button');
    var prev = $('[data-pin-prev]');
    var next = $('[data-pin-next]');
    if (!track) return;

    var panels = $$('.panel', track);
    if (!panels.length) return;

    function maxScroll() { return Math.max(0, track.scrollWidth - track.clientWidth); }

    function centreOf(i) {
      var t = panels[i];
      if (!t) return 0;
      var r = t.getBoundingClientRect();
      var tr = track.getBoundingClientRect();
      return track.scrollLeft + (r.left - tr.left) - (track.clientWidth - r.width) / 2;
    }

    function current() {
      var mid = track.scrollLeft + track.clientWidth / 2;
      var best = 0, bestD = Infinity;
      panels.forEach(function (p, i) {
        var r = p.getBoundingClientRect();
        var tr = track.getBoundingClientRect();
        var c = track.scrollLeft + (r.left - tr.left) + r.width / 2;
        var d = Math.abs(c - mid);
        if (d < bestD) { bestD = d; best = i; }
      });
      return best;
    }

    function update() {
      var max = maxScroll();
      var p = max ? clamp(track.scrollLeft / max, 0, 1) : 0;
      if (fill) fill.style.width = (p * 100) + '%';
      var idx = current();
      dots.forEach(function (d, i) { d.classList.toggle('on', i === idx); });
      if (prev) prev.disabled = track.scrollLeft <= 2;
      if (next) next.disabled = track.scrollLeft >= max - 2;
    }

    function goTo(i) {
      var target = clamp(i, 0, panels.length - 1);
      track.scrollTo({ left: centreOf(target), behavior: reduce ? 'auto' : 'smooth' });
    }

    if (prev) prev.addEventListener('click', function () { goTo(current() - 1); });
    if (next) next.addEventListener('click', function () { goTo(current() + 1); });
    dots.forEach(function (d, i) { d.addEventListener('click', function () { goTo(i); }); });

    track.addEventListener('keydown', function (e) {
      if (e.key === 'ArrowRight') { e.preventDefault(); goTo(current() + 1); }
      if (e.key === 'ArrowLeft') { e.preventDefault(); goTo(current() - 1); }
    });

    /* drag with a mouse; touch and trackpads already scroll natively */
    var down = false, startX = 0, startLeft = 0, moved = false;
    track.addEventListener('pointerdown', function (e) {
      if (e.pointerType === 'touch' || e.button !== 0) return;
      down = true; moved = false;
      startX = e.clientX; startLeft = track.scrollLeft;
      track.classList.add('dragging');
      try { track.setPointerCapture(e.pointerId); } catch (err) {}
    });
    track.addEventListener('pointermove', function (e) {
      if (!down) return;
      var dx = e.clientX - startX;
      if (Math.abs(dx) > 4) moved = true;
      track.scrollLeft = startLeft - dx;
    });
    function endDrag(e) {
      if (!down) return;
      down = false;
      track.classList.remove('dragging');
      try { if (e && track.hasPointerCapture(e.pointerId)) track.releasePointerCapture(e.pointerId); } catch (err) {}
      update();
    }
    track.addEventListener('pointerup', endDrag);
    track.addEventListener('pointercancel', endDrag);
    track.addEventListener('click', function (e) {
      if (moved) { e.preventDefault(); e.stopPropagation(); moved = false; }
    }, true);

    track.addEventListener('scroll', update, { passive: true });
    window.addEventListener('resize', update);
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(update);
    update();
  })();

  /* ── smoother wheel scrolling ────────────────────────────
     Desktop pointers only, so touch keeps its native feel.
     Rests in a couple of frames, never fights a drag. */
  (function smoothWheel() {
    if (reduce) return;
    if (!window.matchMedia('(hover: hover) and (pointer: fine)').matches) return;
    var doc = document.documentElement;
    /* the browser must not animate on top of our easing, or the two
       fight each other and the page creeps along after the gesture */
    doc.style.scrollBehavior = 'auto';
    var target = window.scrollY;
    var raf = null;

    function maxY() { return Math.max(0, doc.scrollHeight - window.innerHeight); }
    function clampY(v) { return v < 0 ? 0 : (v > maxY() ? maxY() : v); }
    function jump(y) { window.scrollTo(0, y); }

    function tick() {
      var y = window.scrollY;
      var d = target - y;
      if (Math.abs(d) < 0.6) {
        if (d) jump(target);
        raf = null;
        return;
      }
      jump(y + d * 0.2);
      raf = requestAnimationFrame(tick);
    }

    window.addEventListener('wheel', function (e) {
      if (e.ctrlKey || e.metaKey || e.defaultPrevented || e.deltaMode !== 0) return;
      if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
      if (e.target.closest && e.target.closest('[data-track]')) return;
      e.preventDefault();
      if (!raf) target = window.scrollY;
      target = clampY(target + e.deltaY);
      if (!raf) raf = requestAnimationFrame(tick);
    }, { passive: false });

    window.addEventListener('scroll', function () {
      if (!raf) target = window.scrollY;
    }, { passive: true });
  })();

  /* ── storm model ─────────────────────────────────────── */
  (function storm() {
    var box = $('[data-storm]');
    if (!box) return;
    var cv = $('[data-storm-canvas]', box);
    var btn = $('[data-storm-btn]', box);
    var cytoEl = $('[data-cyto]', box);
    var sympEl = $('[data-symp]', box);
    var stateEl = $('[data-state]', box);
    if (!cv) return;

    var ctx = cv.getContext('2d');
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    var w = 0, h = 0, ps = [];
    var regulation = 0;          // 0 = storm, 1 = regulated
    var held = false;
    var raf = null;

    function size() {
      var r = box.getBoundingClientRect();
      if (r.width === w && r.height === h) return;
      w = r.width; h = r.height;
      cv.width = w * dpr; cv.height = h * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      var n = clamp(Math.round((w * h) / 5200), 40, 130);
      ps = [];
      for (var i = 0; i < n; i++) {
        ps.push({
          x: Math.random() * w,
          y: Math.random() * h,
          a: Math.random() * Math.PI * 2,
          sp: 0.2 + Math.random() * 0.9,
          r: 0.7 + Math.random() * 1.9,
          ph: Math.random() * Math.PI * 2
        });
      }
    }

    function hud() {
      var cyto = Math.round(100 - 58 * regulation);
      var symp = Math.round(100 - 55 * regulation);
      if (cytoEl) cytoEl.textContent = cyto;
      if (sympEl) sympEl.textContent = symp;
      if (stateEl) stateEl.textContent = regulation > 0.6 ? 'REGULATED' : regulation > 0.22 ? 'SETTLING' : 'AROUSED';
      box.classList.toggle('calm', regulation > 0.3);
    }

    var t = 0;
    function frame() {
      t += 0.016;
      regulation += ((held ? 1 : 0) - regulation) * (held ? 0.035 : 0.012);
      regulation = clamp(regulation, 0, 1);

      ctx.clearRect(0, 0, w, h);

      // core glow
      var gx = w / 2, gy = h / 2;
      var rad = Math.min(w, h) * (0.42 + regulation * 0.1);
      var grd = ctx.createRadialGradient(gx, gy, 0, gx, gy, rad);
      var hot = 1 - regulation;
      grd.addColorStop(0, 'rgba(' + Math.round(lerp(63, 255, hot)) + ',' + Math.round(lerp(240, 74, hot)) + ',' + Math.round(lerp(210, 46, hot)) + ',' + (0.10 + regulation * 0.06).toFixed(3) + ')');
      grd.addColorStop(1, 'rgba(5,6,10,0)');
      ctx.fillStyle = grd;
      ctx.fillRect(0, 0, w, h);

      // orbit ring
      ctx.beginPath();
      ctx.arc(gx, gy, rad * 0.82, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(63,240,210,' + (0.05 + regulation * 0.14).toFixed(3) + ')';
      ctx.lineWidth = 1;
      ctx.stroke();

      var speed = lerp(1.5, 0.22, regulation);
      var spread = lerp(1, 0.55, regulation);

      for (var i = 0; i < ps.length; i++) {
        var p = ps[i];
        p.a += 0.004 * speed * (0.6 + p.sp);
        var orbit = (Math.min(w, h) * 0.42) * (0.25 + (i % 10) / 12) * spread;
        var wob = Math.sin(t * 1.4 + p.ph) * (18 + 26 * hot);
        var tx = gx + Math.cos(p.a) * (orbit + wob);
        var ty = gy + Math.sin(p.a) * (orbit + wob) * 0.94;

        p.x = lerp(p.x, tx, 0.02 + 0.05 * speed * 0.2);
        p.y = lerp(p.y, ty, 0.02 + 0.05 * speed * 0.2);

        var col = regulation;
        var rr = Math.round(lerp(255, 63, col));
        var gg = Math.round(lerp(74, 240, col));
        var bb = Math.round(lerp(46, 210, col));

        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r * (1 + regulation * 0.25), 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(' + rr + ',' + gg + ',' + bb + ',' + (0.22 + p.r * 0.16).toFixed(2) + ')';
        ctx.fill();

        // trail
        ctx.beginPath();
        ctx.moveTo(p.x, p.y);
        ctx.lineTo(p.x - Math.cos(p.a) * 10 * speed, p.y - Math.sin(p.a) * 10 * speed);
        ctx.strokeStyle = 'rgba(' + rr + ',' + gg + ',' + bb + ',0.10)';
        ctx.lineWidth = 1;
        ctx.stroke();
      }

      hud();
      raf = requestAnimationFrame(frame);
    }

    function down(e) {
      if (e && e.cancelable) e.preventDefault();
      held = true;
      if (btn) { btn.classList.add('on'); btn.setAttribute('aria-pressed', 'true'); }
    }
    function up() {
      held = false;
      if (btn) { btn.classList.remove('on'); btn.setAttribute('aria-pressed', 'false'); }
    }

    size();
    window.addEventListener('resize', size);

    if (reduce) {
      regulation = 0; hud();
    } else {
      frame();
      document.addEventListener('visibilitychange', function () {
        if (document.hidden) { if (raf) cancelAnimationFrame(raf); raf = null; }
        else if (!raf) frame();
      });
    }

    if (btn) {
      btn.setAttribute('aria-pressed', 'false');
      if (window.PointerEvent) {
        btn.addEventListener('pointerdown', down);
        btn.addEventListener('pointerup', up);
        btn.addEventListener('pointercancel', up);
        btn.addEventListener('pointerleave', up);
      } else {
        // older Safari / browsers without pointer events
        btn.addEventListener('touchstart', function () { down(); }, { passive: true });
        btn.addEventListener('touchend', up);
        btn.addEventListener('mousedown', down);
        window.addEventListener('mouseup', up);
      }
      btn.addEventListener('keydown', function (e) {
        if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); down(e); }
      });
      btn.addEventListener('keyup', function (e) {
        if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); up(); }
      });
      btn.addEventListener('contextmenu', function (e) { e.preventDefault(); });
    }
  })();

  /* ── measurement dashboard ───────────────────────────── */
  (function dash() {
    var root = $('[data-dash]');
    if (!root) return;
    var btn = $('[data-dash-btn]', root);
    var timeEl = $('[data-dash-time]', root);

    var conf = {
      hrv: { start: 42, end: 58, min: 30, max: 72, dec: 0, amp: 2.4 },
      eda: { start: 8.4, end: 5.0, min: 4, max: 10, dec: 1, amp: 0.45 },
      rr: { start: 17.2, end: 13.4, min: 12, max: 19, dec: 1, amp: 0.55 },
      gad: { start: 14, end: 8, min: 4, max: 18, dec: 0, amp: 0.8 }
    };

    var metrics = $$('.metric', root).map(function (card) {
      var key = card.getAttribute('data-metric');
      var path = $('.m-line', card);
      var val = $('[data-val]', card);
      return { key: key, card: card, path: path, val: val, series: [], c: conf[key] };
    });

    var W = 320, H = 96, N = 52;

    function valueAt(m, prog, i) {
      var c = m.c;
      var eased = 1 - Math.pow(1 - prog, 2.2);
      var base = lerp(c.start, c.end, eased);
      var wobble = Math.sin(i * 0.55 + prog * 9) * c.amp * (0.5 + 0.5 * (1 - prog));
      var jitter = (Math.random() - 0.5) * c.amp * 0.7;
      return base + wobble + jitter;
    }

    function render(m) {
      var c = m.c, s = m.series;
      if (!s.length) return;
      var d = '';
      for (var i = 0; i < s.length; i++) {
        var x = (i / (N - 1)) * W;
        var y = H - ((s[i] - c.min) / (c.max - c.min)) * H;
        y = clamp(y, 3, H - 3);
        d += (i === 0 ? 'M' : 'L') + x.toFixed(1) + ' ' + y.toFixed(1);
      }
      m.path.setAttribute('d', d);
      var last = s[s.length - 1];
      m.val.textContent = last.toFixed(c.dec);
    }

    function seed(m, prog) {
      m.series = [];
      for (var i = 0; i < N; i++) {
        var jitter = (Math.random() - 0.5) * m.c.amp * 0.8;
        m.series.push(lerp(m.c.start, m.c.end, prog) + jitter);
      }
      render(m);
    }

    // seed an idle baseline so cards are never empty
    metrics.forEach(function (m) { seed(m, 0); });

    var running = false, t0 = 0, timer = null, raf = null;
    var DUR = 18000;

    function stop() {
      running = false;
      if (timer) clearInterval(timer);
      if (raf) cancelAnimationFrame(raf);
      timer = raf = null;
      if (btn) { btn.classList.remove('running'); $('span', btn).textContent = 'Run again'; }
    }

    function start() {
      if (reduce) {
        metrics.forEach(function (m) { seed(m, 1); });
        if (timeEl) timeEl.textContent = '00:18';
        if (btn) $('span', btn).textContent = 'Complete';
        return;
      }
      if (running) return;
      running = true;
      t0 = performance.now();
      if (btn) { btn.classList.add('running'); $('span', btn).textContent = 'Running…'; }

      metrics.forEach(function (m) {
        m.series = [];
        for (var i = 0; i < N; i++) m.series.push(m.c.start + (Math.random() - 0.5) * m.c.amp * 0.6);
        render(m);
      });

      var step = function () {
        var prog = clamp((performance.now() - t0) / DUR, 0, 1);
        if (timeEl) {
          var sec = Math.floor(prog * 18);
          timeEl.textContent = '00:' + String(sec).padStart(2, '0');
        }
        metrics.forEach(function (m) {
          m.series.push(valueAt(m, Math.pow(prog, 0.85), m.series.length));
          if (m.series.length > N) m.series.shift();
          render(m);
        });
        if (prog < 1) raf = requestAnimationFrame(step);
        else stop();
      };
      raf = requestAnimationFrame(step);
    }

    if (btn) btn.addEventListener('click', start);

    // animate on first reveal
    if (!('IntersectionObserver' in window)) return;
    var io = new IntersectionObserver(function (en) {
      if (en[0].isIntersecting) {
        if (!reduce) {
          var i = 0;
          var idle = setInterval(function () {
            metrics.forEach(function (m) {
              m.series.push(m.c.start + (Math.random() - 0.5) * m.c.amp * 0.9);
              if (m.series.length > N) m.series.shift();
              render(m);
            });
            if (++i > 40) clearInterval(idle);
          }, 120);
        }
        io.disconnect();
      }
    }, { threshold: 0.25 });
    io.observe(root);
  })();

  /* ── build photos ────────────────────────────────────── */
  (function shots() {
    $$('.shot img').forEach(function (img) {
      var mark = function () {
        var fig = img.parentNode && img.parentNode.parentNode;
        if (fig && fig.classList) fig.classList.add('is-pending');
      };
      img.addEventListener('error', mark);
      if (img.complete && img.naturalWidth === 0) mark();
    });
  })();

  /* ── timeline fill ───────────────────────────────────── */
  (function timeline() {
    var line = $('.timeline');
    var fill = $('[data-tl-fill]');
    if (!line || !fill) return;
    var update = function () {
      var r = line.getBoundingClientRect();
      var vh = window.innerHeight;
      var p = clamp((vh * 0.72 - r.top) / (r.height * 0.92), 0, 1);
      fill.style.height = (p * 100) + '%';
    };
    window.addEventListener('scroll', update, { passive: true });
    window.addEventListener('resize', update);
    update();
  })();

  /* ── tilt cards ──────────────────────────────────────── */
  (function tilt() {
    if (reduce || !window.matchMedia('(pointer:fine)').matches) return;
    $$('[data-tilt]').forEach(function (card) {
      card.addEventListener('mousemove', function (e) {
        var r = card.getBoundingClientRect();
        var px = (e.clientX - r.left) / r.width;
        var py = (e.clientY - r.top) / r.height;
        card.style.setProperty('--mx', (px * 100).toFixed(1) + '%');
        card.style.setProperty('--my', (py * 100).toFixed(1) + '%');
        card.style.transform = 'perspective(900px) rotateX(' + ((0.5 - py) * 4).toFixed(2) + 'deg) rotateY(' + ((px - 0.5) * 4).toFixed(2) + 'deg) translateY(-3px)';
      });
      card.addEventListener('mouseleave', function () {
        card.style.transform = '';
      });
    });
  })();

  /* ── chapter themes ──────────────────────────────────── */
  (function chapterThemes() {
    var numbers = { hero: '00', crisis: '01', mechanism: '02', evidence: '03', device: '04',
                    readout: '05', protocol: '06', build: '07', limits: '08', refs: '09' };
    var hero = $('.hero');
    var nodes = [];
    ['hero', 'crisis', 'mechanism', 'evidence', 'device', 'readout', 'protocol', 'build', 'limits', 'refs']
      .forEach(function (id) {
        var el = id === 'hero' ? hero : document.getElementById(id);
        if (el) nodes.push({ id: id, el: el });
      });
    if (!nodes.length) return;

    var body = document.body;
    var chap = $('#chapter');
    var links = $$('.nav-links a');
    var current = '';

    function apply(id) {
      if (id === current) return;
      current = id;
      body.setAttribute('data-theme', id);
      if (chap && chap.firstChild) chap.firstChild.nodeValue = numbers[id] || '00';
      links.forEach(function (a) {
        a.classList.toggle('on', a.getAttribute('href') === '#' + id);
      });
    }

    var ticking = false;
    function update() {
      ticking = false;
      var mark = window.scrollY + window.innerHeight * 0.42;
      var pick = 0;
      for (var i = 0; i < nodes.length; i++) {
        if (nodes[i].el.getBoundingClientRect().top + window.scrollY <= mark) pick = i;
      }
      apply(nodes[pick].id);
    }
    function request() {
      if (ticking) return;
      ticking = true;
      requestAnimationFrame(update);
    }
    window.addEventListener('scroll', request, { passive: true });
    window.addEventListener('resize', request);
    update();
  })();

  /* ── glass specular + magnetic controls ──────────────── */
  (function glass() {
    if (reduce || !window.matchMedia('(pointer:fine)').matches) return;

    var sel = '.card,.panel,.shot,.dash,.storm,.proto-card,.limit-col,.open-q,.fig-frame,.stat,.metric';
    var lit = null, target = null, raf = null, px = 0, py = 0;

    function paint() {
      raf = null;
      if (!target) return;
      var r = target.getBoundingClientRect();
      if (!r.width || !r.height) return;
      target.style.setProperty('--gx', (((px - r.left) / r.width) * 100).toFixed(1) + '%');
      target.style.setProperty('--gy', (((py - r.top) / r.height) * 100).toFixed(1) + '%');
    }

    document.addEventListener('pointermove', function (e) {
      var el = e.target && e.target.closest ? e.target.closest(sel) : null;
      if (el !== lit) {
        if (lit) lit.classList.remove('lit');
        if (el) el.classList.add('lit');
        lit = el;
      }
      target = el; px = e.clientX; py = e.clientY;
      if (!raf) raf = requestAnimationFrame(paint);
    }, { passive: true });

    document.addEventListener('pointerleave', function () {
      if (lit) lit.classList.remove('lit');
      lit = null; target = null;
    });

    $$('.storm-btn, .dash-btn, .scroll-cue').forEach(function (el) {
      el.addEventListener('pointermove', function (e) {
        var r = el.getBoundingClientRect();
        var dx = (e.clientX - (r.left + r.width / 2)) / r.width;
        var dy = (e.clientY - (r.top + r.height / 2)) / r.height;
        el.style.setProperty('--tx', (dx * 10).toFixed(1) + 'px');
        el.style.setProperty('--ty', (dy * 7).toFixed(1) + 'px');
      });
      el.addEventListener('pointerleave', function () {
        el.style.setProperty('--tx', '0px');
        el.style.setProperty('--ty', '0px');
      });
    });
  })();

})();
