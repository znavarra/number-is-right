/* The Price is Right — scoreboard. Data comes from this browser (tpir/store.js), edited in the host controls. */
(() => {
'use strict';
const $ = (s, el = document) => el.querySelector(s);
const app = $('#app');
const S = { data: null, hash: '', stages: [], idx: 0, view: null, token: 0, timers: [], busyUntil: 0,
            muted: false, podiumShown: 0 };
try { S.muted = localStorage.getItem('tpir-muted') === '1'; } catch (e) {}

// ---------------------------------------------------------------- helpers
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const peso = n => n == null ? '—' : '₱' + Number(n).toLocaleString('en-PH',
  { minimumFractionDigits: Number.isInteger(n) ? 0 : 2, maximumFractionDigits: 2 });
const pct = n => n == null ? '—' : n.toFixed(2) + '%';
const later = (ms, fn) => { const tok = S.token; S.timers.push(setTimeout(() => { if (tok === S.token) fn(); }, ms)); };
const busy = ms => { S.busyUntil = Math.max(S.busyUntil, performance.now() + ms); };
const PALETTE = [['#FF2E88', '#FF7A00'], ['#1B4DDB', '#22D3EE'], ['#1FCB6B', '#A3E635'], ['#8B5CF6', '#EC4899'],
  ['#F59E0B', '#FFD23F'], ['#E8112D', '#FF6B6B'], ['#06B6D4', '#3B82F6'], ['#10B981', '#14B8A6'],
  ['#F97316', '#FACC15'], ['#A855F7', '#6366F1']];

const isPts = () => S.data.mode === 'points';
// A standing's score as shown: points mode = total points; mpe mode = mean % off over the k items so far.
const fmtScore = (total, k) => isPts() ? fmtPts(total) : pct(k ? total / k : 0);
const fmtPts = n => (Math.round(n * 100) / 100).toLocaleString('en-PH') + ' pts';
// Key where lower is better, in either mode.
const sortKey = total => isPts() ? -total : total;
// Tiebreaker: closest wins (points mode with "no going over": over-bids lose to any under-bid).
const tbKeyOf = tb => tb && tb.pct != null ? (isPts() && S.data.noOver && tb.over ? 1e9 + tb.pct : tb.pct) : null;

// Standings after the first k items. mpe: lowest mean % off first. points: most points first.
// Equal totals share a rank. useTb: tables tied for 1st are separated by the do-or-die item.
function standings(k, useTb = false) {
  const tbSet = useTb ? tiedForFirst() : new Set();
  const rows = S.data.groups.map(g => {
    let total = 0;
    for (let j = 0; j < k; j++) total += g.score[j] ?? 0;
    const tb = tbSet.has(g.no) ? tbKeyOf(g.tb) : null;
    return { g, total, tb, last: k > 0 ? g.score[k - 1] : null };
  });
  const tbKey = r => r.tb ?? 1e18;
  rows.sort((a, b) => (sortKey(a.total) - sortKey(b.total)) || (tbKey(a) - tbKey(b)) || a.g.no - b.g.no);
  let rank = 0;
  rows.forEach((r, i) => {
    const p = rows[i - 1];
    if (i === 0 || Math.abs(r.total - p.total) > 1e-9 || Math.abs(tbKey(r) - tbKey(p)) > 1e-9) rank = i + 1;
    r.rank = rank;
  });
  return rows;
}
// Group numbers of the tables tied for 1st after all items (empty set when no tie).
function tiedForFirst() {
  const d = S.data, N = d.items.length;
  if (!N || !d.groups.length) return new Set();
  const tot = d.groups.map(g => ({ no: g.no, t: sortKey(g.score.reduce((s, p) => s + (p ?? 0), 0)) }));
  const best = Math.min(...tot.map(x => x.t));
  const tied = tot.filter(x => x.t - best < 1e-9).map(x => x.no);
  return new Set(tied.length > 1 ? tied : []);
}
const tieRound = () => !!S.data.tiebreaker && tiedForFirst().size > 1;
const itemOf = st => st.tb ? S.data.tiebreaker : st.ex ? S.data.example : S.data.items[st.i];
const roundPill = st => st.tb ? 'DO-OR-DIE ROUND' : st.ex ? 'PRACTICE ROUND' : `ITEM ${st.i + 1} OF ${S.data.items.length}`;

// ---------------------------------------------------------------- sound (synthesised, no files)
const Sound = (() => {
  let ctx, nbuf;
  const ac = () => {
    if (!ctx) { try { ctx = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { return null; } }
    if (ctx.state === 'suspended') ctx.resume();
    return ctx;
  };
  function tone(freq, dur, type = 'sine', vol = .2, when = 0) {
    if (S.muted) return; const c = ac(); if (!c) return;
    const t = c.currentTime + when, o = c.createOscillator(), g = c.createGain();
    o.type = type; o.frequency.setValueAtTime(freq, t);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(c.destination); o.start(t); o.stop(t + dur + 0.05);
  }
  function noise(dur, vol, when = 0, freq = 1000, q = 1) {
    if (S.muted) return; const c = ac(); if (!c) return;
    if (!nbuf) { nbuf = c.createBuffer(1, c.sampleRate, c.sampleRate); const d = nbuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; }
    const t = c.currentTime + when, s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
    s.buffer = nbuf; f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = q;
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f).connect(g).connect(c.destination); s.start(t); s.stop(t + dur + .02);
  }
  return {
    unlock: ac,
    tick: () => tone(1500, .025, 'square', .035),
    pop: () => { tone(520, .09, 'triangle', .14); tone(780, .07, 'triangle', .06, .03); },
    ding: () => { tone(1318.5, 1.1, 'sine', .24); tone(1975.5, 1, 'sine', .1, .02); tone(2637, .6, 'sine', .05, .04); },
    whoosh: () => { for (let i = 0; i < 6; i++) noise(.12, .05 + i * .012, i * .04, 400 + i * 350, .8); },
    fanfare: () => {
      const n = [[523.25, 0], [659.25, .14], [783.99, .28], [1046.5, .42], [783.99, .62], [1046.5, .76]];
      n.forEach(([f, w], i) => { const d = i === n.length - 1 ? 1.3 : .22; tone(f, d, 'square', .045, w); tone(f / 2, d, 'triangle', .09, w); });
      [1046.5, 1318.5, 1568].forEach(f => tone(f, 1.4, 'sine', .07, .76));
    },
    beep: last => { tone(last ? 1320 : 880, .18, 'square', .07); tone(last ? 660 : 440, .18, 'triangle', .1); },
    buzzer: () => { tone(140, .9, 'sawtooth', .12); tone(147, .9, 'sawtooth', .12); tone(70, .9, 'square', .06); },
    drumroll: ms => {
      const s = ms / 1000;
      for (let t = 0; t < s; t += .045) noise(.05, .04 + .16 * t / s, t, 180, .7);
      noise(.9, .35, s, 5000, .4); tone(110, .5, 'sine', .3, s);
    },
  };
})();

// ---------------------------------------------------------------- confetti
const Confetti = (() => {
  const cv = $('#confetti'), cx = cv.getContext('2d');
  const colors = ['#FFD23F', '#E8112D', '#1B4DDB', '#1FCB6B', '#FF2E88', '#FF7A00', '#ffffff', '#7FE3FF'];
  let parts = [], running = false;
  const resize = () => { const d = devicePixelRatio || 1; cv.width = innerWidth * d; cv.height = innerHeight * d; cx.setTransform(d, 0, 0, d, 0, 0); };
  addEventListener('resize', resize); resize();
  const add = (x, y, vx, vy, g = .28) => parts.push({ x, y, vx, vy, g, w: 6 + Math.random() * 8, h: 9 + Math.random() * 10,
    r: Math.random() * 6.3, vr: (Math.random() - .5) * .35, c: colors[Math.random() * colors.length | 0], t: Math.random() * 10 });
  function run() {
    if (running) return; running = true;
    const step = () => {
      cx.clearRect(0, 0, innerWidth, innerHeight);
      for (const p of parts) {
        p.vy += p.g; p.vx *= .985; p.vy *= .985; p.x += p.vx; p.y += p.vy; p.r += p.vr; p.t += .12;
        cx.save(); cx.translate(p.x, p.y); cx.rotate(p.r); cx.fillStyle = p.c;
        cx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h * Math.abs(Math.cos(p.t))); cx.restore();
      }
      parts = parts.filter(p => p.y < innerHeight + 40);
      if (parts.length) requestAnimationFrame(step); else { running = false; cx.clearRect(0, 0, innerWidth, innerHeight); }
    };
    requestAnimationFrame(step);
  }
  function burst(x, y, n = 110) {
    for (let i = 0; i < n; i++) { const a = Math.random() * Math.PI * 2, s = 3 + Math.random() * 11; add(x, y, Math.cos(a) * s, Math.sin(a) * s - 7); }
    run();
  }
  function rain(sec = 5) {
    const end = performance.now() + sec * 1000;
    const drip = () => { for (let i = 0; i < 7; i++) add(Math.random() * innerWidth, -20, (Math.random() - .5) * 3, 2 + Math.random() * 3, .06); run(); if (performance.now() < end) requestAnimationFrame(drip); };
    drip(); burst(innerWidth * .15, innerHeight * .75, 90); burst(innerWidth * .85, innerHeight * .75, 90);
  }
  return { burst, rain, clear: () => { parts = []; } };
})();

// ---------------------------------------------------------------- marquee bulbs
function addBulbs(box) {
  box.querySelectorAll(':scope > .bulb').forEach(b => b.remove());
  const mini = box.classList.contains('mini'), inset = mini ? 9 : 15, gap = mini ? 22 : 30;
  const W = box.offsetWidth - 2 * inset, H = box.offsetHeight - 2 * inset;
  if (W <= 0 || H <= 0) return;
  const nx = Math.max(2, Math.round(W / gap)), ny = Math.max(2, Math.round(H / gap)), pts = [];
  for (let i = 0; i < nx; i++) pts.push([inset + W * i / nx, inset]);
  for (let i = 0; i < ny; i++) pts.push([inset + W, inset + H * i / ny]);
  for (let i = 0; i < nx; i++) pts.push([inset + W - W * i / nx, inset + H]);
  for (let i = 0; i < ny; i++) pts.push([inset, inset + H - H * i / ny]);
  const frag = document.createDocumentFragment();
  pts.forEach(([x, y], i) => { const b = document.createElement('i'); b.className = 'bulb ' + (i % 2 ? 'b' : 'a'); b.style.left = x + 'px'; b.style.top = y + 'px'; frag.appendChild(b); });
  box.appendChild(frag);
}
const bulbsAll = () => app.querySelectorAll('.marquee').forEach(addBulbs);
document.fonts && document.fonts.ready.then(bulbsAll);

function setView(name, html, animate) {
  app.innerHTML = html; S.view = name;
  if (!animate) app.firstElementChild?.classList.add('still');
  bulbsAll(); requestAnimationFrame(bulbsAll);
}

// ---------------------------------------------------------------- stages
function buildStages() {
  const d = S.data, st = [{ t: 'title' }];
  if (d.example) st.push({ t: 'intro', ex: true }, { t: 'price', ex: true }, { t: 'guesses', ex: true });
  d.items.forEach((it, i) => st.push({ t: 'intro', i }, { t: 'countdown', i }, { t: 'price', i }, { t: 'guesses', i }, { t: 'board', i }));
  const places = Math.min(3, d.groups.length);
  if (d.items.length && places) {
    if (tieRound()) st.push({ t: 'tie' }, { t: 'intro', tb: true }, { t: 'countdown', tb: true }, { t: 'price', tb: true }, { t: 'guesses', tb: true });
    for (let s = 0; s <= places; s++) st.push({ t: 'podium', step: s, places });
    st.push({ t: 'final' }, { t: 'thanks' });
  }
  S.stages = st;
  if (S.idx >= st.length) S.idx = st.length - 1;
}
function label(st) {
  const n = st.tb ? 'Do-or-die' : st.ex ? 'Practice' : st.i != null ? `Item ${st.i + 1}` : '';
  switch (st.t) {
    case 'title': return 'Title screen';
    case 'intro': return `${n} · ${itemOf(st).name}`;
    case 'countdown': return `${n} · Countdown`;
    case 'price': return `${n} · Price reveal`;
    case 'guesses': return `${n} · Guesses`;
    case 'board': return `${n} · Leaderboard`;
    case 'tie': return 'It’s a tie!';
    case 'podium': return st.step === 0 ? 'Podium' : `Podium · reveal #${st.places - st.step + 1}`;
    case 'final': return 'Final standings';
    case 'thanks': return 'Thank you / winners';
  }
}
function go(i, animate = true) {
  if (!S.stages.length) return;
  S.idx = Math.max(0, Math.min(S.stages.length - 1, i));
  try { localStorage.setItem('tpir-stage', S.idx); } catch (e) {}
  render(animate);
}
const next = () => { if (S.idx < S.stages.length - 1) go(S.idx + 1, true); };
const prev = () => { if (S.idx > 0) go(S.idx - 1, false); };

function render(animate) {
  S.timers.forEach(clearTimeout); S.timers = []; S.token++;
  if (!animate) S.busyUntil = 0;
  Confetti.clear();
  const st = S.stages[S.idx];
  ({ title: renderTitle, intro: renderItem, price: renderItem, countdown: renderCountdown, guesses: renderGuesses,
     board: renderBoard, tie: renderTie, podium: renderPodium, final: renderFinal, thanks: renderThanks })[st.t](st, animate);
  updateControls();
}

// ---------------------------------------------------------------- screens
function logoHTML(title) {
  const words = title.trim().split(/\s+/);
  const lines = words.length >= 3 ? [words.slice(0, Math.ceil(words.length / 2)), words.slice(Math.ceil(words.length / 2))] : [words];
  let k = 0;
  return lines.map(l => `<span class="ln">${l.map(w => `<span class="w c${k % 4}" style="animation-delay:${.15 + .12 * k++}s">${esc(w)}</span>`).join('')}</span>`).join('');
}

function renderTitle(st, animate) {
  const d = S.data, n = d.items.length, priced = d.items.filter(i => i.price != null).length;
  const complete = d.groups.filter(g => g.missing.every(m => !m)).length, G = d.groups.length;
  const ind = d.items.filter(i => i.type !== 'Bundle').length, bun = n - ind;
  document.title = d.title;
  setView('title', `
  <section class="screen title-screen">
    <div class="checks">
      <div class="check ${n ? 'ok' : 'bad'}"><b>${n}</b> items</div>
      <div class="check ${n && priced === n ? 'ok' : 'bad'}"><b>${priced}/${n}</b> prices entered</div>
      <div class="check ${G ? 'ok' : 'bad'}"><b>${G}</b> groups</div>
      <div class="check ${G && complete === G ? 'ok' : 'warn'}"><b>${complete}/${G}</b> groups with all guesses</div>
    </div>
    <div class="marquee">
      ${d.subtitle ? `<div class="logo-sub">${esc(d.subtitle)}</div>` : ''}
      <h1 class="logo">${logoHTML(d.title)}</h1>
    </div>
    <div class="cod">COME ON DOWN!</div>
    <div class="rules">
      <div class="rule">🎁 <b>${n}</b> items · ${ind} individual + ${bun} bundle${bun === 1 ? '' : 's'}</div>
      ${isPts() ? `
      <div class="rule">🎯 Closest guess${d.noOver ? ' <b>without going over</b>' : ''} gets <b>${d.points[0] ?? 0} pts</b>${d.points.length > 1 ? ` · next: ${d.points.slice(1).join(', ')}` : ''}${d.exactBonus ? ` · exact <b>+${d.exactBonus}</b>` : ''}</div>
      <div class="rule">🏆 <b>Most points</b> wins</div>` : `
      <div class="rule">🎯 % error = <b>|guess − price| ÷ price</b></div>
      <div class="rule">🏆 <b>Lowest mean</b> % error wins</div>`}
    </div>
    <div class="hint">Press <kbd>→</kbd> or <kbd>Space</kbd> to start</div>
  </section>`, animate);
}

function renderItem(st, animate) {
  const it = itemOf(st), key = 'item-' + (st.tb ? 'tb' : st.ex ? 'ex' : st.i);
  if (st.t === 'price' && animate && S.view === key) { rollPrice(it); return; }
  const shown = st.t === 'price' && !animate;
  const nextIsCountdown = st.t === 'intro' && !st.ex;
  setView(key, `
  <section class="screen item-screen ${st.tb ? 'tb' : ''}">
    <div class="item-top">
      <span class="pill">${roundPill(st)}</span>
      ${typeBadge(it)}
    </div>
    <div class="item-body">
      <div class="showcase"><div class="spot loop"></div>${visualHTML(it)}</div>
      <div class="item-info">
        <h2 class="item-name">${esc(it.name)}</h2>
        ${it.desc ? `<p class="item-desc">${esc(it.desc)}</p>` : ''}
        <div class="tag ${shown ? 'revealed' : ''}" id="tag"><div class="tag-body"><div class="tag-hole"></div>
          <div class="tag-label">ACTUAL RETAIL PRICE</div>
          <div class="tag-price" id="tagPrice">${shown ? esc(peso(it.price)) : '<span class="qm loop">₱ ? ? ?</span>'}</div>
        </div></div>
      </div>
    </div>
    ${sourceHTML(it, shown)}
    <div class="hint">${nextIsCountdown ? `Press <kbd>→</kbd> to start the ${S.data.countdown}-second countdown`
      : st.t === 'intro' ? 'Press <kbd>→</kbd> to reveal the price' : 'Press <kbd>→</kbd> to see the guesses'}</div>
  </section>`, animate);
  if (st.t === 'price' && animate) { busy(1000); later(700, () => rollPrice(it)); }
}
// Small "Source: store · link" footnote for the answer slides (Items columns G-H).
function sourceHTML(it, visible) {
  if (!it.source && !it.link) return '';
  let short = (it.link || '').replace(/^https?:\/\/(www\.)?/i, '').replace(/[?#].*$/, '').replace(/\/$/, '');
  if (short.length > 70) short = short.slice(0, 67) + '…';
  const sep = it.source && short ? ' · ' : '';
  return `<div class="src ${visible ? 'show' : ''}" id="srcNote">Source: ${esc(it.source)}${sep}${short ? `<span class="lnk">${esc(short)}</span>` : ''}</div>`;
}
function visualHTML(it) {
  return it.image
    ? `<img src="${esc(TPIR.imgSrc(it.image))}" alt="" onerror="this.outerHTML='<div class=&quot;gift&quot;>🎁</div>'">`
    : `<div class="gift">${it.type === 'Bundle' ? '🎁' : '🎀'}</div>`;
}
function typeBadge(it) {
  const m = { Bundle: ['bundle', 'BUNDLE'], Individual: ['single', 'INDIVIDUAL ITEM'], Tiebreaker: ['tbb', 'TIEBREAKER'], Example: ['exb', 'EXAMPLE'] }[it.type] || ['single', ''];
  return `<span class="badge ${m[0]}">${m[1]}</span>`;
}

function renderCountdown(st, animate) {
  const it = itemOf(st), secs = S.data.countdown || 5;
  setView('countdown', `
  <section class="screen cd-screen ${st.tb ? 'tb' : ''}">
    <div class="item-top"><span class="pill">${roundPill(st)}</span><span class="cd-name">${esc(it.name)}</span></div>
    <div class="cd-wrap">
      <div class="cd-item">${visualHTML(it)}</div>
      <div class="cd-clock" id="cdClock">
        <svg viewBox="0 0 200 200"><circle class="cd-bg" cx="100" cy="100" r="88"/><circle class="cd-fg" id="cdFg" cx="100" cy="100" r="88"/></svg>
        <div class="cd-num" id="cdNum">${animate ? secs : 0}</div>
      </div>
    </div>
    <div class="cd-msg" id="cdMsg">${animate ? 'WRITE YOUR GUESS!' : 'TIME’S UP! PAPERS UP!'}</div>
    <div class="hint">Press <kbd>→</kbd> to reveal the price</div>
  </section>`, animate);
  const fg = $('#cdFg'), num = $('#cdNum'), msg = $('#cdMsg'), clock = $('#cdClock');
  const C = 2 * Math.PI * 88;
  fg.style.strokeDasharray = C;
  const snap = location.hash.match(/cd=(\d+)/);  // screenshot helper: freeze the clock at N seconds
  if (!animate && snap) {
    num.textContent = snap[1]; fg.style.strokeDashoffset = C * (1 - snap[1] / secs);
    msg.textContent = 'WRITE YOUR GUESS!'; return;
  }
  if (!animate) { fg.style.strokeDashoffset = C; clock.classList.add('done'); msg.classList.add('up'); return; }
  fg.style.strokeDashoffset = 0;
  busy(secs * 1000 + 1800);
  later(400, () => {
    fg.style.transition = `stroke-dashoffset ${secs}s linear`; fg.style.strokeDashoffset = C;
    Sound.beep(false);
    for (let s = 1; s <= secs; s++) later(s * 1000, () => {
      const left = secs - s;
      num.textContent = left; num.classList.remove('pop'); void num.offsetWidth; num.classList.add('pop');
      if (left > 0) { Sound.beep(false); if (left <= 2) clock.classList.add('hurry'); }
      else {
        Sound.buzzer(); clock.classList.add('done'); msg.textContent = 'TIME’S UP! PAPERS UP!'; msg.classList.add('up');
      }
    });
  });
}

function renderTie(st, animate) {
  const tied = standings(S.data.items.length).filter(r => r.rank === 1);
  setView('tie', `
  <section class="screen tie-screen">
    <div class="marquee mini"><h2 class="tie-title">IT’S A TIE!</h2></div>
    <div class="tie-sub">${tied.length} tables share the top score of <b>${fmtScore(tied[0].total, S.data.items.length)}</b></div>
    <div class="tie-cards">${tied.map((r, i) => `<div class="tie-card" style="animation-delay:${.4 + i * .2}s">${esc(r.g.name)}</div>`).join('<span class="vs">VS</span>')}</div>
    <div class="dod">DO OR DIE!</div>
    <div class="hint">Press <kbd>→</kbd> for the do-or-die item</div>
  </section>`, animate);
  if (animate) { Sound.drumroll(1200); later(1300, () => Sound.buzzer()); busy(2500); }
}

function renderThanks(st, animate) {
  const top = standings(S.data.items.length, true).slice(0, 3);
  const medal = ['🥇', '🥈', '🥉'];
  setView('thanks', `
  <section class="screen thanks-screen">
    <div class="marquee"><h1 class="logo small">${logoHTML('THANK YOU FOR PLAYING!')}</h1></div>
    <div class="winners">${top.map((r, i) => `<div class="winner w${i + 1}" style="animation-delay:${.6 + i * .25}s"><span>${medal[i]}</span><b>${esc(r.g.name)}</b></div>`).join('')}</div>
    <div class="claim">Winners, please see our team after the game to claim your prizes!</div>
  </section>`, animate);
  if (animate) later(900, () => { Sound.fanfare(); Confetti.rain(5); });
}

function rollPrice(it) {
  const el = $('#tagPrice'), tag = $('#tag');
  $('.hint').innerHTML = 'Press <kbd>→</kbd> to see everyone’s guesses';
  if (it.price == null) { el.innerHTML = '<span class="qm">NOT SET</span>'; return; }
  const str = peso(it.price), digits = [...str].filter(c => /\d/.test(c)).map(Number);
  const strip = `<span class="strip">${Array.from({ length: 30 }, (_, k) => `<span>${k % 10}</span>`).join('')}</span>`;
  el.innerHTML = [...str].map(ch => /\d/.test(ch) ? `<span class="dg">${strip}</span>` : `<span>${esc(ch)}</span>`).join('');
  const strips = [...el.querySelectorAll('.strip')];
  void el.offsetWidth;
  let maxDur = 0;
  strips.forEach((s, k) => {
    const dur = 1500 + k * 380; maxDur = Math.max(maxDur, dur);
    s.style.transition = `transform ${dur}ms cubic-bezier(.12,.8,.22,1)`;
    s.style.transform = `translateY(${-(20 + digits[k]) * 1.1}em)`;
  });
  busy(maxDur + 800);
  let elapsed = 0;
  const tick = () => { if (elapsed >= maxDur - 150) return; Sound.tick(); const gap = 45 + elapsed / 10; elapsed += gap; later(gap, tick); };
  tick();
  later(maxDur, () => {
    tag.classList.add('revealed'); Sound.ding();
    $('#srcNote')?.classList.add('show');
    const b = tag.getBoundingClientRect(); Confetti.burst(b.left + b.width / 2, b.top + b.height / 2, 130);
  });
}

function renderGuesses(st, animate) {
  const d = S.data, it = itemOf(st);
  let rows;
  if (st.ex) rows = (it.guesses || []).map((x, i) => ({ g: { no: i + 1, name: x.name }, guess: x.guess, p: x.pct, miss: x.guess == null, pts: x.pts }));
  else if (st.tb) {
    const tied = tiedForFirst();
    rows = d.groups.filter(g => tied.has(g.no)).map(g => ({ g, guess: g.tb?.guess, p: g.tb?.pct, miss: g.tb?.guess == null }));
  } else rows = d.groups.map(g => ({ g, guess: g.guesses[st.i], p: g.pct[st.i], miss: g.missing[st.i], pts: isPts() ? g.score[st.i] : null }));
  // Points mode with "no going over": a guess above the price is a bust (0 points, can't be closest).
  const strict = isPts() && d.noOver && it.price != null;
  rows.forEach(r => { r.bust = strict && !r.miss && r.guess > it.price + 1e-9; });
  const nextHint = st.ex ? 'Press <kbd>→</kbd> to start the game' : st.tb ? 'Press <kbd>→</kbd> for the podium' : 'Press <kbd>→</kbd> for the leaderboard';
  const sorted = [...rows].sort((a, b) => (a.miss - b.miss) || (a.bust - b.bust) || ((a.p ?? 1e18) - (b.p ?? 1e18)) || a.g.no - b.g.no);
  const valid = sorted.filter(r => !r.miss && !r.bust && r.p != null), best = valid.length ? valid[0].p : null;
  const isBest = r => best != null && !r.miss && !r.bust && r.p != null && Math.abs(r.p - best) < 1e-9;
  const n = rows.length, cols = Math.max(1, Math.min(n, Math.ceil(Math.sqrt(n * 1.3)))), rws = Math.max(1, Math.ceil(n / cols));
  setView('guesses', `
  <section class="screen guesses-screen">
    <div class="g-head">
      <div class="g-title"><span class="pill">${st.tb ? 'DO-OR-DIE' : st.ex ? 'PRACTICE' : 'ITEM ' + (st.i + 1)}</span><h2>${esc(it.name)}</h2></div>
      <div class="actual"><small>ACTUAL PRICE</small><b>${esc(peso(it.price))}</b></div>
    </div>
    <div class="cards ${n <= 4 ? 'few' : ''}" id="cards" style="grid-template-columns:repeat(${cols},minmax(0,1fr));grid-template-rows:repeat(${rws},minmax(0,1fr))">
      ${n ? '' : '<div class="empty">No guesses yet.</div>'}</div>
    ${sourceHTML(it, true)}
    <div class="hint">${nextHint}</div>
  </section>`, animate);
  const box = $('#cards');
  const mk = r => {
    const tier = r.miss || r.p == null ? 'na' : r.bust ? 'bust' : r.p < 1e-9 ? 'exact' : r.p <= 10 ? 'hot' : r.p <= 25 ? 'warm' : 'cold';
    const ou = r.miss || it.price == null ? '' : r.guess > it.price ? `<span class="ou over">${r.bust ? 'OVER · BUST' : 'OVER'}</span>`
      : r.guess < it.price ? '<span class="ou under">UNDER</span>' : '<span class="ou exact">EXACT!</span>';
    const foot = r.pts != null && !st.tb
      ? `<span class="pts ${r.pts > 0 ? 'won' : ''}">${r.pts > 0 ? '+' : ''}${fmtPts(r.pts)}</span>`
      : `<span>${r.p == null ? '—' : pct(r.p) + ' off'}</span>`;
    const el = document.createElement('div');
    el.className = 'gc ' + tier;
    el.innerHTML = `<div class="gc-in"><div class="gc-name">${esc(r.g.name)}</div>
      <div class="gc-guess">${r.miss ? 'No guess' : esc(peso(r.guess))}</div>
      <div class="gc-foot">${foot}${ou}</div>
      <div class="ribbon">${r.p != null && r.p < 1e-9 ? 'EXACT!' : 'CLOSEST!'}</div></div>`;
    return el;
  };
  const els = new Map(rows.map(r => [r.g.no, mk(r)]));
  if (!animate) {
    sorted.forEach(r => { const el = els.get(r.g.no); if (isBest(r)) el.classList.add('closest'); box.appendChild(el); });
    return;
  }
  rows.forEach(r => { const el = els.get(r.g.no); el.classList.add('pending'); box.appendChild(el); });
  const step = Math.min(120, 2400 / Math.max(1, n)), tSort = 500 + n * step + 900;
  rows.forEach((r, i) => later(500 + i * step, () => { els.get(r.g.no).classList.remove('pending'); Sound.pop(); }));
  later(tSort, () => { flip(box, sorted.map(r => els.get(r.g.no))); Sound.whoosh(); });
  later(tSort + 1300, () => {
    sorted.filter(isBest).forEach(r => {
      const el = els.get(r.g.no); el.classList.add('closest');
      const b = el.getBoundingClientRect(); Confetti.burst(b.left + b.width / 2, b.top + b.height / 2, 70);
    });
    Sound.ding();
  });
  busy(tSort + 1800);
}

// Smoothly move elements to a new order (First-Last-Invert-Play).
function flip(container, ordered, dur = 950) {
  const first = new Map(ordered.map(e => [e, e.getBoundingClientRect()]));
  ordered.forEach(e => container.appendChild(e));
  ordered.forEach(e => {
    const a = first.get(e), b = e.getBoundingClientRect();
    e.style.transition = 'none'; e.style.transform = `translate(${a.left - b.left}px,${a.top - b.top}px)`;
  });
  void container.offsetWidth;
  ordered.forEach((e, i) => { e.style.transition = `transform ${dur}ms cubic-bezier(.5,0,.2,1) ${i * 18}ms`; e.style.transform = ''; });
}

const modeLine = () => isPts() ? 'total points &nbsp;·&nbsp; most points wins' : 'mean % error &nbsp;·&nbsp; lowest wins';
const boardHTML = (title, sub) => `
  <section class="screen board-screen">
    <div class="b-head"><div class="marquee mini"><h2>${title}</h2></div><div class="b-sub">${sub}</div></div>
    <div class="board" id="board"></div>
    <div class="hint">Press <kbd>→</kbd> to continue</div>
  </section>`;

function layoutBoard(board, rows, k, opt = {}) {
  const n = rows.length;
  if (!n) { board.innerHTML = '<div class="empty">No groups yet — add them in the host controls (⚙).</div>'; return; }
  const rh = Math.max(26, Math.min(72, Math.floor(board.clientHeight / n)));
  board.style.setProperty('--rh', rh + 'px');
  const best = sortKey(rows[0].total), worst = sortKey(rows[n - 1].total);
  const prevRank = opt.prev ? new Map(opt.prev.map(r => [r.g.no, r.rank])) : null;
  rows.forEach((r, pos) => {
    let el = board.querySelector(`.row[data-no="${r.g.no}"]`);
    const fresh = !el;
    if (fresh) {
      el = document.createElement('div'); el.className = 'row'; el.dataset.no = r.g.no; el.dataset.val = '0';
      const [c1, c2] = PALETTE[(r.g.no - 1) % PALETTE.length];
      el.style.setProperty('--c1', c1); el.style.setProperty('--c2', c2);
      el.innerHTML = '<div class="rank"></div><div class="rname"><span class="nm"></span><span class="move"></span></div><div class="bar"><div class="fill"></div></div><div class="delta"></div><div class="score"></div>';
    }
    el.querySelector('.nm').textContent = r.g.name;
    el.style.top = pos * rh + 'px';
    el.querySelector('.rank').textContent = k ? r.rank : '–';
    el.classList.remove('r1', 'r2', 'r3', 'lead');
    if (k && r.rank <= 3) el.classList.add('r' + r.rank);
    if (k && r.rank === 1) el.classList.add('lead');
    const w = k ? (worst - best < 1e-9 ? 100 : 18 + 82 * (worst - sortKey(r.total)) / (worst - best)) : 0;
    el.querySelector('.fill').style.width = w + '%';
    const sc = el.querySelector('.score'), from = +el.dataset.val;
    el.dataset.val = r.total;
    if (opt.count && !fresh) countTo(sc, from, r.total, 1100, opt.prevK ?? k - 1, k); else sc.textContent = fmtScore(r.total, k);
    const dl = el.querySelector('.delta');
    dl.textContent = !(opt.prev && k && r.last != null) ? ''
      : isPts() ? (r.g.missing[k - 1] ? 'no guess ' : '') + '+' + fmtPts(r.last)
      : (r.g.missing[k - 1] ? 'no guess: ' : 'this item: ') + pct(r.last);
    el.classList.toggle('showdelta', !!dl.textContent);
    const mv = el.querySelector('.move'); mv.className = 'move'; mv.textContent = '';
    if (prevRank && k > 1) {
      const dlt = prevRank.get(r.g.no) - r.rank;
      if (dlt > 0) { mv.classList.add('up'); mv.textContent = '▲' + dlt; }
      else if (dlt < 0) { mv.classList.add('down'); mv.textContent = '▼' + (-dlt); }
    }
    if (fresh) board.appendChild(el);
  });
}
// Count the shown score from its value after k0 items to its value after k1 items.
function countTo(el, from, to, dur, k0, k1) {
  const tok = S.token, t0 = performance.now();
  const a = isPts() ? from : (k0 ? from / k0 : 0), b = isPts() ? to : (k1 ? to / k1 : 0);
  const f = now => {
    if (tok !== S.token) return;
    const p = Math.min(1, (now - t0) / dur), e = 1 - Math.pow(1 - p, 3), v = a + (b - a) * e;
    el.textContent = isPts() ? fmtPts(Math.round(v)) : pct(v);
    if (p >= 1) el.textContent = fmtScore(to, k1);
    if (p < 1) requestAnimationFrame(f);
  };
  requestAnimationFrame(f);
}

function renderBoard(st, animate) {
  const k = st.i + 1, N = S.data.items.length;
  setView('board', boardHTML('LEADERBOARD', `After item ${k} of ${N} &nbsp;·&nbsp; ${modeLine()}`), animate);
  const board = $('#board'), before = standings(k - 1), after = standings(k);
  if (!animate) { layoutBoard(board, after, k, { prev: before }); return; }
  layoutBoard(board, before, k - 1);
  busy(3000);
  later(800, () => {
    layoutBoard(board, after, k, { prev: before, count: true }); Sound.whoosh();
    later(1200, () => { const lead = board.querySelector('.row.lead'); if (lead) { Sound.ding(); const b = lead.getBoundingClientRect(); Confetti.burst(b.left + 60, b.top + b.height / 2, 50); } });
  });
}

function renderPodium(st, animate) {
  const N = S.data.items.length, top = standings(N, true).slice(0, st.places);
  const reveal = (s, anim) => {
    const idx = st.places - s, el = app.querySelector(`.pcol[data-idx="${idx}"]`);
    if (!el) return;
    S.podiumShown = s;
    const hint = $('.hint');
    if (hint) hint.innerHTML = s < st.places ? 'Press <kbd>→</kbd> to reveal the next place' : 'Press <kbd>→</kbd> for the full standings';
    if (!anim) { el.classList.add('shown'); return; }
    const roll = idx === 0 ? 2600 : 1800;
    el.classList.add('drum'); Sound.drumroll(roll); busy(roll + 1500);
    later(roll, () => {
      el.classList.remove('drum'); el.classList.add('shown');
      const b = el.querySelector('.pcard').getBoundingClientRect();
      if (idx === 0) { Sound.fanfare(); Confetti.rain(6); } else { Sound.ding(); Confetti.burst(b.left + b.width / 2, b.top + b.height / 2, 90); }
    });
  };
  if (!(animate && S.view === 'podium' && S.podiumShown === st.step - 1)) {
    const col = (r, idx) => `
      <div class="pcol place${idx + 1}" data-idx="${idx}">
        <div class="ptop"><div class="pcard"><div class="pname">${esc(r.g.name)}</div><div class="pscore">${fmtScore(r.total, N)}${isPts() ? '' : ' mean error'}</div></div>
          <div class="pmystery">?</div></div>
        <div class="pblock"><div class="pnum">${r.rank}</div></div>
      </div>`;
    setView('podium', `
    <section class="screen podium-screen">
      <h2 class="p-title">AND THE WINNERS ARE…</h2>
      <div class="podium">${[1, 0, 2].filter(i => i < top.length).map(i => col(top[i], i)).join('')}</div>
      <div class="hint">Press <kbd>→</kbd> to reveal #${st.places}</div>
    </section>`, animate);
    S.podiumShown = 0;
    for (let s = 1; s <= (animate ? st.step - 1 : st.step); s++) reveal(s, false);
  }
  if (animate && st.step > 0) reveal(st.step, true);
}

function renderFinal(st, animate) {
  const N = S.data.items.length, rows = standings(N, true);
  setView('final', boardHTML('FINAL STANDINGS', `After all ${N} items &nbsp;·&nbsp; ${modeLine()}`), animate);
  const board = $('#board');
  layoutBoard(board, rows, N);
  $('.hint').textContent = 'Merry Christmas! 🎄';
  if (!animate) return;
  const els = [...board.querySelectorAll('.row')], gap = 110;
  els.forEach((el, i) => { el.style.animationDelay = (els.length - 1 - i) * gap + 'ms'; el.classList.add('enter'); });
  els.forEach((el, i) => later((els.length - 1 - i) * gap, Sound.pop));
  later(els.length * gap + 400, () => { Sound.fanfare(); Confetti.rain(4); });
  busy(els.length * gap + 1500);
}

// ---------------------------------------------------------------- host tools
function toggleTable() {
  const ex = $('#tableOv'); if (ex) { ex.remove(); return; }
  if (!S.data) return;
  const d = S.data, rk = new Map(standings(d.items.length, true).map(r => [r.g.no, r]));
  document.body.insertAdjacentHTML('beforeend', `
  <div id="tableOv">
    <div class="ov-head"><h3>Score sheet (host view)</h3><button id="ovClose">✕ Close (T)</button></div>
    <div class="ov-scroll"><table class="scores">
      <thead><tr><th>#</th><th class="l">Group</th>${d.items.map(it => `<th>${esc(it.name)}<br><small>${esc(peso(it.price))}</small></th>`).join('')}<th>${isPts() ? 'Total points' : 'Mean % error'}</th>${d.tiebreaker ? '<th>Tiebreaker</th>' : ''}<th>Rank</th></tr></thead>
      <tbody>${d.groups.map(g => { const r = rk.get(g.no); return `<tr class="${r.rank === 1 ? 'top' : ''}"><td>${g.no}</td><td class="l">${esc(g.name)}</td>${
        d.items.map((it, i) => `<td class="${g.missing[i] ? 'miss' : ''}">${g.missing[i] ? 'no guess' : esc(peso(g.guesses[i]))}<br><small>${isPts() ? fmtPts(g.score[i] ?? 0) + (g.over[i] && d.noOver ? ' (over)' : '') : pct(g.score[i])}</small></td>`).join('')
      }<td><b>${fmtScore(r.total, d.items.length)}</b></td>${d.tiebreaker ? `<td>${g.tb && g.tb.guess != null ? esc(peso(g.tb.guess)) + '<br><small>' + pct(g.tb.pct) + '</small>' : ''}</td>` : ''}<td><b>${r.rank}</b></td></tr>`; }).join('')}</tbody>
    </table></div>
  </div>`);
  $('#ovClose').onclick = toggleTable;
}
function toggleMute() {
  S.muted = !S.muted; $('#bSound').textContent = S.muted ? '🔇' : '🔊';
  try { localStorage.setItem('tpir-muted', S.muted ? '1' : '0'); } catch (e) {}
}
function toggleFull() {
  if (document.fullscreenElement) document.exitFullscreen(); else document.documentElement.requestFullscreen?.();
}
function updateControls() {
  const sel = $('#stageSel');
  sel.innerHTML = S.stages.map((st, i) => `<option value="${i}">${i + 1}. ${esc(label(st))}</option>`).join('');
  sel.value = S.idx;
}

// Host controls: control.html in an overlay on top of the show (or in its own window with ↗).
function toggleEdit(force) {
  const ov = $('#editOv'), open = force ?? !ov;
  if (!open) { ov?.remove(); refresh(true); return; }
  if (ov) return;
  document.body.insertAdjacentHTML('beforeend', `<div id="editOv"><iframe src="control.html?embed=1" title="Host controls"></iframe></div>`);
  $('#editOv iframe').focus();
}
const openControlWindow = () => window.open('control.html', 'tpir-control', 'width=1280,height=860');
addEventListener('message', e => {
  if (e.origin !== location.origin) return;
  if (e.data === 'tpir-close') toggleEdit(false);
  else if (e.data === 'tpir-changed') S.dirty = true;
});

$('#bSound').textContent = S.muted ? '🔇' : '🔊';
const btn = (id, fn) => $(id).addEventListener('click', e => { Sound.unlock(); e.currentTarget.blur(); fn(); });
btn('#bPrev', prev); btn('#bNext', next); btn('#bTable', toggleTable); btn('#bSound', toggleMute); btn('#bFull', toggleFull);
btn('#bEdit', () => toggleEdit()); btn('#bWin', openControlWindow);
$('#stageSel').addEventListener('change', e => { go(+e.target.value, false); e.target.blur(); });
addEventListener('keydown', e => {
  if (e.target.tagName === 'SELECT' || e.ctrlKey || e.altKey || e.metaKey) return;
  Sound.unlock();
  const k = e.key;
  if (!S.data) return;
  if ($('#editOv')) { if (k === 'Escape') toggleEdit(false); return; }
  if (k === 'e' || k === 'E' || k === 'h' || k === 'H') { e.preventDefault(); toggleEdit(true); return; }
  if (['ArrowRight', ' ', 'PageDown', 'Enter'].includes(k)) { e.preventDefault(); if (!$('#tableOv')) next(); }
  else if (['ArrowLeft', 'PageUp', 'Backspace'].includes(k)) { e.preventDefault(); if (!$('#tableOv')) prev(); }
  else if (k === 'Home') go(0, false);
  else if (k === 'End') go(S.stages.length - 1, false);
  else if (k === 'm' || k === 'M') toggleMute();
  else if (k === 't' || k === 'T') toggleTable();
  else if (k === 'f' || k === 'F') toggleFull();
  else if (k === 'Escape') $('#tableOv')?.remove();
});
let rz;
addEventListener('resize', () => { clearTimeout(rz); rz = setTimeout(() => { if (S.data && performance.now() > S.busyUntil) render(false); else bulbsAll(); }, 250); });

// ---------------------------------------------------------------- data from this browser (host controls)
function setStatus(d) {
  const el = $('#status');
  el.className = 'ok';
  el.textContent = `● ${d.mode === 'points' ? 'Points' : 'Mean % error'} scoring · ${d.items.length} items · ${d.groups.length} groups · ⚙ or E to edit`;
}
// Re-read the game. Called when the host controls change something (here or in another window).
function refresh(force) {
  const d = TPIR.derive(TPIR.load());
  const h = JSON.stringify(d);
  S.dirty = false;
  if (h === S.hash) return;
  if (S.data && !force && performance.now() < S.busyUntil) { S.dirty = true; return; } // don't interrupt an animation
  const first = !S.data;
  S.hash = h; S.data = d; buildStages(); setStatus(d);
  if (first) {
    const m = location.hash.match(/stage=(\d+)/);  // e.g. #stage=12 (used for screenshots)
    if (/clean/.test(location.hash)) document.body.classList.add('clean');
    if (m) { go(+m[1] - 1, false); return; }
    let saved = 0; try { saved = +localStorage.getItem('tpir-stage') || 0; } catch (e) {}
    go(saved, saved === 0);
  } else render(false);
}
addEventListener('storage', e => { if (e.key === TPIR.KEY) S.dirty = true; });
refresh();
setInterval(() => { if (S.dirty) refresh(); }, 400);
})();
