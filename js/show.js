/* The Number Is Right — presentation (TV) screen, web edition.
   Guess the NUMBER, closest WITHOUT going over wins. Data is pushed in by host.js via Show.update(). */
(() => {
'use strict';
const $ = (s, el = document) => el.querySelector(s);
const app = $('#app');
const S = { data: null, hash: '', stages: [], idx: 0, view: null, token: 0, timers: [], busyUntil: 0,
            muted: false, podiumShown: 0 };
try { S.muted = localStorage.getItem('nir-muted') === '1'; } catch (e) {}

// ---------------------------------------------------------------- helpers
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const peso = n => n == null ? '—' : '₱' + Number(n).toLocaleString('en-PH',
  { minimumFractionDigits: Number.isInteger(n) ? 0 : 2, maximumFractionDigits: 2 });
const later = (ms, fn) => { const tok = S.token; S.timers.push(setTimeout(() => { if (tok === S.token) fn(); }, ms)); };
const busy = ms => { S.busyUntil = Math.max(S.busyUntil, performance.now() + ms); };
const same = (a, b) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();
const PALETTE = [['#FF2E88', '#FF7A00'], ['#1B4DDB', '#22D3EE'], ['#1FCB6B', '#A3E635'], ['#8B5CF6', '#EC4899'],
  ['#F59E0B', '#FFD23F'], ['#E8112D', '#FF6B6B'], ['#06B6D4', '#3B82F6'], ['#10B981', '#14B8A6'],
  ['#F97316', '#FACC15'], ['#A855F7', '#6366F1']];

// Units: ₱ money, "time" (minutes shown as 6h 52m), or any word (photos, unread, pairs...)
const isPeso = u => /^(₱|php|peso|pesos|p)$/i.test((u || '').trim());
const isTime = u => /^(time|screen time|mins?|minutes|hh?:mm)$/i.test((u || '').trim());
function fmt(r, n) {
  if (n == null) return '—';
  if (isPeso(r.unit)) return peso(n);
  if (isTime(r.unit)) {
    const t = Math.round(n), h = Math.floor(t / 60), m = t % 60;
    return h ? `${h}h ${String(m).padStart(2, '0')}m` : `${m}m`;
  }
  return Number(n).toLocaleString('en-PH', { maximumFractionDigits: 2 });
}
const unitWord = r => isPeso(r.unit) || isTime(r.unit) || !r.unit || r.unit === '#' ? '' : r.unit;
const fmtU = (r, n) => n == null ? '—' : fmt(r, n) + (unitWord(r) ? ' ' + unitWord(r) : '');
const ptsTxt = n => `${n} pt${n === 1 ? '' : 's'}`;

// ---------------------------------------------------------------- game rules
const D = () => S.data;
const regular = () => D().rounds.filter(r => r.kind === 'normal' || r.kind === 'bluff');
const showcase = () => D().rounds.find(r => r.kind === 'showcase') || null;
const tbRound = () => D().rounds.find(r => r.kind === 'tiebreaker') || null;
const scoring = () => [...regular(), ...(showcase() ? [showcase()] : [])];

// Who plays a round: everyone but the subject; showcase = finalists; tiebreaker = tied for 1st.
function eligible(r) {
  if (r.kind === 'showcase') return finalists();
  if (r.kind === 'tiebreaker') return tiedForFirst();
  return new Set(D().players.filter(p => !same(p.name, r.about)).map(p => p.no));
}
const resultCache = new Map();
function result(r) {
  if (resultCache.has(r)) return resultCache.get(r);
  const P = D().points, el = eligible(r), A = r.answer, tb = r.kind === 'tiebreaker';
  const rows = D().players.filter(p => el.has(p.no) || (r.kind !== 'showcase' && !tb)).map(p => {
    const subject = !el.has(p.no), guess = subject ? null : p.guess[r.key], miss = !subject && guess == null;
    const bust = !tb && !subject && !miss && A != null && guess > A + 1e-9;
    const diff = guess == null || A == null ? null : A - guess;
    const bet = r.kind === 'bluff' && !subject ? p.bet[r.key] : null;
    return { p, guess, subject, miss, bust, diff, bet, betOk: bet != null && bet === r.truth, win: false, exact: false, pts: 0 };
  });
  const live = rows.filter(x => !x.subject && !x.miss && !x.bust && A != null);
  let best = null;
  if (live.length) best = tb ? Math.min(...live.map(x => Math.abs(x.diff))) : Math.min(...live.map(x => x.diff));
  rows.forEach(x => {
    if (best != null && !x.subject && !x.miss && !x.bust && Math.abs((tb ? Math.abs(x.diff) : x.diff) - best) < 1e-9) {
      x.win = true; x.exact = Math.abs(x.diff) < 1e-9;
      if (!tb) x.pts += (r.kind === 'showcase' ? P.showcase : P.win) + (x.exact ? P.exact : 0);
    }
    if (x.betOk) x.pts += P.bluff;
  });
  const rank = x => x.subject ? 5 : x.miss ? 4 : x.bust ? 3 : x.win ? 0 : 1;
  const sorted = [...rows].sort((a, b) => (rank(a) - rank(b))
    || (a.bust ? -(a.diff - b.diff) : Math.abs(a.diff ?? 0) - Math.abs(b.diff ?? 0)) || a.p.no - b.p.no);
  const res = { rows, sorted, winners: rows.filter(x => x.win), allBust: A != null && !live.length && rows.some(x => x.bust) };
  resultCache.set(r, res);
  return res;
}

// Standings after the first k scoring rounds: most points first; equal points share a rank.
// useTb: players tied for 1st are separated by the tiebreaker (closest either way).
function standings(k, useTb = false) {
  const sc = scoring().slice(0, k), tb = useTb ? tbRound() : null;
  const tbRes = tb && tiedForFirst().size > 1 ? new Map(result(tb).rows.filter(x => !x.subject).map(x => [x.p.no, x])) : null;
  const rows = D().players.map(p => {
    let total = 0;
    const per = sc.map(r => { const x = result(r).rows.find(y => y.p.no === p.no); return x ? x.pts : 0; });
    per.forEach(v => total += v);
    const t = tbRes?.get(p.no), tbv = t && t.diff != null ? Math.abs(t.diff) : null;
    return { p, total, tb: tbv, last: k ? per[k - 1] : 0 };
  });
  const tbKey = r => r.tb ?? 1e18;
  rows.sort((a, b) => (b.total - a.total) || (tbKey(a) - tbKey(b)) || a.p.no - b.p.no);
  let rank = 0;
  rows.forEach((r, i) => { const q = rows[i - 1]; if (i === 0 || q.total !== r.total || Math.abs(tbKey(q) - tbKey(r)) > 1e-9) rank = i + 1; r.rank = rank; });
  return rows;
}
let _fin = null, _tied = null;
function finalists() {
  if (_fin) return _fin;
  _fin = new Set();  // guard against recursion while computing
  const st = standings(regular().length), n = D().finalists;
  _fin = new Set(st.filter(r => r.rank <= n).map(r => r.p.no));
  return _fin;
}
function tiedForFirst() {
  if (_tied) return _tied;
  _tied = new Set();
  const st = standings(scoring().length);
  const top = st.filter(r => r.rank === 1);
  _tied = new Set(top.length > 1 && st.length ? top.map(r => r.p.no) : []);
  return _tied;
}
const tieRound = () => !!tbRound() && tiedForFirst().size > 1;
const nameOf = no => D().players.find(p => p.no === no)?.name ?? '';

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
    // "wah-wah" for a busted bid / a lie exposed
    sad: () => [392, 370, 349, 311].forEach((f, i) => tone(f, i === 3 ? .8 : .3, 'sawtooth', .06, i * .3)),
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
const burstAt = (el, n = 100) => { if (!el) return; const b = el.getBoundingClientRect(); Confetti.burst(b.left + b.width / 2, b.top + b.height / 2, n); };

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
  resultCache.clear(); _fin = null; _tied = null;
  const d = D(), st = [{ t: 'title' }];
  const reg = regular(), sc = showcase(), tb = tbRound();
  reg.forEach((r, k) => {
    st.push({ t: 'intro', r, k });
    if (r.kind === 'bluff') st.push({ t: 'claim', r, k });
    st.push({ t: 'countdown', r, k }, { t: 'reveal', r, k }, { t: 'guesses', r, k }, { t: 'board', r, k });
  });
  if (sc) {
    const k = reg.length;
    st.push({ t: 'scIntro', r: sc, k }, { t: 'countdown', r: sc, k }, { t: 'scReveal', r: sc, k }, { t: 'guesses', r: sc, k }, { t: 'board', r: sc, k });
  }
  const places = Math.min(3, d.players.length);
  if (scoring().length && places) {
    if (tieRound()) st.push({ t: 'tie' }, { t: 'intro', r: tb }, { t: 'countdown', r: tb }, { t: 'reveal', r: tb }, { t: 'guesses', r: tb });
    for (let s = 0; s <= places; s++) st.push({ t: 'podium', step: s, places });
    st.push({ t: 'final' }, { t: 'thanks' });
  }
  S.stages = st;
  if (S.idx >= st.length) S.idx = st.length - 1;
}
const roundName = st => !st.r ? '' : st.r.kind === 'tiebreaker' ? 'Tiebreaker' : st.r.kind === 'showcase' ? 'Showcase' : `Round ${st.k + 1}`;
function label(st) {
  const n = roundName(st);
  switch (st.t) {
    case 'title': return 'Title screen';
    case 'intro': return `${n} · ${st.r.question}`;
    case 'scIntro': return `${n} · finalists`;
    case 'claim': return `${n} · the claim`;
    case 'countdown': return `${n} · Countdown`;
    case 'reveal': return st.r.kind === 'bluff' ? `${n} · Real or fake?` : `${n} · Answer reveal`;
    case 'scReveal': return `${n} · Breakdown reveal`;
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
  render(animate);
  try { Show.onStage && Show.onStage(S.stages[S.idx], S.idx); } catch (e) { console.error(e); }
}
const next = () => { if (S.idx < S.stages.length - 1) go(S.idx + 1, true); };
const prev = () => { if (S.idx > 0) go(S.idx - 1, false); };

function render(animate) {
  S.timers.forEach(clearTimeout); S.timers = []; S.token++;
  if (!animate) S.busyUntil = 0;
  Confetti.clear();
  const st = S.stages[S.idx];
  ({ title: renderTitle, intro: renderRound, claim: renderRound, reveal: renderRound, countdown: renderCountdown,
     scIntro: renderShowcase, scReveal: renderShowcase, guesses: renderGuesses, board: renderBoard, tie: renderTie,
     podium: renderPodium, final: renderFinal, thanks: renderThanks })[st.t](st, animate);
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
  const d = D(), reg = regular(), n = reg.length, set = d.rounds.filter(r => r.answer != null).length;
  const P = d.points, G = d.players.length, nb = reg.filter(r => r.kind === 'bluff').length;
  document.title = d.title;
  setView('title', `
  <section class="screen title-screen">
    <div class="marquee">
      ${d.subtitle ? `<div class="logo-sub">${esc(d.subtitle)}</div>` : ''}
      <h1 class="logo">${logoHTML(d.title)}</h1>
    </div>
    <div class="cod">COME ON DOWN!</div>
    ${d.join ? `<div class="join" id="join">${joinHTML()}</div>` : ''}
    <div class="rules">
      <div class="rule">🎯 Closest <b>without going over</b> wins · +${P.win}</div>
      <div class="rule">💥 Go over = <b>BUST</b></div>
      <div class="rule">⭐ Exact = <b>+${P.exact} bonus</b></div>
      ${nb ? `<div class="rule">🤥 Bluff round${nb > 1 ? 's' : ''}: call it = <b>+${P.bluff}</b></div>` : ''}
      ${showcase() ? `<div class="rule">🏆 Showcase finale: top ${d.finalists} · <b>+${P.showcase}</b></div>` : ''}
    </div>
    ${d.pool ? `<div class="pool">💰 PRIZE POOL ${esc(peso(d.pool))} · WINNER TAKES ALL</div>` : ''}
    <div class="hint">Press <kbd>→</kbd> or <kbd>Space</kbd> to start</div>
  </section>`, animate);
}

function joinHTML() {
  const j = D().join, ps = D().players;
  return `<div class="join-card">${j.qr ? `<div class="qr">${j.qr}</div>` : ''}
      <div class="join-txt"><small>JOIN ON YOUR PHONE</small><div class="join-url">${esc(j.url)}</div>
      <small>GAME CODE</small><div class="join-code">${esc(j.code)}</div></div></div>
    <div class="join-ps">${ps.length ? ps.map(p => `<span class="jp ${p.online ? '' : 'off'}">${esc(p.name)}</span>`).join('')
      : '<span class="jp wait">Waiting for the barkada…</span>'}</div>`;
}
// who has locked in a guess for round r (shown on the TV while guessing is open)
const lockedIn = (p, r) => p.guess[r.key] != null && (r.kind !== 'bluff' || p.bet[r.key] != null);
function liveHTML(r) {
  if (!D().join || r.pending) return '';
  const el = eligible(r), ps = D().players.filter(p => el.has(p.no));
  if (!ps.length) return '';
  const done = ps.filter(p => lockedIn(p, r)).length;
  return `<span class="lv-n">${done}/${ps.length} locked in</span>` +
    ps.map(p => `<span class="lc ${lockedIn(p, r) ? 'in' : ''} ${p.online ? '' : 'off'}">${lockedIn(p, r) ? '✔ ' : ''}${esc(p.name)}</span>`).join('');
}
const liveBox = r => `<div class="live" id="live">${liveHTML(r)}</div>`;
function visualHTML(r) {
  const im = r.image || '';
  if (/^(data:image\/|https?:\/\/)/.test(im)) return `<img src="${esc(im)}" alt="">`;
  if (im && /\.\w{2,5}$/.test(im))
    return `<img src="images/${encodeURIComponent(im)}" alt="" onerror="this.outerHTML='<div class=&quot;gift emoji&quot;>🤔</div>'">`;
  return `<div class="gift emoji">${esc(im || (isPeso(r.unit) ? '💸' : isTime(r.unit) ? '⏱️' : '🤔'))}</div>`;
}
function badgeHTML(r) {
  if (r.kind === 'tiebreaker') return '<span class="badge tbb">TIEBREAKER</span>';
  if (r.kind === 'showcase') return '<span class="badge sc">SHOWCASE</span>';
  if (r.category) return `<span class="badge cat">${esc(r.category.toUpperCase())}</span>`;
  if (r.kind === 'bluff') return '<span class="badge bluff">BLUFF ROUND</span>';
  return '';
}
const aboutHTML = r => r.about ? `<span class="about">ABOUT: <b>${esc(r.about.toUpperCase())}</b></span>` : '';
const pillText = st => st.r.kind === 'tiebreaker' ? 'TIEBREAKER' : st.r.kind === 'showcase' ? 'SHOWCASE FINALE' : `ROUND ${st.k + 1} OF ${regular().length}`;
const tagHTML = (id, label, r, inner, extra = '') => `
  <div class="tag ${extra}" id="${id}"><div class="tag-body"><div class="tag-hole"></div>
    <div class="tag-label">${label}</div>
    <div class="tag-price" id="${id}P">${inner}</div>
    ${unitWord(r) ? `<div class="tag-unit">${esc(unitWord(r).toUpperCase())}</div>` : ''}
  </div></div>`;
const QM = '<span class="qm loop">? ? ?</span>';

// intro -> (bluff: claim) -> countdown -> reveal, all on one "round" view so the reveal rolls in place
function renderRound(st, animate) {
  const r = st.r, key = 'round-' + r.key, bluff = r.kind === 'bluff';
  const who = r.about && !same(r.about, 'the barkada') ? esc(r.about) : 'the host';
  const phase = st.t;  // intro | claim | reveal
  if (animate && S.view === key && phase === 'reveal' && !bluff) { revealAnswer(r); return; }
  if (animate && S.view === key && phase === 'claim') { revealClaim(r); return; }
  if (animate && S.view === key + '-claim' && phase === 'reveal') { revealTruth(r); return; }

  const doneClaim = bluff && (phase === 'reveal' || (phase === 'claim' && !animate));
  const doneAnswer = phase === 'reveal' && !animate;
  let tags;
  if (bluff) {
    const claimInner = doneClaim ? esc(fmt(r, r.claimed)) : QM;
    tags = tagHTML('tagC', `${esc((r.about || 'THEY').toUpperCase())} SAYS`, r, claimInner,
      doneAnswer && r.truth === 'fake' ? 'small struck' : doneAnswer ? 'small' : '');
    if (doneAnswer && r.truth === 'fake') tags += tagHTML('tagT', 'THE TRUTH', r, esc(fmt(r, r.answer)), 'revealed');
  } else {
    tags = tagHTML('tag', r.kind === 'tiebreaker' ? 'THE ANSWER' : 'THE REAL ANSWER', r, doneAnswer ? esc(fmt(r, r.answer)) : QM, doneAnswer ? 'revealed' : '');
  }
  const hint = phase === 'intro' && r.pending ? `Waiting for ${who}… (<kbd>→</kbd> skips ahead without their round)` : phase === 'intro' ? (bluff ? `Press <kbd>→</kbd> to see what ${who} claims` : `Press <kbd>→</kbd> to start the ${D().countdown}-second countdown`)
    : phase === 'claim' ? `Press <kbd>→</kbd> to start the countdown: bet + guess`
    : 'Press <kbd>→</kbd> to see everyone’s guesses';
  setView(phase === 'claim' || (bluff && phase === 'reveal' && animate) ? key + '-claim' : key, `
  <section class="screen item-screen ${r.kind === 'tiebreaker' ? 'tb' : ''}">
    <div class="item-top"><span class="pill">${pillText(st)}</span>${badgeHTML(r)}${aboutHTML(r)}</div>
    <div class="item-body">
      <div class="showcase"><div class="spot loop"></div>${visualHTML(r)}</div>
      <div class="item-info">
        <h2 class="item-name q">${esc(r.question)}</h2>
        ${r.note ? `<p class="item-desc note">${esc(r.note)}</p>` : ''}
        <div class="tags" id="tags">${tags}</div>
        ${phase === 'intro' ? (r.pending ? `<div class="locked">⏳ Waiting for ${who} to lock in their number on their phone…</div>`
          : `<div class="locked">🤫 Answer already locked in by ${who}</div>`) : ''}
      </div>
    </div>
    ${phase !== 'reveal' ? liveBox(r) : ''}
    <div class="hint">${hint}</div>
  </section>`, animate);
  if (bluff && doneClaim) {
    const tag = $('#tagC');
    tag.insertAdjacentHTML('beforeend', doneAnswer ? stampHTML(r.truth) : stampHTML('ask'));
  }
  if (animate && phase === 'reveal' && !bluff) { busy(1000); later(700, () => revealAnswer(r)); }
  if (animate && phase === 'claim') { busy(1000); later(700, () => revealClaim(r)); }
  if (animate && phase === 'reveal' && bluff) { busy(1000); later(600, () => revealTruth(r)); }
}
const stampHTML = k => `<div class="stamp ${k}">${k === 'ask' ? 'REAL OR FAKE?' : k === 'real' ? 'REAL! ✔' : 'FAKE! ✘'}</div>`;

// Roll each digit of `str` into place (slot-machine style); calls done() at the end.
function rollNumber(el, str, done) {
  const digits = [...str].filter(c => /\d/.test(c)).map(Number);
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
  busy(maxDur + 900);
  let elapsed = 0;
  const tick = () => { if (elapsed >= maxDur - 150) return; Sound.tick(); const gap = 45 + elapsed / 10; elapsed += gap; later(gap, tick); };
  tick();
  later(maxDur, done);
}
function revealAnswer(r) {
  const el = $('#tagP'), tag = $('#tag');
  $('.hint').innerHTML = 'Press <kbd>→</kbd> to see everyone’s guesses';
  $('.locked')?.remove();
  if (r.answer == null) { el.innerHTML = '<span class="qm">NOT SET</span>'; return; }
  rollNumber(el, fmt(r, r.answer), () => { tag.classList.add('revealed'); Sound.ding(); burstAt(tag, 130); });
}
function revealClaim(r) {
  const el = $('#tagCP'), tag = $('#tagC');
  S.view = 'round-' + r.key + '-claim';
  $('.hint').innerHTML = 'Press <kbd>→</kbd> to start the countdown: bet + guess';
  $('.locked')?.remove();
  if (r.claimed == null) { el.innerHTML = '<span class="qm">NOT SET</span>'; return; }
  rollNumber(el, fmt(r, r.claimed), () => { tag.classList.add('revealed'); Sound.ding(); tag.insertAdjacentHTML('beforeend', stampHTML('ask')); });
}
function revealTruth(r) {
  const tag = $('#tagC');
  $('.hint').innerHTML = 'Press <kbd>→</kbd> to see everyone’s guesses';
  Sound.drumroll(1800); busy(4500);
  later(1800, () => {
    tag.querySelector('.stamp')?.remove();
    tag.insertAdjacentHTML('beforeend', stampHTML(r.truth));
    if (r.truth === 'real') { Sound.fanfare(); burstAt(tag, 130); tag.classList.add('small'); return; }
    Sound.sad();
    later(1300, () => {
      tag.classList.add('small', 'struck');
      $('#tags').insertAdjacentHTML('beforeend', tagHTML('tagT', 'THE TRUTH', r, ''));
      rollNumber($('#tagTP'), fmt(r, r.answer), () => { $('#tagT').classList.add('revealed'); Sound.ding(); burstAt($('#tagT'), 120); });
    });
  });
}

function renderShowcase(st, animate) {
  const r = st.r, fin = [...finalists()].map(nameOf), reveal = st.t === 'scReveal';
  if (reveal && animate && S.view === 'showcase') { revealShowcase(r); return; }
  const shown = reveal && !animate, lines = r.breakdown.length ? r.breakdown : [{ label: 'Total', value: r.answer }];
  setView('showcase', `
  <section class="screen sc-screen">
    <div class="sc-head">
      <div class="marquee mini"><h2 class="tie-title">SHOWCASE FINALE</h2></div>
      <div class="tie-cards">${fin.map((n, i) => `<div class="tie-card" style="animation-delay:${.3 + i * .2}s">${esc(n)}</div>`).join('<span class="vs">VS</span>')}</div>
      <div class="sc-q">${esc(r.question)}</div>
    </div>
    <div class="sc-body">
      <div class="sc-list">${lines.map((b, i) => `<div class="sc-line"><span>${esc(b.label)}</span>
        <span class="sc-val ${shown ? '' : 'hid'}" data-i="${i}">${shown ? esc(fmt(r, b.value)) : '???'}</span></div>`).join('')}</div>
      ${tagHTML('tag', 'SHOWCASE TOTAL', r, shown ? esc(fmt(r, r.answer)) : QM, shown ? 'revealed' : '')}
    </div>
    ${reveal ? '' : liveBox(r)}
    <div class="hint">${reveal ? 'Press <kbd>→</kbd> to see the bids' : `Only the top ${D().finalists} bid · Press <kbd>→</kbd> for the countdown`}</div>
  </section>`, animate);
  if (reveal && animate) { busy(1000); later(600, () => revealShowcase(r)); }
  if (!reveal && animate) { Sound.drumroll(1000); later(1000, () => Sound.fanfare()); }
}
function revealShowcase(r) {
  const vals = [...app.querySelectorAll('.sc-val')], lines = r.breakdown.length ? r.breakdown : [];
  $('.hint').innerHTML = 'Press <kbd>→</kbd> to see the bids';
  const gap = 1100;
  vals.forEach((v, i) => later(i * gap, () => {
    if (!lines[i]) return;
    v.textContent = fmt(r, lines[i].value); v.classList.remove('hid'); v.classList.add('pop'); Sound.pop();
  }));
  busy(vals.length * gap + 1000);
  later(lines.length ? vals.length * gap + 300 : 0, () => {
    if (r.answer == null) { $('#tagP').innerHTML = '<span class="qm">NOT SET</span>'; return; }
    rollNumber($('#tagP'), fmt(r, r.answer), () => { $('#tag').classList.add('revealed'); Sound.fanfare(); burstAt($('#tag'), 160); });
  });
}

function renderCountdown(st, animate) {
  const r = st.r, secs = D().countdown || 10;
  const msgTxt = r.kind === 'bluff' ? 'BET REAL OR FAKE + GUESS!' : r.kind === 'showcase' ? 'FINALISTS, SEND YOUR BID!'
    : r.kind === 'tiebreaker' ? 'TIED PLAYERS, SEND IT IN!' : 'SEND YOUR GUESS!';
  setView('countdown', `
  <section class="screen cd-screen ${r.kind === 'tiebreaker' ? 'tb' : ''}">
    <div class="item-top"><span class="pill">${pillText(st)}</span><span class="cd-name">${esc(r.question)}</span></div>
    <div class="cd-wrap">
      <div class="cd-item">${visualHTML(r)}</div>
      <div class="cd-clock" id="cdClock">
        <svg viewBox="0 0 200 200"><circle class="cd-bg" cx="100" cy="100" r="88"/><circle class="cd-fg" id="cdFg" cx="100" cy="100" r="88"/></svg>
        <div class="cd-num" id="cdNum">${animate ? secs : 0}</div>
      </div>
    </div>
    <div class="cd-msg" id="cdMsg">${animate ? msgTxt : 'TIME’S UP! PHONES DOWN!'}</div>
    ${liveBox(r)}
    <div class="hint">Press <kbd>→</kbd> for the reveal</div>
  </section>`, animate);
  const fg = $('#cdFg'), num = $('#cdNum'), msg = $('#cdMsg'), clock = $('#cdClock');
  const C = 2 * Math.PI * 88;
  fg.style.strokeDasharray = C;
  if (!animate) { fg.style.strokeDashoffset = C; clock.classList.add('done'); msg.classList.add('up'); return; }
  fg.style.strokeDashoffset = 0;
  busy(secs * 1000 + 1800);
  later(400, () => {
    fg.style.transition = `stroke-dashoffset ${secs}s linear`; fg.style.strokeDashoffset = C;
    Sound.beep(false);
    for (let s = 1; s <= secs; s++) later(s * 1000, () => {
      const left = secs - s;
      num.textContent = left; num.classList.remove('pop'); void num.offsetWidth; num.classList.add('pop');
      if (left > 0) { Sound.beep(false); if (left <= 3) clock.classList.add('hurry'); }
      else { Sound.buzzer(); clock.classList.add('done'); msg.textContent = 'TIME’S UP! PHONES DOWN!'; msg.classList.add('up'); }
    });
  });
}

function renderTie(st, animate) {
  const tied = [...tiedForFirst()].map(nameOf), top = standings(scoring().length)[0];
  setView('tie', `
  <section class="screen tie-screen">
    <div class="marquee mini"><h2 class="tie-title">IT’S A TIE!</h2></div>
    <div class="tie-sub">${tied.length} players share the top score of <b>${ptsTxt(top.total)}</b></div>
    <div class="tie-cards">${tied.map((n, i) => `<div class="tie-card" style="animation-delay:${.4 + i * .2}s">${esc(n)}</div>`).join('<span class="vs">VS</span>')}</div>
    <div class="dod">DO OR DIE!</div>
    <div class="hint">Press <kbd>→</kbd> for the tiebreaker · closest either way wins</div>
  </section>`, animate);
  if (animate) { Sound.drumroll(1200); later(1300, () => Sound.buzzer()); busy(2500); }
}

function renderGuesses(st, animate) {
  const r = st.r, res = result(r), tb = r.kind === 'tiebreaker', bluff = r.kind === 'bluff';
  const rows = res.rows, n = rows.length;
  const nextHint = tb ? 'Press <kbd>→</kbd> for the podium' : 'Press <kbd>→</kbd> for the leaderboard';
  const cols = Math.max(1, Math.min(n, Math.ceil(Math.sqrt(n * 1.3)))), rws = Math.max(1, Math.ceil(n / cols));
  setView('guesses', `
  <section class="screen guesses-screen">
    <div class="g-head">
      <div class="g-title"><span class="pill">${tb ? 'TIEBREAKER' : r.kind === 'showcase' ? 'SHOWCASE' : 'ROUND ' + (st.k + 1)}</span><h2>${esc(r.question)}</h2></div>
      <div class="actual"><small>${bluff ? `THE TRUTH · ${r.truth === 'fake' ? 'IT WAS FAKE' : 'IT WAS REAL'}` : 'THE ANSWER'}</small><b>${esc(fmtU(r, r.answer))}</b></div>
    </div>
    <div class="cards ${n <= 4 ? 'few' : ''}" id="cards" style="grid-template-columns:repeat(${cols},minmax(0,1fr));grid-template-rows:repeat(${rws},minmax(0,1fr))">
      ${n ? '' : '<div class="empty">No players yet.</div>'}</div>
    <div class="hint">${nextHint}</div>
  </section>`, animate);
  const box = $('#cards');
  const mk = x => {
    const tier = x.subject ? 'subject' : x.miss ? 'na' : x.bust ? 'bust' : x.exact ? 'exact' : 'hot';
    let foot = '';
    if (x.subject) foot = '<span>It’s about them!</span>';
    else if (x.miss) foot = '<span>—</span>';
    else if (tb) foot = `<span>off by ${esc(fmt(r, Math.abs(x.diff)))}</span>${x.exact ? '<span class="ou exact">EXACT!</span>' : ''}`;
    else if (x.bust) foot = `<span>over by ${esc(fmt(r, -x.diff))}</span><span class="ou bust">BUST!</span>`;
    else foot = x.exact ? '<span>spot on</span><span class="ou exact">EXACT!</span>' : `<span>${esc(fmt(r, x.diff))} under</span><span class="ou under">UNDER</span>`;
    const betChip = bluff && !x.subject ? `<span class="bet ${x.bet == null ? 'none' : x.betOk ? 'ok' : 'bad'}">${x.bet == null ? 'no bet' : 'bet ' + x.bet.toUpperCase() + (x.betOk ? ' ✔' : ' ✘')}</span>` : '';
    const el = document.createElement('div');
    el.className = 'gc ' + tier;
    el.innerHTML = `<div class="gc-in"><div class="pts">${x.pts ? '+' + x.pts : ''}</div>
      <div class="gc-name">${esc(x.p.name)}</div>
      <div class="gc-guess">${x.subject ? '🤫 subject' : x.miss ? 'No guess' : esc(fmt(r, x.guess))}</div>
      <div class="gc-foot">${foot}</div>
      ${betChip ? `<div class="gc-foot">${betChip}</div>` : ''}
      <div class="ribbon">${x.exact ? 'EXACT!' : 'WINNER!'}</div></div>`;
    return el;
  };
  const els = new Map(rows.map(x => [x.p.no, mk(x)]));
  const finish = () => {
    res.sorted.forEach(x => { const el = els.get(x.p.no); if (x.win) el.classList.add('closest'); if (x.pts) el.classList.add('scored'); });
    if (res.allBust) app.querySelector('.screen').insertAdjacentHTML('beforeend',
      `<div class="banner">EVERYBODY WENT OVER! 💥<small>No winner this round${bluff ? ' (bluff points still count)' : ''}</small></div>`);
  };
  if (!animate) { res.sorted.forEach(x => box.appendChild(els.get(x.p.no))); finish(); return; }
  rows.forEach(x => { const el = els.get(x.p.no); el.classList.add('pending'); box.appendChild(el); });
  const step = Math.min(140, 2400 / Math.max(1, n)), tSort = 500 + n * step + 900;
  rows.forEach((x, i) => later(500 + i * step, () => { els.get(x.p.no).classList.remove('pending'); x.bust ? Sound.beep(false) : Sound.pop(); }));
  later(tSort, () => { flip(box, res.sorted.map(x => els.get(x.p.no))); Sound.whoosh(); });
  later(tSort + 1300, () => {
    finish();
    if (res.allBust) { Sound.sad(); return; }
    res.winners.forEach(x => burstAt(els.get(x.p.no), 80));
    res.winners.some(x => x.exact) ? Sound.fanfare() : Sound.ding();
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

const boardHTML = (title, sub) => `
  <section class="screen board-screen">
    <div class="b-head"><div class="marquee mini"><h2>${title}</h2></div><div class="b-sub">${sub}</div></div>
    <div class="board" id="board"></div>
    <div class="hint">Press <kbd>→</kbd> to continue</div>
  </section>`;

function layoutBoard(board, rows, k, opt = {}) {
  const n = rows.length;
  if (!n) { board.innerHTML = '<div class="empty">No players yet.</div>'; return; }
  const rh = Math.max(26, Math.min(72, Math.floor(board.clientHeight / n)));
  board.style.setProperty('--rh', rh + 'px');
  const max = Math.max(1, ...rows.map(r => r.total));
  const prevRank = opt.prev ? new Map(opt.prev.map(r => [r.p.no, r.rank])) : null;
  rows.forEach((r, pos) => {
    let el = board.querySelector(`.row[data-no="${r.p.no}"]`);
    const fresh = !el;
    if (fresh) {
      el = document.createElement('div'); el.className = 'row'; el.dataset.no = r.p.no; el.dataset.val = '0';
      const [c1, c2] = PALETTE[(r.p.no - 1) % PALETTE.length];
      el.style.setProperty('--c1', c1); el.style.setProperty('--c2', c2);
      el.innerHTML = '<div class="rank"></div><div class="rname"><span class="nm"></span><span class="move"></span></div><div class="bar"><div class="fill"></div></div><div class="delta"></div><div class="score"></div>';
    }
    el.querySelector('.nm').textContent = r.p.name;
    el.style.top = pos * rh + 'px';
    el.querySelector('.rank').textContent = k ? r.rank : '–';
    el.classList.remove('r1', 'r2', 'r3', 'lead');
    if (k && r.total > 0 && r.rank <= 3) el.classList.add('r' + r.rank);
    if (k && r.total > 0 && r.rank === 1) el.classList.add('lead');
    el.querySelector('.fill').style.width = (k ? 4 + 96 * r.total / max : 0) + '%';
    const sc = el.querySelector('.score'), from = +el.dataset.val;
    el.dataset.val = r.total;
    if (opt.count && !fresh && from !== r.total) countTo(sc, from, r.total, 1100); else sc.textContent = ptsTxt(r.total);
    const dl = el.querySelector('.delta');
    dl.textContent = opt.prev && k && r.last ? '+' + r.last : '';
    el.classList.toggle('showdelta', !!dl.textContent);
    const mv = el.querySelector('.move'); mv.className = 'move'; mv.textContent = '';
    if (prevRank && k > 1) {
      const dlt = prevRank.get(r.p.no) - r.rank;
      if (dlt > 0) { mv.classList.add('up'); mv.textContent = '▲' + dlt; }
      else if (dlt < 0) { mv.classList.add('down'); mv.textContent = '▼' + (-dlt); }
    }
    if (fresh) board.appendChild(el);
  });
}
function countTo(el, from, to, dur) {
  const tok = S.token, t0 = performance.now();
  const f = now => {
    if (tok !== S.token) return;
    const p = Math.min(1, (now - t0) / dur), e = 1 - Math.pow(1 - p, 3);
    el.textContent = ptsTxt(Math.round(from + (to - from) * e));
    if (p < 1) requestAnimationFrame(f);
  };
  requestAnimationFrame(f);
}

function renderBoard(st, animate) {
  const k = st.k + 1, N = scoring().length, sc = st.r.kind === 'showcase';
  setView('board', boardHTML(sc ? 'AFTER THE SHOWCASE' : 'LEADERBOARD',
    `${sc ? 'Showcase done' : `After round ${k} of ${regular().length}`} &nbsp;·&nbsp; points &nbsp;·&nbsp; highest wins`), animate);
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
  const top = standings(scoring().length, true).slice(0, st.places);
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
      if (idx === 0) { Sound.fanfare(); Confetti.rain(6); } else { Sound.ding(); burstAt(el.querySelector('.pcard'), 90); }
    });
  };
  if (!(animate && S.view === 'podium' && S.podiumShown === st.step - 1)) {
    const col = (r, idx) => `
      <div class="pcol place${idx + 1}" data-idx="${idx}">
        <div class="ptop"><div class="pcard"><div class="pname">${esc(r.p.name)}</div><div class="pscore">${ptsTxt(r.total)}</div></div>
          <div class="pmystery">?</div></div>
        <div class="pblock"><div class="pnum">${r.rank}</div></div>
      </div>`;
    setView('podium', `
    <section class="screen podium-screen">
      <h2 class="p-title">AND THE BARKADA CHAMP IS…</h2>
      <div class="podium">${[1, 0, 2].filter(i => i < top.length).map(i => col(top[i], i)).join('')}</div>
      <div class="hint">Press <kbd>→</kbd> to reveal #${st.places}</div>
    </section>`, animate);
    S.podiumShown = 0;
    for (let s = 1; s <= (animate ? st.step - 1 : st.step); s++) reveal(s, false);
  }
  if (animate && st.step > 0) reveal(st.step, true);
}

function renderFinal(st, animate) {
  const N = scoring().length, rows = standings(N, true);
  setView('final', boardHTML('FINAL STANDINGS', `After all ${N} rounds &nbsp;·&nbsp; points &nbsp;·&nbsp; highest wins`), animate);
  const board = $('#board');
  layoutBoard(board, rows, N);
  $('.hint').textContent = (D().outro || 'GG, barkada!') + ' 🎉';
  if (!animate) return;
  const els = [...board.querySelectorAll('.row')], gap = 110;
  els.forEach((el, i) => { el.style.animationDelay = (els.length - 1 - i) * gap + 'ms'; el.classList.add('enter'); });
  els.forEach((el, i) => later((els.length - 1 - i) * gap, Sound.pop));
  later(els.length * gap + 400, () => { Sound.fanfare(); Confetti.rain(4); });
  busy(els.length * gap + 1500);
}

function renderThanks(st, animate) {
  const top = standings(scoring().length, true).slice(0, 3), medal = ['🥇', '🥈', '🥉'], pool = D().pool;
  setView('thanks', `
  <section class="screen thanks-screen">
    <div class="marquee"><h1 class="logo small">${logoHTML('SALAMAT, BARKADA!')}</h1></div>
    <div class="winners">${top.map((r, i) => `<div class="winner w${i + 1}" style="animation-delay:${.6 + i * .25}s"><span>${medal[i]}</span><b>${esc(r.p.name)}</b></div>`).join('')}</div>
    <div class="claim">${pool && top[0] ? `💰 ${esc(top[0].p.name)} takes the ${esc(peso(pool))} prize pool!` : 'Same time next year?'}</div>
  </section>`, animate);
  if (animate) later(900, () => { Sound.fanfare(); Confetti.rain(5); });
}

// ---------------------------------------------------------------- host tools
function toggleTable() {
  const ex = $('#tableOv'); if (ex) { ex.remove(); return; }
  if (!S.data) return;
  const sc = scoring(), tb = tbRound(), rk = new Map(standings(sc.length, true).map(r => [r.p.no, r]));
  const cell = (r, p) => {
    const x = result(r).rows.find(y => y.p.no === p.no);
    if (!x) return '<td></td>';
    if (x.subject) return '<td><small>subject</small></td>';
    const g = x.miss ? 'no guess' : esc(fmt(r, x.guess)) + (x.bust ? ' 💥' : '');
    const b = r.kind === 'bluff' ? ` · ${x.bet ? x.bet[0].toUpperCase() : '–'}${x.betOk ? '✔' : ''}` : '';
    return `<td class="${x.miss ? 'miss' : ''}">${g}<br><small>${x.pts ? '+' + x.pts : '0'}${b}</small></td>`;
  };
  document.body.insertAdjacentHTML('beforeend', `
  <div id="tableOv">
    <div class="ov-head"><h3>Score sheet (host view)</h3><button id="ovClose">✕ Close (T)</button></div>
    <div class="ov-scroll"><table class="scores">
      <thead><tr><th>#</th><th class="l">Player</th>${sc.map(r => `<th>${esc(r.key.toUpperCase())} · ${esc(r.about || '')}<br><small>${esc(fmtU(r, r.answer))}${r.kind === 'bluff' ? ' · ' + (r.truth || '').toUpperCase() : ''}</small></th>`).join('')}<th>Total</th>${tb && tieRound() ? `<th>Tiebreaker<br><small>${esc(fmt(tb, tb.answer))}</small></th>` : ''}<th>Rank</th></tr></thead>
      <tbody>${D().players.map(p => { const r = rk.get(p.no); return `<tr class="${r.rank === 1 ? 'top' : ''}"><td>${p.no}</td><td class="l">${esc(p.name)}</td>${
        sc.map(x => cell(x, p)).join('')}<td><b>${ptsTxt(r.total)}</b></td>${tb && tieRound() ? cell(tb, p) : ''}<td><b>${r.rank}</b></td></tr>`; }).join('')}</tbody>
    </table></div>
  </div>`);
  $('#ovClose').onclick = toggleTable;
}
function toggleMute() {
  S.muted = !S.muted; $('#bSound').textContent = S.muted ? '🔇' : '🔊';
  try { localStorage.setItem('nir-muted', S.muted ? '1' : '0'); } catch (e) {}
}
function toggleFull() {
  if (document.fullscreenElement) document.exitFullscreen(); else document.documentElement.requestFullscreen?.();
}
function updateControls() {
  const sel = $('#stageSel');
  sel.innerHTML = S.stages.map((st, i) => `<option value="${i}">${i + 1}. ${esc(label(st))}</option>`).join('');
  sel.value = S.idx;
}

$('#bSound').textContent = S.muted ? '🔇' : '🔊';
const btn = (id, fn) => $(id).addEventListener('click', e => { Sound.unlock(); e.currentTarget.blur(); fn(); });
btn('#bPrev', prev); btn('#bNext', next); btn('#bTable', toggleTable); btn('#bSound', toggleMute); btn('#bFull', toggleFull);
$('#stageSel').addEventListener('change', e => { go(+e.target.value, false); e.target.blur(); });
addEventListener('keydown', e => {
  if (e.target.closest && e.target.closest('input,textarea,select,[contenteditable],#panel.open,.modal')) return;
  if (e.ctrlKey || e.altKey || e.metaKey) return;
  Sound.unlock();
  const k = e.key;
  if (!S.data) return;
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

// ---------------------------------------------------------------- data in / API out
// While players send guesses: round screens only refresh the "locked in" chips, the title screen only
// refreshes the join box, everything else re-renders quietly (never in the middle of an animation).
let pendingTimer = null;
function update(d) {
  const h = JSON.stringify(d);
  if (h === S.hash) return;
  const first = !S.data, old = S.data, oldSt = S.stages[S.idx];
  S.hash = h; S.data = d; buildStages();
  if (first) { go(Math.min(S.idx, S.stages.length - 1), S.idx === 0); return; }
  if (oldSt) {  // keep pointing at the same screen if the stage list shifted
    const k = S.stages.findIndex(st => st.t === oldSt.t && (st.r?.key ?? null) === (oldSt.r?.key ?? null) && (st.step ?? null) === (oldSt.step ?? null));
    if (k >= 0) S.idx = k;
  }
  const st = S.stages[S.idx];
  updateControls();
  const look = x => JSON.stringify([x.title, x.subtitle, x.pool, x.points, x.finalists, x.rounds.map(r => [r.kind, r.answer != null])]);
  if (st.t === 'title' && $('#join') && look(old) === look(d)) { $('#join').innerHTML = joinHTML(); return; }
  if (st.r && ['intro', 'claim', 'countdown', 'reveal', 'scIntro', 'scReveal'].includes(st.t)) {
    const was = old.rounds.find(r => r.key === st.r.key);
    if (was && JSON.stringify(was) === JSON.stringify(st.r)) { const lv = $('#live'); if (lv) lv.innerHTML = liveHTML(st.r); return; }
  }
  softRender();
}
function softRender() {
  clearTimeout(pendingTimer);
  const wait = S.busyUntil - performance.now();
  if (wait > 0) { pendingTimer = setTimeout(softRender, wait + 50); return; }
  render(false);
}
function progressK() {  // scoring rounds whose results the room has seen so far
  const st = S.stages[S.idx]; if (!st || !S.data) return 0;
  if (['tie', 'podium', 'final', 'thanks'].includes(st.t) || (st.r && st.r.kind === 'tiebreaker')) return scoring().length;
  if (!st.r) return 0;
  return st.k + (['guesses', 'board'].includes(st.t) ? 1 : 0);
}
window.Show = {
  update, go: (i, a = false) => go(i, a), next, prev, render: () => render(false),
  stage: () => S.stages[S.idx], index: () => S.idx, stages: () => S.stages, label, data: () => S.data,
  result, standings, eligible: r => eligible(r), scoring: () => scoring(), progressK, toggleTable,
  unlock: () => Sound.unlock(), setStart: i => { S.idx = i; }, onStage: null,
};
})();
