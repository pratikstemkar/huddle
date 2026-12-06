/* Huddle landing page behaviour. Plain JS, no dependencies. Every animation checks reduced motion and
   only runs while its section is on screen. */
(function () {
  'use strict';
  var reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
  var wait = function (ms) { return new Promise(function (res) { setTimeout(res, reduce ? 0 : ms); }); };

  /* Run fn while el is on screen; stop when it leaves. */
  function whileVisible(el, start, stop, threshold) {
    if (!el || !('IntersectionObserver' in window)) { if (el) start(); return; }
    new IntersectionObserver(function (entries) {
      entries.forEach(function (e) { e.isIntersecting ? start() : stop && stop(); });
    }, { threshold: threshold || 0.35 }).observe(el);
  }

  /* ---------- Platform: label the CTAs for the phone in hand ---------- */
  var ua = navigator.userAgent || '';
  var platform = /android/i.test(ua) ? 'android'
    : (/iphone|ipad|ipod/i.test(ua) || (/macintosh/i.test(ua) && (navigator.maxTouchPoints || 0) > 1)) ? 'ios' : null;
  if (platform) {
    var mine = document.getElementById(platform);
    mine.classList.add('mine');
    mine.parentNode.insertBefore(mine, mine.parentNode.firstChild);
    document.getElementById(platform + '-help').open = true;
    $$('[data-cta-label]').forEach(function (el) {
      el.textContent = platform === 'android' ? (el.closest('.dock-cta') ? 'Download' : 'Get Huddle for Android') : (el.closest('.dock-cta') ? 'Open Huddle' : 'Get Huddle for iPhone');
    });
  }

  /* Android: point straight at the latest APK, so one tap downloads it. Falls back to the release page. */
  fetch('https://api.github.com/repos/pratikstemkar/huddle/releases/latest', { headers: { Accept: 'application/vnd.github+json' } })
    .then(function (r) { return r.ok ? r.json() : null; })
    .then(function (release) {
      if (!release || !release.assets) return;
      var apk = release.assets.find(function (a) {
        return /\.apk$/.test(a.name || '') && String(a.browser_download_url || '').indexOf('https://github.com/') === 0;
      });
      if (!apk) return;
      var android = document.getElementById('android');
      android.href = apk.browser_download_url;
      android.setAttribute('download', '');
      var mb = apk.size ? ' · ' + Math.round(apk.size / 1048576) + ' MB' : '';
      document.getElementById('android-meta').textContent = (release.tag_name || 'Latest') + mb + ' · APK';
    })
    .catch(function () {});

  /* ---------- Top bar, sticky CTA ---------- */
  var top = $('#top');
  var hero = $('.hero');
  var dockCta = $('#dock-cta');
  var download = $('#download');
  var downloadVisible = false;
  var storyEl = $('.story');
  var widgetSec = $('#widget');
  var cue = $('#cue');
  /* ---------- Paged scrolling: once a scroll settles, glide to the next stop in that direction ---------- */
  var STOPS = '.hero, .hero-stage, .chat-copy, .chat-card, .story-intro, .story .snap, #maths .center, .mg, .w-head, .w-phone, .w-more, #more .center, .b, .dl';
  function stops() {
    var max = document.documentElement.scrollHeight - window.innerHeight, out = [];
    $$(STOPS).forEach(function (el) {
      var cs = getComputedStyle(el);
      if (cs.scrollSnapAlign === 'none') return;
      // Layout position, not getBoundingClientRect: reveal animations shift blocks while they fade in.
      var top = 0, n = el, m = parseFloat(cs.scrollMarginTop) || 0, h = el.offsetHeight;
      while (n) { top += n.offsetTop; n = n.offsetParent; }
      out.push(Math.round(Math.min(max, top - m)));
      // A block taller than the screen gets a second stop that shows its bottom edge.
      if (h > window.innerHeight - m - 24) out.push(Math.round(Math.min(max, top + h - window.innerHeight + 24)));
    });
    out.push(max);
    return out.sort(function (a, b) { return a - b; }).filter(function (t, i, a) { return i === 0 || t - a[i - 1] > 120; });
  }
  function nextStop(from, dir) {
    var list = stops(), i;
    if (dir > 0) { for (i = 0; i < list.length; i++) if (list[i] > from + 8) return list[i]; }
    else { for (i = list.length - 1; i >= 0; i--) if (list[i] < from - 8) return list[i]; }
    return null;
  }
  var settled = window.scrollY, gliding = false, touching = false, settleTimer = 0, glideTimer = 0;
  function glide(to) {
    gliding = true; clearTimeout(glideTimer);
    glideTimer = setTimeout(function () { gliding = false; settled = window.scrollY; }, 1400);
    window.scrollTo({ top: to, behavior: 'smooth' });
  }
  function onSettle() {
    if (touching) return;
    var y = window.scrollY;
    if (gliding) { gliding = false; clearTimeout(glideTimer); settled = y; return; }
    var moved = y - settled, vh = window.innerHeight;
    if (Math.abs(moved) < 12) { settled = y; return; }
    var dir = moved > 0 ? 1 : -1;
    var target = nextStop(settled, dir);
    if (target === null) { settled = y; return; }
    // A long swipe that already went past the next stop goes to the stop nearest where it ended.
    if ((target - y) * dir < 0) { var near = nextStop(y - dir * 9, dir); target = near !== null && Math.abs(near - y) < vh * 0.5 ? near : y; }
    // Blocks taller than the screen scroll freely inside; only pull when the stop is within reach.
    if (Math.abs(target - y) > vh * 1.5) { settled = y; return; }
    if (Math.abs(target - y) < 2) { settled = y; return; }
    glide(target);
  }
  if (!reduce) {
    window.addEventListener('scroll', function () { clearTimeout(settleTimer); settleTimer = setTimeout(onSettle, 140); }, { passive: true });
    window.addEventListener('touchstart', function () { touching = true; if (gliding) { gliding = false; settled = window.scrollY; } }, { passive: true });
    window.addEventListener('touchend', function () { touching = false; clearTimeout(settleTimer); settleTimer = setTimeout(onSettle, 140); }, { passive: true });
    window.addEventListener('resize', function () { settled = window.scrollY; });
  }
  cue.addEventListener('click', function () {
    var t = nextStop(window.scrollY, 1);
    if (t !== null) { if (reduce) window.scrollTo(0, t); else glide(t); }
  });
  function onScroll() {
    var y = window.scrollY;
    top.classList.toggle('solid', y > 12);
    var wr = widgetSec.getBoundingClientRect();
    top.classList.toggle('dark', wr.top < 40 && wr.bottom > 40);
    var sr = storyEl.getBoundingClientRect();
    var inStory = sr.top < window.innerHeight * 0.5 && sr.bottom > window.innerHeight * 0.5;
    var show = y > window.innerHeight * 0.9 && !downloadVisible && !inStory;
    dockCta.classList.toggle('show', show);
    cue.classList.toggle('gone', y > 40);
    dockCta.setAttribute('aria-hidden', show ? 'false' : 'true');
    dockCta.querySelector('a').tabIndex = show ? 0 : -1;
  }
  if ('IntersectionObserver' in window) {
    new IntersectionObserver(function (e) { downloadVisible = e[0].isIntersecting; onScroll(); }, { threshold: 0.15 }).observe(download);
  }

  /* ---------- Reveal on scroll ---------- */
  if ('IntersectionObserver' in window) {
    var rio = new IntersectionObserver(function (entries) {
      entries.forEach(function (e) { if (e.isIntersecting) { e.target.classList.add('in'); rio.unobserve(e.target); } });
    }, { threshold: 0.12, rootMargin: '0px 0px -6% 0px' });
    $$('[data-reveal]').forEach(function (el) { rio.observe(el); });
  } else {
    $$('[data-reveal]').forEach(function (el) { el.classList.add('in'); });
  }

  /* ---------- Hero: entrance + notification stack ---------- */
  requestAnimationFrame(function () { requestAnimationFrame(function () { document.documentElement.classList.add('ready'); }); });

  var NOTES = [
    ['Goa in March', 'Meera marked 4 free days'],
    ['Goa in March', 'Palolem Beach is leading with 2 votes'],
    ['Pondy long weekend', 'It’s official: Pondicherry, Jan 15–17'],
    ['Pondy long weekend', 'Kabir added Dinner · ₹3,400, split 3 ways'],
    ['College gang', 'Zoya started a hangout: Friday dinner'],
    ['Pondy long weekend', 'Zoya paid Meera ₹500 · settled up']
  ];
  var notesEl = $('#notes');
  var noteEls = NOTES.map(function (n) {
    var d = document.createElement('div');
    d.className = 'note';
    d.innerHTML = '<img src="/get/icon.png" alt=""><div><b></b><span></span></div><time>now</time>';
    d.querySelector('b').textContent = n[0];
    d.querySelector('span').textContent = n[1];
    notesEl.appendChild(d);
    return d;
  });
  var noteIdx = -1, noteTimer = null;
  function stepNotes() {
    noteIdx = (noteIdx + 1) % noteEls.length;
    noteEls.forEach(function (el, i) {
      var age = (noteIdx - i + noteEls.length) % noteEls.length;
      el.className = 'note ' + (age === 0 ? 's0' : age === 1 ? 's1' : age === 2 ? 's2' : 'out');
      el.querySelector('time').textContent = age === 0 ? 'now' : age + 'm ago';
    });
  }
  if (reduce) { stepNotes(); stepNotes(); stepNotes(); }
  else {
    setTimeout(function () {
      stepNotes();
      whileVisible(hero, function () { if (!noteTimer) noteTimer = setInterval(stepNotes, 2600); },
        function () { clearInterval(noteTimer); noteTimer = null; }, 0.1);
    }, 1500);
  }

  /* ---------- Group chat spiral ---------- */
  var chat = $('#chat'), body = $('#chat-body'), unread = $('#unread');
  var MSGS = [
    ['Meera', 1, 'Goa in March??'],
    ['Kabir', 2, 'I’m in. Which weekend'],
    ['Zoya', 3, 'not the 14th. maybe 21st?'],
    ['Kabir', 2, '21st I have a wedding'],
    ['Meera', 1, 'wait who sent that villa link'],
    ['Zoya', 3, 'scroll up'],
    ['Meera', 1, 'I can’t find it'],
    ['Kabir', 2, 'ok who paid for the cab last time'],
    [null, 0, 'Made a Huddle for this. Mark your days there']
  ];
  var chatRun = 0, chatPlayed = false;
  function bubble(m) {
    var d = document.createElement('div');
    if (!m) { d.className = 'msg typing'; d.innerHTML = '<i></i><i></i><i></i>'; }
    else if (!m[0]) { d.className = 'msg me'; d.textContent = m[2]; }
    else { d.className = 'msg'; d.innerHTML = '<b class="c-' + m[1] + '"></b>'; d.querySelector('b').textContent = m[0]; d.appendChild(document.createTextNode(m[2])); }
    body.appendChild(d);
    while (body.children.length > 9) body.removeChild(body.firstChild);
    return d;
  }
  function countTo(el, to, ms) {
    var from = parseInt(el.textContent, 10) || 0, t0 = performance.now();
    if (reduce) { el.textContent = to; return; }
    (function f(t) {
      var p = Math.min(1, (t - t0) / ms);
      el.textContent = Math.round(from + (to - from) * (1 - Math.pow(1 - p, 3)));
      if (p < 1) requestAnimationFrame(f);
    })(t0);
    el.classList.add('bump'); setTimeout(function () { el.classList.remove('bump'); }, 250);
  }
  async function playChat() {
    var run = ++chatRun;
    chat.classList.remove('done'); body.innerHTML = ''; unread.textContent = '0';
    var counts = [12, 31, 58, 94, 141, 187, 236, 289, 312];
    for (var i = 0; i < MSGS.length; i++) {
      var t = bubble(null);
      await wait(i < 3 ? 520 : 300);
      if (run !== chatRun) return;
      t.remove();
      bubble(MSGS[i]);
      if (MSGS[i][0]) countTo(unread, counts[i], 500);
      await wait(i < 3 ? 560 : 330);
      if (run !== chatRun) return;
    }
    await wait(800);
    if (run !== chatRun) return;
    chat.classList.add('done');
  }
  whileVisible(chat, function () { if (!chatPlayed) { chatPlayed = true; playChat(); } }, null, 0.5);
  $('#replay').addEventListener('click', playChat);

  /* ---------- How it works: pinned phone driven by scroll ---------- */
  var story = $('.story'), phone = $('#story-phone');
  var screens = $$('.scr', phone), steps = $$('.step', story), segs = $$('.seg i', story), chips = $$('[data-chip]', story);
  var active = -1, counted = false;
  function setStep(i) {
    if (i === active) return;
    var prev = active; active = i;
    screens.forEach(function (s, k) { s.classList.toggle('on', k === i); s.classList.toggle('off', k === prev && k !== i); });
    steps.forEach(function (s, k) { s.classList.toggle('on', k === i); });
    chips.forEach(function (c) { c.classList.toggle('on', +c.dataset.chip === i); });
    var sb = screens[i].dataset.sb;
    phone.style.setProperty('--sb', sb);
    phone.dataset.sb = (sb === '#f2f2f7' || sb === '#ffc23d') ? '' : 'light';
    if (i === 3) burst();
    if (i === 5) { var c = $('[data-count]', story); countMoney(c); }
  }
  function countMoney(el) {
    var to = parseFloat(el.dataset.count), t0 = performance.now();
    var fmt = function (v) { return '₹' + v.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); };
    if (reduce) { el.textContent = fmt(to); return; }
    (function f(t) {
      var p = Math.min(1, (t - t0 - 250) / 1100);
      if (p < 0) { requestAnimationFrame(f); return; }
      el.textContent = fmt(to * (1 - Math.pow(1 - p, 4)));
      if (p < 1) requestAnimationFrame(f);
    })(t0);
  }
  function burst() {
    if (reduce) return;
    var box = $('#confetti'); box.innerHTML = '';
    var colors = ['#FFC23D', '#5257E8', '#FF9FB2', '#2FB592', '#FF7A59', '#171A2F'];
    for (var k = 0; k < 36; k++) {
      var p = document.createElement('i');
      p.style.background = colors[k % colors.length];
      box.appendChild(p);
      var ang = (Math.random() * Math.PI) + Math.PI, dist = 120 + Math.random() * 180;
      var dx = Math.cos(ang) * dist, dy = Math.sin(ang) * dist;
      p.animate([
        { opacity: 1, transform: 'translate(-50%,-50%) rotate(0) scale(.6)' },
        { opacity: 1, transform: 'translate(calc(-50% + ' + dx + 'px), calc(-50% + ' + dy + 'px)) rotate(' + (Math.random() * 540) + 'deg) scale(1)', offset: .45 },
        { opacity: 0, transform: 'translate(calc(-50% + ' + dx * 1.1 + 'px), calc(-50% + ' + (dy + 260) + 'px)) rotate(' + (Math.random() * 900) + 'deg) scale(.9)' }
      ], { duration: 1500 + Math.random() * 700, easing: 'cubic-bezier(.2,.7,.3,1)', delay: Math.random() * 120, fill: 'forwards' });
    }
  }
  function storyScroll() {
    var r = story.getBoundingClientRect();
    var total = story.offsetHeight - window.innerHeight;
    var p = Math.min(0.9999, Math.max(0, -r.top / total));
    var f = p * steps.length;
    var i = Math.floor(f);
    setStep(i);
    segs.forEach(function (s, k) { s.style.transform = 'scaleX(' + Math.min(1, Math.max(0, f - k)) + ')'; });
  }
  setStep(0);
  steps.forEach(function (s, k) {
    s.addEventListener('click', function () {
      if (window.innerWidth < 960) return;
      var total = story.offsetHeight - window.innerHeight;
      window.scrollTo({ top: story.offsetTop + total * ((k + 0.5) / steps.length), behavior: reduce ? 'auto' : 'smooth' });
    });
  });

  /* ---------- Heatmap: four people mark their days ---------- */
  var hm = $('#hm'), hmWrap = $('#hm-wrap'), heatLbl = $('#heat-lbl'), avs = $$('#heat .av');
  ['M', 'T', 'W', 'T', 'F', 'S', 'S'].forEach(function (d) { var s = document.createElement('span'); s.className = 'dow'; s.textContent = d; hm.appendChild(s); });
  var days = [];
  for (var dnum = 7; dnum <= 27; dnum++) { var c = document.createElement('span'); c.className = 'd'; c.textContent = dnum; c.dataset.c = 0; hm.appendChild(c); days.push(c); }
  var ring = document.createElement('span'); ring.className = 'ring'; hmWrap.appendChild(ring);
  // Days each person is free (calendar numbers). Everyone overlaps on Fri 18 to Sun 20.
  var FREE = [[11, 12, 13, 17, 18, 19, 20, 24], [14, 15, 18, 19, 20, 21, 22], [16, 17, 18, 19, 20, 26, 27], [12, 13, 18, 19, 20, 21, 25]];
  function placeRing() {
    var a = days[18 - 7], b = days[20 - 7];
    ring.style.left = (a.offsetLeft - 4) + 'px'; ring.style.top = (a.offsetTop - 4) + 'px';
    ring.style.width = (b.offsetLeft + b.offsetWidth - a.offsetLeft + 8) + 'px'; ring.style.height = (a.offsetHeight + 8) + 'px';
  }
  var heatRun = 0;
  async function playHeat() {
    var run = ++heatRun;
    while (run === heatRun) {
      days.forEach(function (d) { d.dataset.c = 0; });
      hmWrap.classList.remove('best'); heatLbl.textContent = '0 of 4 marked';
      await wait(500);
      for (var p = 0; p < FREE.length; p++) {
        if (run !== heatRun) return;
        avs.forEach(function (a, k) { a.classList.toggle('on', k === p); });
        for (var j = 0; j < FREE[p].length; j++) {
          var cell = days[FREE[p][j] - 7];
          cell.classList.add('tap'); cell.dataset.c = +cell.dataset.c + 1;
          (function (el) { setTimeout(function () { el.classList.remove('tap'); }, 160); })(cell);
          await wait(110);
          if (run !== heatRun) return;
        }
        heatLbl.textContent = (p + 1) + ' of 4 marked';
        await wait(380);
      }
      avs.forEach(function (a) { a.classList.remove('on'); });
      placeRing(); hmWrap.classList.add('best');
      await wait(3800);
      if (reduce) return;
    }
  }
  whileVisible($('#heat'), playHeat, function () { heatRun++; }, 0.4);
  window.addEventListener('resize', function () { if (hmWrap.classList.contains('best')) placeRing(); });

  /* ---------- Debt graph: 8 IOUs become 3 payments ---------- */
  var dg = $('#debts'), dgN = $('#dg-n'), dgL = $('#dg-l'), dgRun = 0;
  function flip(n, label) { dgN.textContent = n; dgL.textContent = label; dgN.classList.add('flip'); setTimeout(function () { dgN.classList.remove('flip'); }, 300); }
  async function playDebts() {
    var run = ++dgRun;
    while (run === dgRun) {
      dg.classList.remove('simple'); flip(8, 'IOUs flying around');
      await wait(2200); if (run !== dgRun) return;
      dg.classList.add('simple'); flip(3, 'payments settle it');
      await wait(4200); if (run !== dgRun || reduce) return;
    }
  }
  whileVisible(dg, playDebts, function () { dgRun++; }, 0.4);

  /* ---------- Live counter ---------- */
  var lives = $$('[data-live]'), liveT = null;
  whileVisible(lives[0] && lives[0].closest('.b'), function () {
    if (liveT || reduce) return;
    var n = 2;
    liveT = setInterval(function () {
      n = n >= 4 ? 2 : n + 1;
      lives.forEach(function (el, k) { setTimeout(function () { el.textContent = n; el.classList.add('bump'); setTimeout(function () { el.classList.remove('bump'); }, 300); }, k * 140); });
    }, 1800);
  }, function () { clearInterval(liveT); liveT = null; }, 0.5);

  /* ---------- Pip widget (same rules as src/lib/pip-widget/day.ts) ---------- */
  var TINTS = { night: '#DDE0F7', morning: '#FFF1CC', day: '#E9EAFF', evening: '#FFE3EA' };
  var SKY = {
    night: { sky: 'linear-gradient(180deg,#0E1030 0%,#232766 60%,#3B3F86 100%)', sun: '#F4F1E1', sx: '72%', sy: '9%', so: .9 },
    morning: { sky: 'linear-gradient(180deg,#FFB98A 0%,#FFD9A8 45%,#BFD4FF 100%)', sun: '#FFE07A', sx: '8%', sy: '9%', so: .95 },
    day: { sky: 'linear-gradient(180deg,#5B9BFF 0%,#8DBBFF 55%,#CFE2FF 100%)', sun: '#FFE07A', sx: '68%', sy: '6%', so: .95 },
    evening: { sky: 'linear-gradient(180deg,#5A3E8C 0%,#D96A8B 55%,#FFB98A 100%)', sun: '#FFC27A', sx: '78%', sy: '11%', so: .9 }
  };
  var HANGOUT = { morning: ['stretch', 'coffee'], day: ['map', 'suitcase', 'snowman', 'slide', 'camera', 'reading'], evening: ['sunset', 'camera', 'reading', 'stars'] };
  var CHATTER = { stretch: 'Morning! Big stretch.', coffee: 'Coffee first. Plans later.', map: 'Where should we go next?', suitcase: "Bag's packed. Just in case.", snowman: 'Made a new friend!', slide: 'Wheee!', camera: 'Say cheese!', reading: 'Reading about faraway beaches.', sunset: 'Look at that sky.', stars: 'Wishing on a star for a trip.', sleep: 'z z z' };
  var TRIP = 'Pondy long weekend';
  function slotOf(h) { return h < 6 || h >= 23 ? 'night' : h < 10 ? 'morning' : h < 18 ? 'day' : 'evening'; }
  function hangoutScene(h, m) {
    var slot = slotOf(h);
    if (slot === 'night') return 'sleep';
    var list = HANGOUT[slot], step = h * 2 + (m >= 30 ? 1 : 0);
    return list[(20428 * 5 + step) % list.length];
  }
  function frameAt(mode, h, m) {
    var slot = slotOf(h);
    if ((h === 12 || h === 19) && m < 30 && mode !== 'during' && mode !== '1') {
      return { scene: 'wave', title: '', line: h === 12 ? 'Got a favourite place for Goa in March? Go vote!' : 'When are you free for Hampi surprise? Mark your days!', slot: slot };
    }
    var hang = hangoutScene(h, m);
    if (mode === 'during') return { scene: slot === 'night' ? 'sleep' : 'beach', title: 'Day 2 of 3', line: TRIP + ' is happening!', slot: slot };
    if (mode === '1') return { scene: 'tomorrow', title: 'Tomorrow!', line: TRIP + ' starts tomorrow!', slot: slot };
    var n = +mode;
    var scene = slot === 'night' ? 'sleep' : (m < 30 && h % 2 === 0) ? (n <= 3 ? 'packing' : 'calendar') : hang;
    return { scene: scene, title: n + ' days', line: 'to ' + TRIP + '!' + (n <= 3 ? ' Packing time.' : ''), slot: slot };
  }
  var hs = $('#hs'), wRange = $('#w-range'), wTime = $('#w-time'), wSlot = $('#w-slot'), sbTime = $('#sb-time'), wLive = $('#w-live');
  var widgets = [$('#pw-m'), $('#pw-s')];
  var mode = '40', petted = false, petTimer = null, lastScene = {};
  var SLOT_NAME = { night: 'Night', morning: 'Morning', day: 'Daytime', evening: 'Evening' };
  // Preload the art so scene changes don't flash.
  ['stretch', 'coffee', 'map', 'suitcase', 'snowman', 'slide', 'camera', 'reading', 'sunset', 'stars', 'sleep', 'wave', 'calendar', 'packing', 'tomorrow', 'beach', 'happy'].forEach(function (s) { var i = new Image(); i.src = '/get/pip/pip-' + s + '.png'; });
  function setImg(w, scene) {
    if (lastScene[w.id] === scene) return;
    lastScene[w.id] = scene;
    var box = w.querySelector('.pipimg');
    var old = box.querySelector('img:not(.old)');
    var img = new Image(); img.alt = ''; img.width = 360; img.height = 315; img.src = '/get/pip/pip-' + scene + '.png'; img.className = 'new';
    box.appendChild(img);
    if (old) { old.classList.add('old'); setTimeout(function () { old.remove(); }, 400); }
  }
  function fmtTime(v) { var h = Math.floor(v / 2) % 24, m = v % 2 ? 30 : 0; return { h: h, m: m, s: h + ':' + (m ? '30' : '00') }; }
  function renderWidget() {
    var t = fmtTime(+wRange.value);
    var f = frameAt(mode, t.h, t.m);
    var sky = SKY[f.slot];
    hs.style.setProperty('--sky', sky.sky); hs.style.setProperty('--sun', sky.sun);
    hs.style.setProperty('--sx', sky.sx); hs.style.setProperty('--sy', sky.sy); hs.style.setProperty('--so', sky.so);
    wTime.textContent = t.s; sbTime.textContent = t.s; wSlot.textContent = SLOT_NAME[f.slot];
    widgets.forEach(function (w) {
      w.style.setProperty('--wbg', TINTS[f.slot]);
      var title = petted ? '' : f.title, line = petted ? 'Hehe, that tickles!' : f.line;
      var tEl = w.querySelector('.t'), lEl = w.querySelector('.l');
      tEl.textContent = title; tEl.style.display = title ? '' : 'none';
      lEl.textContent = line;
      setImg(w, petted ? 'happy' : f.scene);
    });
    wLive.textContent = t.s + '. ' + (f.title ? f.title + ' ' : '') + f.line;
  }
  function pet(e) {
    petted = true; renderWidget();
    if (!reduce) {
      var w = e.currentTarget, r = w.getBoundingClientRect();
      var hrt = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      hrt.setAttribute('viewBox', '0 0 24 24'); hrt.setAttribute('class', 'heart');
      hrt.innerHTML = '<path d="M12 21s-7.5-4.6-9.6-9.3C1 8.4 3 5 6.4 5c2 0 3.6 1.1 4.6 2.6C12 6.1 13.6 5 15.6 5 19 5 21 8.4 19.6 11.7 17.5 16.4 12 21 12 21Z"/>';
      var x = (e.clientX || r.left + r.width / 3) - r.left, y = (e.clientY || r.top + r.height / 2) - r.top;
      hrt.style.left = (x - 12) + 'px'; hrt.style.top = (y - 20) + 'px';
      w.appendChild(hrt); setTimeout(function () { hrt.remove(); }, 1200);
    }
    clearTimeout(petTimer);
    petTimer = setTimeout(function () { petted = false; renderWidget(); }, 2400);
    stopAuto();
  }
  widgets.forEach(function (w) { w.addEventListener('click', pet); });
  $$('.mode').forEach(function (b) {
    b.addEventListener('click', function () {
      mode = b.dataset.mode;
      $$('.mode').forEach(function (x) { x.setAttribute('aria-pressed', x === b ? 'true' : 'false'); });
      renderWidget(); stopAuto();
    });
  });
  wRange.addEventListener('input', function () { renderWidget(); stopAuto(); });

  // Autoplay through a day (and the countdown) until the visitor touches anything.
  var autoT = null, autoOn = !reduce;
  var TOUR = [[14, '40'], [17, '40'], [20, '40'], [24, '40'], [29, '40'], [37, '40'], [38, '40'], [42, '40'], [47, '40'], [20, '3'], [26, '1'], [30, 'during'], [47, 'during']];
  var tourI = 0;
  function stopAuto() { autoOn = false; clearInterval(autoT); autoT = null; }
  function tick() {
    tourI = (tourI + 1) % TOUR.length;
    wRange.value = TOUR[tourI][0];
    if (mode !== TOUR[tourI][1]) {
      mode = TOUR[tourI][1];
      $$('.mode').forEach(function (x) { x.setAttribute('aria-pressed', x.dataset.mode === mode ? 'true' : 'false'); });
    }
    renderWidget();
  }
  renderWidget();
  whileVisible($('#w-phone'), function () { if (autoOn && !autoT) autoT = setInterval(tick, 1900); }, function () { clearInterval(autoT); autoT = null; }, 0.5);

  /* ---------- Light / dark compare ---------- */
  var cmp = $('#compare');
  function setCut(clientX) {
    var r = cmp.getBoundingClientRect();
    var p = Math.min(100, Math.max(0, (clientX - r.left) / r.width * 100));
    cmp.style.setProperty('--cut', p + '%'); cmp.setAttribute('aria-valuenow', Math.round(p));
  }
  var dragging = false;
  cmp.addEventListener('pointerdown', function (e) { dragging = true; cmp.setPointerCapture(e.pointerId); setCut(e.clientX); });
  cmp.addEventListener('pointermove', function (e) { if (dragging) setCut(e.clientX); });
  cmp.addEventListener('pointerup', function () { dragging = false; });
  cmp.addEventListener('pointercancel', function () { dragging = false; });
  cmp.addEventListener('keydown', function (e) {
    var v = +cmp.getAttribute('aria-valuenow');
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      e.preventDefault(); v = Math.min(100, Math.max(0, v + (e.key === 'ArrowLeft' ? -5 : 5)));
      cmp.style.setProperty('--cut', v + '%'); cmp.setAttribute('aria-valuenow', v);
    }
  });
  // A small hint sweep the first time it's seen.
  whileVisible(cmp, function () {
    if (cmp.dataset.hinted || reduce) return; cmp.dataset.hinted = 1;
    var t0 = performance.now();
    (function f(t) {
      var p = Math.min(1, (t - t0) / 1600);
      var v = 50 + Math.sin(p * Math.PI * 2) * 22 * (1 - p);
      if (!dragging) cmp.style.setProperty('--cut', v + '%');
      if (p < 1) requestAnimationFrame(f);
    })(t0);
  }, null, 0.7);

  /* ---------- Share with the group ---------- */
  var share = $('#share'), shareLabel = $('#share-label');
  share.addEventListener('click', function () {
    var data = { title: 'Huddle', text: 'Let’s plan our trip on Huddle. Dates, places, plans and costs in one place.', url: 'https://huddletrips.vercel.app/get' };
    if (navigator.share) { navigator.share(data).catch(function () {}); return; }
    if (navigator.clipboard) {
      navigator.clipboard.writeText(data.text + ' ' + data.url).then(function () {
        shareLabel.textContent = 'Link copied. Paste it in your group chat';
        setTimeout(function () { shareLabel.textContent = 'Send Huddle to your group'; }, 2600);
      });
    }
  });

  /* ---------- One scroll loop ---------- */
  var ticking = false;
  window.addEventListener('scroll', function () {
    if (ticking) return; ticking = true;
    requestAnimationFrame(function () { ticking = false; onScroll(); storyScroll(); });
  }, { passive: true });
  window.addEventListener('resize', storyScroll);
  onScroll(); storyScroll();
})();
