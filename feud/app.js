/* Barkada Feud — Center of Stat edition.
   A Family Feud-style survey game for the TV. Questions come from /api/data (FamilyFeud.xlsx);
   the game state (revealed answers, strikes, who got each bank, Fast Money) lives in this browser. */
(() => {
'use strict';
const $ = (s, el = document) => el.querySelector(s);
const app = $('#app');
const S = { data: null, hash: '', stages: [], idx: 0, token: 0, timers: [], busyUntil: 0, muted: false,
            ft: { left: null, run: false, id: null } };
const KEY = 'feud-state-v1';
try { S.muted = localStorage.getItem('feud-muted') === '1'; } catch (e) {}

// ---------------------------------------------------------------- game state (saved in this browser)
const blank = () => ({ r: {}, adj: { l: 0, r: 0 }, fm: { cells: {}, cur: 0, hide: false, won: false }, idx: 0 });
let G = (() => { try { return Object.assign(blank(), JSON.parse(localStorage.getItem(KEY)) || {}); } catch (e) { return blank(); } })();
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(G)); } catch (e) {} };
const rs = r => (G.r[r.key] ||= { rev: [], late: [], x: 0, award: null });

// ---------------------------------------------------------------- helpers
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const later = (ms, fn) => { const tok = S.token; S.timers.push(setTimeout(() => { if (tok === S.token) fn(); }, ms)); };
const busy = ms => { S.busyUntil = Math.max(S.busyUntil, performance.now() + ms); };
const D = () => S.data;
const other = s => (s === 'l' ? 'r' : 'l');
const DEF_COL = { l: '#E8112D', r: '#1FCB6B' };
const col = s => { const c = D().teams[s].color; return /^#?[0-9a-f]{3,8}$/i.test(c) ? (c[0] === '#' ? c : '#' + c) : DEF_COL[s]; };
const pic = p => !p ? '' : /\.(png|jpe?g|gif|webp|svg)$/i.test(p) ? `<img src="images/${encodeURIComponent(p)}" alt="">` : esc(p);
const cur = () => S.stages[S.idx];

// ---------------------------------------------------------------- scoring
const mainRounds = () => D().rounds.filter(r => r.kind !== 'sudden');
const sudden = () => D().rounds.find(r => r.kind === 'sudden') || null;
const bankOf = r => rs(r).rev.reduce((t, i) => t + (r.answers[i]?.pts || 0), 0) * r.mult;
function scores(withSudden = true) {
  const t = { l: +G.adj.l || 0, r: +G.adj.r || 0 };
  const list = mainRounds();
  if (withSudden && sudden() && tiedBeforeSudden()) list.push(sudden());
  list.forEach(r => { const s = rs(r); if (s.award && r.kind !== 'practice') t[s.award] += bankOf(r); });
  return t;
}
const tiedBeforeSudden = () => { const t = scores(false); return t.l === t.r && mainRounds().some(r => r.kind !== 'practice' && rs(r).award); };
const fmTotal = () => Object.values(G.fm.cells).reduce((t, c) => t + (c.step >= 2 ? +c.pts || 0 : 0), 0);

// ---------------------------------------------------------------- sound (synthesised, no files)
const Sound = (() => {
  let ctx, nbuf;
  const ac = () => {
    if (!ctx) { try { ctx = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { return null; } }
    if (ctx.state === 'suspended') ctx.resume();
    return ctx;
  };
  function tone(freq, dur, type = 'sine', vol = .2, when = 0, slide) {
    if (S.muted) return; const c = ac(); if (!c) return;
    const t = c.currentTime + when, o = c.createOscillator(), g = c.createGain();
    o.type = type; o.frequency.setValueAtTime(freq, t);
    if (slide) o.frequency.exponentialRampToValueAtTime(slide, t + dur);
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
  const chord = (fs, dur, when, type = 'square', vol = .04) => fs.forEach(f => { tone(f, dur, type, vol, when); tone(f / 2, dur, 'triangle', vol * 1.8, when); });
  return {
    unlock: ac,
    tick: () => tone(1500, .025, 'square', .035),
    pop: () => { tone(520, .09, 'triangle', .14); tone(780, .07, 'triangle', .06, .03); },
    // answer on the board: bright double bell
    ding: () => { tone(1174.7, .5, 'sine', .22); tone(2349, .35, 'sine', .06); tone(1568, .9, 'sine', .2, .09); tone(3136, .5, 'sine', .05, .09); noise(.15, .05, 0, 6000, .6); },
    topDing: () => { Sound.ding(); [1568, 1975.5, 2349].forEach((f, i) => tone(f, .6, 'triangle', .07, .25 + i * .07)); },
    // wrong answer: harsh two-oscillator buzzer
    buzzer: () => { tone(98, .85, 'sawtooth', .16); tone(104, .85, 'square', .1); tone(196, .85, 'sawtooth', .05); },
    double: () => { Sound.buzzer(); setTimeout(Sound.buzzer, 350); },
    whoosh: () => { for (let i = 0; i < 6; i++) noise(.12, .05 + i * .012, i * .04, 400 + i * 350, .8); },
    // round intro sting
    sting: () => { chord([392, 493.9], .16, 0); chord([523.25, 659.25], .16, .18); chord([659.25, 784, 1046.5], .7, .36); noise(.6, .12, .36, 4000, .5); },
    // bank goes to a team: rising arpeggio + sparkle
    cash: () => { [523.25, 659.25, 784, 1046.5, 1318.5, 1568].forEach((f, i) => tone(f, .25, 'triangle', .12, i * .06)); for (let i = 0; i < 8; i++) tone(2600 + Math.random() * 1800, .12, 'sine', .03, .35 + i * .05); },
    fanfare: () => {
      const n = [[523.25, 0], [659.25, .14], [783.99, .28], [1046.5, .42], [783.99, .62], [1046.5, .76]];
      n.forEach(([f, w], i) => { const d = i === n.length - 1 ? 1.3 : .22; tone(f, d, 'square', .045, w); tone(f / 2, d, 'triangle', .09, w); });
      [1046.5, 1318.5, 1568].forEach(f => tone(f, 1.4, 'sine', .07, .76));
    },
    beep: () => { tone(880, .16, 'square', .07); tone(440, .16, 'triangle', .1); },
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
  return { burst, rain };
})();
const burstAt = (el, n = 100) => { if (!el) return; const b = el.getBoundingClientRect(); Confetti.burst(b.left + b.width / 2, b.top + b.height / 2, n); };

// ---------------------------------------------------------------- marquee bulbs
function addBulbs(box) {
  box.querySelectorAll(':scope > .bulb').forEach(b => b.remove());
  const mini = box.classList.contains('mini'), inset = mini ? 9 : 13, gap = mini ? 22 : 30;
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

// ---------------------------------------------------------------- stages
function buildStages() {
  const d = D(), st = [{ t: 'title' }, { t: 'teams' }];
  let n = 0;
  mainRounds().forEach(r => { const k = r.kind === 'practice' ? 0 : ++n; st.push({ t: 'intro', r, k }, { t: 'board', r, k }); });
  const sd = sudden();
  if (sd && tiedBeforeSudden()) st.push({ t: 'intro', r: sd, k: 'SD' }, { t: 'board', r: sd, k: 'SD' });
  st.push({ t: 'winner' });
  if (d.fast.questions.length) st.push({ t: 'fastIntro' }, { t: 'fast' });
  st.push({ t: 'thanks' });
  // keep the host on the same round if the list changed (e.g. Sudden Death appeared)
  const was = S.stages[S.idx];
  S.stages = st;
  if (was) {
    const j = st.findIndex(x => x.t === was.t && (x.r?.key ?? '') === (was.r?.key ?? ''));
    if (j >= 0) S.idx = j;
  }
  if (S.idx >= st.length) S.idx = st.length - 1;
}
const roundName = st => !st.r ? '' : st.r.kind === 'practice' ? 'Practice' : st.r.kind === 'sudden' ? 'Sudden Death' : `Round ${st.k}`;
const label = st => ({
  title: 'Title', teams: 'Meet the teams', intro: `${roundName(st)} · intro`, board: `${roundName(st)} · board`,
  winner: 'Winner', fastIntro: 'Fast Money · intro', fast: 'Fast Money', thanks: 'Thank you',
}[st.t] || st.t);

// ---------------------------------------------------------------- screens
function scorebar(r, fx = {}) {
  const sc = scores(), T = D().teams, s = r ? rs(r) : null;
  const team = side => `<div class="tscore ${side} ${sc[side] > sc[other(side)] ? 'lead' : ''} ${fx.team === side ? 'go' : ''}" style="--tc:${col(side)}">
    <b>${esc(T[side].name)}</b><em>${sc[side]}</em></div>`;
  const mid = r ? `<div class="bank ${fx.bank ? 'go' : ''} ${s.award ? 'won' : ''}"><small>${r.kind === 'practice' ? 'PRACTICE' : 'BANK'}</small><em>${bankOf(r)}</em>${
    r.mult > 1 ? `<span class="mult">×${r.mult}</span>` : ''}${s.award ? `<span class="to">→ ${esc(T[s.award].name)}</span>` : ''}</div>` : '<div></div>';
  return `<div class="scorebar">${team('l')}${mid}${team('r')}</div>`;
}

const R = {};
R.title = () => {
  const d = D(), f = d.fast;
  return `<section class="screen">
    <div class="marquee title-box">${d.subtitle ? `<div class="logo-sub">${esc(d.subtitle)}</div>` : ''}
      <h1 class="logo">${d.title.split(/\s+/).map(w => `<span class="w">${esc(w)}</span>`).join(' ')}</h1></div>
    <div class="tag">Survey says…!</div>
    <div class="chips">
      <div class="chip">📋 Guess the <b>top answers</b> from the survey</div>
      <div class="chip">❌ <b>3 strikes</b> and the other team can <b>steal</b></div>
      <div class="chip">✨ <b>Double</b> &amp; <b>Triple</b> point rounds</div>
      ${f.questions.length ? `<div class="chip">⚡ Fast Money: reach <b>${f.target}</b> points${f.prize ? ` for <b>${esc(f.prize)}</b>` : ''}</div>` : ''}
    </div>
    <div class="hint">Press <kbd>→</kbd> or <kbd>Space</kbd> to start · <kbd>?</kbd> for host keys</div></section>`;
};
R.teams = () => {
  const T = D().teams;
  const card = s => `<div class="team-card ${s}" style="--tc:${col(s)}"><div class="pic">${pic(T[s].pic)}</div><h2>${esc(T[s].name)}</h2>
    <div class="members">${T[s].members.map(m => `<span>${esc(m)}</span>`).join('')}</div></div>`;
  return `<section class="screen"><div class="vs-wrap">${card('l')}<div class="vs">VS</div>${card('r')}</div></section>`;
};
R.intro = st => {
  const r = st.r, multTxt = { 1: 'SINGLE POINTS', 2: 'DOUBLE POINTS', 3: 'TRIPLE POINTS' }[r.mult] || `×${r.mult} POINTS`;
  const [top, big, badge, line] = r.kind === 'practice' ? ['WARM-UP', 'PRACTICE', 'JUST FOR FUN', 'No points yet. Let everyone get the hang of it!']
    : r.kind === 'sudden' ? ['IT\'S A TIE!', 'SUDDEN DEATH', 'TRIPLE POINTS', 'Only the #1 answer counts. First to the buzzer with it wins!']
    : ['ROUND', String(st.k), multTxt, 'Face-off! One player from each team, hands on the buzzer…'];
  return `<section class="screen"><div class="round-no">${top}</div><div class="round-big" style="${big.length > 3 ? 'font-size:clamp(60px,9vw,160px)' : ''}">${big}</div>
    <div class="mult-badge x${r.kind === 'practice' ? 1 : r.mult}">${badge}</div>${scorebar(null)}<div class="faceoff">${line}</div></section>`;
};
R.board = (st, fx) => {
  const r = st.r, s = rs(r), n = r.answers.length, sd = r.kind === 'sudden';
  const slots = sd ? 1 : n <= 4 ? 4 : 8;
  let tiles = '';
  for (let i = 0; i < slots; i++) {
    const a = r.answers[i];
    if (!a) { tiles += '<div class="tile empty"><div class="inner"><div class="face front"></div></div></div>'; continue; }
    const late = s.late.includes(i), open = late || s.rev.includes(i);
    tiles += `<div class="tile ${open ? 'open' : ''} ${late ? 'late' : ''} ${fx.flip === i ? 'go' : ''}" data-i="${i}"><div class="inner">
      <div class="face front"><span class="num">${i + 1}</span></div>
      <div class="face back"><span class="ans">${esc(a.text)}</span><span class="pts">${a.pts}</span></div></div></div>`;
  }
  const strikes = sd ? '' : `<div class="strikes">${[1, 2, 3].map(k => `<img src="assets/strike.svg" class="${s.x >= k ? '' : 'off'}" alt="">`).join('')}</div>`;
  const steal = s.x >= 3 && !s.award && !sd ? '<div class="steal">3 strikes. STEAL!</div>' : '';
  return `<section class="screen board-screen">${scorebar(r, fx)}
    ${r.kind === 'practice' ? '<div class="practice">PRACTICE ROUND · NO POINTS</div>' : ''}
    <div class="question">${esc(r.question)}</div>
    <div class="surveyline">${esc(D().surveyLine)}${n ? ` · ${sd ? 'Only the #1 answer counts' : `Top ${n} answers on the board`}` : ''}</div>
    <div class="marquee frame"><div class="grid ${slots === 4 || sd ? 'one' : ''} ${sd ? 'sudden' : ''}">${tiles}</div></div>${strikes}${steal}</section>`;
};
R.winner = () => {
  const sc = scores(), T = D().teams, tie = sc.l === sc.r, w = sc.l > sc.r ? 'l' : 'r';
  return `<section class="screen"><div class="win-sub">${tie ? 'AFTER ALL THAT…' : 'AND THE WINNING TEAM IS'}</div>
    <div class="win-name">${tie ? 'IT\'S A TIE!' : esc(T[w].name)}</div>
    <div class="final-scores">${['l', 'r'].map(s => `<div class="fs ${!tie && s !== w ? 'lose' : ''}" style="--tc:${col(s)}"><b>${esc(T[s].name)}</b><em>${sc[s]}</em></div>`).join('')}</div>
    ${D().fast.questions.length && !tie ? `<div class="fm-result">⚡ ${esc(T[w].name)} plays FAST MONEY!</div>` : ''}</section>`;
};
R.fastIntro = () => {
  const f = D().fast, sc = scores(), T = D().teams, who = sc.l === sc.r ? '' : T[sc.l > sc.r ? 'l' : 'r'].name;
  return `<section class="screen"><div class="round-no">${who ? esc(who) + ' PLAYS' : 'BONUS ROUND'}</div>
    <div class="round-big" style="font-size:clamp(70px,11vw,190px)">FAST MONEY</div>
    <div class="mult-badge">GOAL: ${f.target} POINTS</div>
    <div class="faceoff">${f.questions.length} questions · ${esc(f.players[0])} gets ${f.secs[0]}s, ${esc(f.players[1])} gets ${f.secs[1]}s · no repeats!${f.prize ? ` · Prize: ${esc(f.prize)}` : ''}</div></section>`;
};
function timerHtml() {
  const t = S.ft, f = D().fast, v = t.left ?? f.secs[G.fm.cur];
  return `<div class="timer ${t.run ? 'run' : t.left == null ? 'idle' : ''} ${t.run && t.left <= 5 ? 'low' : ''}">${v}</div>`;
}
R.fast = (st, fx) => {
  const f = D().fast, F = G.fm, tot = fmTotal();
  const column = p => `<div class="fm-col ${F.cur === p ? 'cur' : ''} ${p === 0 && F.hide ? 'hid' : ''}"><h4>${esc(f.players[p])}</h4>${
    f.questions.map((q, i) => {
      const k = p + '-' + i, c = F.cells[k];
      const cls = !c ? 'empty' : c.step === 0 ? 'ready' : '';
      return `<div class="fm-row ${cls} ${c && c.step >= 2 && !+c.pts ? 'zero' : ''} ${c && c.dup && c.step >= 1 ? 'dup' : ''} ${fx.row === k ? 'go' : ''}" data-p="${p}" data-q="${i}">
        <span class="said">${c && c.step >= 1 ? esc(c.said) : ''}</span><span class="fpts">${c && c.step >= 2 ? +c.pts : ''}</span></div>`;
    }).join('')}</div>`;
  return `<section class="screen fm-screen"><div class="fm-head"><div class="fm-title">FAST MONEY</div>${timerHtml()}</div>
    <div class="marquee fm-board">${column(0)}${column(1)}</div>
    <div class="fm-foot"><div class="fm-total ${tot >= f.target ? 'win' : ''}">TOTAL<em>${tot}</em></div>
    <div class="fm-target">Goal: ${f.target} points${f.prize ? ' · Prize: ' + esc(f.prize) : ''}</div></div></section>`;
};
R.thanks = () => {
  const f = D().fast, tot = fmTotal(), played = Object.keys(G.fm.cells).length;
  return `<section class="screen"><div class="thanks">SALAMAT,<br>BARKADA!</div>
    <div class="tag">Merry Christmas! 🎄</div>
    ${played && f.questions.length ? `<div class="fm-result">Fast Money: ${tot} points${tot >= f.target ? ' · WON! 🎉' : ''}</div>` : ''}</section>`;
};

function setView(html, animate) {
  app.innerHTML = html;
  if (!animate) app.firstElementChild?.classList.add('still');
  bulbsAll(); requestAnimationFrame(bulbsAll);
}
function render(animate, fx = {}) {
  const st = cur(); if (!st) return;
  setView(R[st.t](st, fx), animate);
  updateControls();
}

// ---------------------------------------------------------------- navigation
function stopTimer() { clearInterval(S.ft.id); S.ft.run = false; S.ft.id = null; }
function go(i, animate = true) {
  i = Math.max(0, Math.min(S.stages.length - 1, i));
  const leaving = cur();
  S.token++; S.timers.forEach(clearTimeout); S.timers = [];
  if (leaving?.t === 'fast' && S.stages[i]?.t !== 'fast') stopTimer();
  S.idx = i; G.idx = i; save();
  render(animate);
  if (animate) enterFx(cur());
}
function enterFx(st) {
  if (st.t === 'intro' || st.t === 'fastIntro') { Sound.sting(); busy(900); }
  else if (st.t === 'teams') { Sound.whoosh(); later(500, Sound.sting); }
  else if (st.t === 'board') Sound.whoosh();
  else if (st.t === 'winner') {
    busy(2600); Sound.drumroll(1800);
    later(1850, () => { Sound.fanfare(); Confetti.rain(5); });
  } else if (st.t === 'thanks') { Sound.fanfare(); Confetti.rain(4); }
}
const next = () => go(S.idx + 1, true);
const prev = () => go(S.idx - 1, false);

// ---------------------------------------------------------------- board actions
function boardRound() { const st = cur(); return st && st.t === 'board' ? st.r : null; }
function reveal(i, hide) {
  const r = boardRound(); if (!r || i >= r.answers.length) return;
  const s = rs(r), has = s.rev.includes(i) || s.late.includes(i);
  if (hide) {
    if (!has) return;
    s.rev = s.rev.filter(x => x !== i); s.late = s.late.filter(x => x !== i);
    save(); render(false); return;
  }
  if (has) return;
  const counts = !s.award;
  (counts ? s.rev : s.late).push(i);
  save();
  (i === 0 && counts ? Sound.topDing : Sound.ding)();
  render(false, { flip: i, bank: counts });
  if (counts && s.rev.length === r.answers.length) later(500, () => burstAt($('.frame'), 160));
}
function revealRest() {
  const r = boardRound(); if (!r) return;
  const s = rs(r), left = r.answers.map((_, i) => i).filter(i => !s.rev.includes(i) && !s.late.includes(i));
  left.forEach((i, n) => later(n * 650, () => { s.late.push(i); save(); Sound.ding(); render(false, { flip: i }); }));
  busy(left.length * 650 + 300);
}
function bigX(n) {
  $('#xov')?.remove();
  document.body.insertAdjacentHTML('beforeend', `<div id="xov">${'<img src="assets/strike.svg" alt="">'.repeat(n)}</div>`);
  const el = $('#xov'); setTimeout(() => el.remove(), 1450);
}
function strike(remove) {
  const r = boardRound(); if (!r) return;
  const s = rs(r);
  if (remove) { s.x = Math.max(0, s.x - 1); save(); render(false); return; }
  if (s.x < 3 && r.kind !== 'sudden') { s.x++; save(); render(false); bigX(s.x); } else bigX(1);
  Sound.buzzer();
}
function loneX() { if (boardRound() || cur()?.t === 'fast') { bigX(1); Sound.buzzer(); } }
function award(side) {
  const r = boardRound(); if (!r) return;
  const s = rs(r);
  s.award = s.award === side ? null : side;
  save();
  if (s.award) {
    Sound.cash(); render(false, { team: side });
    burstAt($('.tscore.' + side), 90);
  } else render(false);
  // a new award may create/remove the Sudden Death round
  const before = S.stages.length; buildStages(); if (S.stages.length !== before) updateControls();
}

// ---------------------------------------------------------------- fast money actions
function updTimer() { const el = $('.timer'); if (el) el.outerHTML = timerHtml(); }
function timerToggle() {
  if (cur()?.t !== 'fast') return;
  if (S.ft.run) { stopTimer(); updTimer(); return; }
  if (!S.ft.left) S.ft.left = D().fast.secs[G.fm.cur];
  S.ft.run = true; Sound.beep();
  S.ft.id = setInterval(() => {
    S.ft.left--;
    if (S.ft.left <= 0) { stopTimer(); S.ft.left = 0; Sound.buzzer(); }
    else if (S.ft.left <= 5) Sound.beep(); else Sound.tick();
    updTimer();
  }, 1000);
  updTimer();
}
function switchPlayer() {
  if (cur()?.t !== 'fast') return;
  stopTimer(); S.ft.left = null;
  G.fm.cur = 1 - G.fm.cur; G.fm.hide = G.fm.cur === 1;
  save(); Sound.whoosh(); render(false);
}
function toggleHide() { if (cur()?.t !== 'fast') return; G.fm.hide = !G.fm.hide; save(); Sound.whoosh(); render(false); }
function fmStep(k) {
  const c = G.fm.cells[k]; if (!c || c.step >= 2) return false;
  c.step++; save();
  if (c.step === 1) Sound.pop();
  else if (c.dup) Sound.double();
  else if (+c.pts > 0) Sound.ding(); else Sound.buzzer();
  render(false, { row: k });
  const f = D().fast, tot = fmTotal();
  if (c.step === 2 && tot >= f.target && !G.fm.won) {
    G.fm.won = true; save();
    later(400, () => { Sound.fanfare(); Confetti.rain(6); });
  } else if (tot < f.target && G.fm.won) { G.fm.won = false; save(); }
  return true;
}
function fmRevealNext() {
  const n = D().fast.questions.length, p = G.fm.cur;
  for (let i = 0; i < n; i++) if (fmStep(p + '-' + i)) return;
}
function fmFirstEmpty(p) { const n = D().fast.questions.length; for (let i = 0; i < n; i++) if (!G.fm.cells[p + '-' + i]) return i; return -1; }

const norm = s => String(s || '').toLowerCase().replace(/[^a-z0-9ñ ]+/g, ' ').replace(/\s+/g, ' ').trim();
function matchAnswer(q, said) {
  const x = norm(said); if (!x) return -1;
  return q.answers.findIndex(a => a.text.split('/').map(norm).filter(Boolean).some(alt =>
    alt === x || (x.length >= 3 && alt.includes(x)) || (alt.length >= 3 && x.includes(alt))));
}
let peek = false; try { peek = localStorage.getItem('feud-peek') === '1'; } catch (e) {}
function closeDlg() { $('#fmDlg')?.remove(); }
function fmDialog(p, q) {
  closeDlg();
  const f = D().fast, Q = f.questions[q], k = p + '-' + q, c = G.fm.cells[k], wasEmpty = !c;
  const opts = Q.answers.map((a, i) => `<button data-k="${i}"><kbd>#${i + 1}</kbd>${peek ? esc(a.text) + ' · ' : ''}${a.pts} pts</button>`).join('');
  document.body.insertAdjacentHTML('beforeend', `<div id="fmDlg"><div class="dlg">
    <h3>${esc(f.players[p])} · question ${q + 1} of ${f.questions.length}</h3>
    <div class="dq">${esc(Q.question)}</div>
    <input type="text" id="said" placeholder="What did they say? (Enter = auto-match)" value="${esc(c?.said || '')}" autocomplete="off">
    <div class="row2"><span id="mt">&nbsp;</span><span></span></div>
    <div class="opts">${opts}<button class="zero" data-k="none">Not on the board · 0</button>${p === 1 ? '<button class="zero" data-k="dup">Duplicate · 0</button>' : ''}</div>
    <div class="row2">
      <button id="dPeek">${peek ? '🙈 Hide answers' : '👁 Show answers'}</button>
      <span class="cust">Points <input type="number" id="cpts" min="0" value="${c ? +c.pts : ''}"><button id="dUse">Use</button></span>
      <span>${c ? '<button id="dClear">Clear</button> ' : ''}<button id="dCancel">Cancel (Esc)</button></span>
    </div></div></div>`);
  const inp = $('#said'), mt = $('#mt');
  const upd = () => { const i = matchAnswer(Q, inp.value); mt.textContent = !inp.value.trim() ? ' ' : i < 0 ? 'No match → 0 pts (or click an answer)' : `Matches #${i + 1} → ${Q.answers[i].pts} pts${peek ? ' (' + Q.answers[i].text + ')' : ''}`; };
  inp.addEventListener('input', upd); upd();
  inp.focus(); inp.select();
  const commit = (pts, dup = false, defSaid = '') => {
    G.fm.cells[k] = { said: inp.value.trim() || defSaid || '—', pts: Math.max(0, Math.round(+pts || 0)), dup, step: 0 };
    save(); closeDlg(); Sound.tick(); render(false);
    if (wasEmpty) { const nx = fmFirstEmpty(p); if (nx >= 0) fmDialog(p, nx); }
  };
  $('#fmDlg').addEventListener('click', e => {
    const b = e.target.closest('button');
    if (e.target.id === 'fmDlg') return closeDlg();
    if (!b) return;
    if (b.dataset.k === 'none') return commit(0);
    if (b.dataset.k === 'dup') return commit(0, true);
    if (b.dataset.k != null) { const a = Q.answers[+b.dataset.k]; return commit(a.pts, false, a.text); }
    if (b.id === 'dPeek') { peek = !peek; try { localStorage.setItem('feud-peek', peek ? '1' : '0'); } catch (er) {} const v = inp.value; fmDialog(p, q); $('#said').value = v; $('#said').dispatchEvent(new Event('input')); return; }
    if (b.id === 'dUse') return commit($('#cpts').value);
    if (b.id === 'dClear') { delete G.fm.cells[k]; save(); closeDlg(); render(false); return; }
    if (b.id === 'dCancel') return closeDlg();
  });
  $('#fmDlg').addEventListener('keydown', e => {
    e.stopPropagation();
    if (e.key === 'Escape') { closeDlg(); return; }
    if (e.key === 'Enter') {
      e.preventDefault();
      if (e.target.id === 'cpts') return commit(e.target.value);
      const i = matchAnswer(Q, inp.value);
      commit(i < 0 ? 0 : Q.answers[i].pts);
    }
  });
}
function fmClick(row, shift) {
  const p = +row.dataset.p, q = +row.dataset.q, c = G.fm.cells[p + '-' + q];
  if (!c || shift || c.step >= 2) fmDialog(p, q); else fmStep(p + '-' + q);
}

// ---------------------------------------------------------------- overlays: scores / game menu, help
function toggleTable() {
  if ($('#tableOv')) { $('#tableOv').remove(); return; }
  $('#helpOv')?.remove();
  const T = D().teams, sc = scores();
  const rows = [...mainRounds(), ...(sudden() && tiedBeforeSudden() ? [sudden()] : [])];
  let n = 0;
  const body = rows.map(r => {
    const s = rs(r), nm = r.kind === 'practice' ? 'Practice' : r.kind === 'sudden' ? 'Sudden Death' : 'Round ' + (++n);
    return `<tr><td class="l">${nm}</td><td class="l">${esc(r.question)}</td><td>×${r.mult}</td><td>${s.rev.length}/${r.answers.length} · ${s.x}✕</td>
      <td><b>${bankOf(r)}</b></td><td class="l">${s.award ? esc(T[s.award].name) : '—'}${r.kind === 'practice' ? ' <small>(no points)</small>' : ''}</td>
      <td><button data-reset="${esc(r.key)}">Reset round</button></td></tr>`;
  }).join('');
  const adj = s => `<td class="l">Adjustment · ${esc(T[s].name)}</td><td></td><td></td><td></td><td><b>${+G.adj[s] || 0}</b></td>
    <td class="l"><button data-adj="${s}" data-v="-10">−10</button> <button data-adj="${s}" data-v="-1">−1</button> <button data-adj="${s}" data-v="1">+1</button> <button data-adj="${s}" data-v="10">+10</button></td><td></td>`;
  document.body.insertAdjacentHTML('beforeend', `<div id="tableOv">
    <div class="ov-head"><h3>Scores &amp; game menu (host view)</h3><button id="ovClose">✕ Close (S)</button></div>
    <table class="scores"><thead><tr><th class="l">Round</th><th class="l">Question</th><th>Pts</th><th>Revealed</th><th>Bank</th><th class="l">Went to</th><th></th></tr></thead>
    <tbody>${body}<tr>${adj('l')}</tr><tr>${adj('r')}</tr>
    <tr class="tot"><td class="l">TOTAL</td><td class="l">${esc(T.l.name)} ${sc.l} · ${esc(T.r.name)} ${sc.r}</td><td></td><td></td><td></td><td class="l">Fast Money: ${fmTotal()}</td><td><button data-resetfm="1">Reset Fast Money</button></td></tr></tbody></table>
    <div class="ov-actions"><button class="ov-btn" id="ovSheet">📄 Printable host answer sheet</button><button class="ov-btn danger" id="ovNew">Start a new game (clears everything)</button></div></div>`);
  $('#tableOv').addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.id === 'ovClose') return toggleTable();
    if (b.id === 'ovSheet') return openSheet();
    if (b.id === 'ovNew') { if (confirm('Start a new game? This clears all revealed answers, strikes, scores and Fast Money.')) { G = blank(); save(); stopTimer(); S.ft.left = null; toggleTable(); buildStages(); go(0, true); } return; }
    if (b.dataset.reset != null) delete G.r[b.dataset.reset];
    if (b.dataset.adj) G.adj[b.dataset.adj] = (+G.adj[b.dataset.adj] || 0) + (+b.dataset.v);
    if (b.dataset.resetfm) { G.fm = blank().fm; stopTimer(); S.ft.left = null; }
    save(); buildStages(); render(false); toggleTable(); toggleTable();
  });
}
function toggleHelp() {
  if ($('#helpOv')) { $('#helpOv').remove(); return; }
  $('#tableOv')?.remove();
  const k = (keys, what) => `<div>${keys.split(' ').map(x => `<kbd>${x}</kbd>`).join(' ')}</div><div>${what}</div>`;
  document.body.insertAdjacentHTML('beforeend', `<div id="helpOv"><div class="ov-head"><h3>Host keys</h3><button id="hClose">✕ Close (?)</button></div>
    <div class="keys">
      <h4>Moving through the show</h4>
      ${k('→ Space', 'Next screen')}${k('←', 'Back')}${k('Home End', 'First / last screen')}
      <h4>On the board</h4>
      ${k('1 … 8', 'Reveal that answer (or click the tile). Before the bank is given, it adds to the BANK.')}
      ${k('Shift+1…8', 'Hide an answer again (oops)')}
      ${k('X', 'Strike! (big X + buzzer; 3 strikes = steal)')}${k('Shift+X', 'Remove a strike')}
      ${k('Z', 'Buzzer + one X without counting a strike (face-off miss / failed steal)')}
      ${k('Q', 'Give the bank to the LEFT team (press again to undo)')}${k('P', 'Give the bank to the RIGHT team')}
      ${k('R', 'Reveal the rest of the board (no points; after the bank is given)')}
      <h4>Fast Money</h4>
      ${k('T', 'Start / pause the timer')}${k('E', 'Type the current player\'s next answer (or click a row)')}
      ${k('Enter', 'Reveal the next answer, then its points (or click a row)')}
      ${k('N', 'Switch to the other player (hides player 1\'s answers)')}${k('H', 'Hide / show player 1\'s answers')}
      <h4>Other</h4>
      ${k('S', 'Scores & game menu: fix points, reset a round, new game')}${k('M', 'Mute')}${k('F', 'Fullscreen')}${k('?', 'This help')}
    </div></div>`);
  $('#hClose').onclick = toggleHelp;
}
const openSheet = () => window.open('cheat.html', '_blank');
function toggleMute() {
  S.muted = !S.muted; $('#bSound').textContent = S.muted ? '🔇' : '🔊';
  try { localStorage.setItem('feud-muted', S.muted ? '1' : '0'); } catch (e) {}
}
const toggleFull = () => document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen?.();
function updateControls() {
  const sel = $('#stageSel');
  sel.innerHTML = S.stages.map((st, i) => `<option value="${i}">${i + 1}. ${esc(label(st))}</option>`).join('');
  sel.value = S.idx;
}

// ---------------------------------------------------------------- input
$('#bSound').textContent = S.muted ? '🔇' : '🔊';
const btn = (id, fn) => $(id).addEventListener('click', e => { Sound.unlock(); e.currentTarget.blur(); if (S.data) fn(); });
btn('#bPrev', prev); btn('#bNext', next); btn('#bTable', toggleTable); btn('#bSound', toggleMute); btn('#bFull', toggleFull);
btn('#bStrike', () => strike(false)); btn('#bAwardL', () => award('l')); btn('#bAwardR', () => award('r'));
btn('#bSheet', openSheet); btn('#bHelp', toggleHelp);
$('#stageSel').addEventListener('change', e => { go(+e.target.value, false); e.target.blur(); });
app.addEventListener('click', e => {
  Sound.unlock();
  const t = e.target.closest('.tile[data-i]'); if (t) return reveal(+t.dataset.i, e.shiftKey);
  const row = e.target.closest('.fm-row'); if (row) return fmClick(row, e.shiftKey);
});
addEventListener('keydown', e => {
  if ($('#fmDlg') || ['INPUT', 'SELECT', 'TEXTAREA'].includes(e.target.tagName) || e.ctrlKey || e.altKey || e.metaKey) return;
  Sound.unlock();
  if (!S.data) return;
  const k = e.key, low = k.toLowerCase(), ov = $('#tableOv') || $('#helpOv'), st = cur();
  const dm = /^(Digit|Numpad)([1-8])$/.exec(e.code);
  if (k === 'Escape') { $('#tableOv')?.remove(); $('#helpOv')?.remove(); return; }
  if (low === 's') return toggleTable();
  if (k === '?' || k === '/') return toggleHelp();
  if (low === 'm') return toggleMute();
  if (low === 'f') return toggleFull();
  if (ov) return;
  if (k === 'Enter' && st?.t === 'fast') { e.preventDefault(); return fmRevealNext(); }
  if (['ArrowRight', ' ', 'PageDown', 'Enter'].includes(k)) { e.preventDefault(); return next(); }
  if (['ArrowLeft', 'PageUp'].includes(k)) { e.preventDefault(); return prev(); }
  if (k === 'Home') return go(0, false);
  if (k === 'End') return go(S.stages.length - 1, false);
  if (dm) return reveal(+dm[2] - 1, e.shiftKey);
  if (low === 'x') return strike(e.shiftKey);
  if (low === 'z') return loneX();
  if (low === 'q') return award('l');
  if (low === 'p') return award('r');
  if (low === 'r') return revealRest();
  if (low === 't') return timerToggle();
  if (low === 'n') return switchPlayer();
  if (low === 'h') return toggleHide();
  if (low === 'e' && st?.t === 'fast') { e.preventDefault(); const i = fmFirstEmpty(G.fm.cur); if (i >= 0) fmDialog(G.fm.cur, i); }
});
let rz;
addEventListener('resize', () => { clearTimeout(rz); rz = setTimeout(() => { if (S.data && performance.now() > S.busyUntil) render(false); else bulbsAll(); }, 250); });

// ---------------------------------------------------------------- live data from Excel
function setStatus(d, offline) {
  const el = $('#status');
  if (offline) { el.className = 'bad'; el.textContent = '⚠ Server not running. Start server.py'; }
  else if (!d.ok) { el.className = 'bad'; el.textContent = '⚠ ' + d.error; }
  else if (d.warnings?.length) { el.className = 'warn'; el.textContent = '⚠ ' + d.warnings.join(' · '); }
  else { el.className = 'ok'; el.textContent = `● ${d.file} · ${d.modified}`; }
}
// Live from the Excel server (server.py) when it's running; otherwise (e.g. on GitHub Pages) the saved data.json.
let useSnapshot = false;
async function getData() {
  if (!useSnapshot) {
    try {
      const r = await fetch('/api/data?_=' + Date.now(), { cache: 'no-store' });
      if (r.ok && /json/.test(r.headers.get('content-type') || '')) return await r.json();
    } catch (e) {}
  }
  const r = await fetch('data.json?_=' + Date.now(), { cache: 'no-store' });
  if (!r.ok) throw new Error('no data');
  const d = await r.json(); useSnapshot = true;
  d.modified = 'saved copy (data.json)';
  return d;
}
async function poll() {
  try {
    const d = await getData();
    setStatus(d);
    if (!d.ok) return;
    const h = JSON.stringify({ ...d, modified: 0 });
    if (h === S.hash) return;
    if (S.data && (performance.now() < S.busyUntil || $('#fmDlg'))) return; // don't interrupt; pick it up next poll
    const first = !S.data;
    S.hash = h; S.data = d; buildStages();
    if (first) {
      if (/clean/.test(location.hash)) document.body.classList.add('clean');
      const m = location.hash.match(/stage=(\d+)/);
      const start = m ? +m[1] - 1 : +G.idx || 0;
      go(start, start === 0);
    } else render(false);
  } catch (e) { setStatus(null, true); }
}
poll(); setInterval(poll, 1000);
})();
