/* The Number Is Right — host controller.
   Owns the game (settings, rounds, players, guesses), saves it in this browser, runs the lobby that phones
   join with the game code, and feeds the TV screen (show.js). */
(() => {
'use strict';
const { esc, same, uid, parseValue, fmtU, isTime, isPeso, unitHint, shrinkImage, db, ls, isLocal } = NIR;
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const OPEN = ['intro', 'claim', 'countdown', 'scIntro'];
const KINDS = { normal: 'Normal', bluff: 'Bluff', showcase: 'Showcase finale', tiebreaker: 'Tiebreaker' };

// ---------------------------------------------------------------- state
const DEFAULTS = () => ({
  title: 'THE NUMBER IS RIGHT', subtitle: 'CENTER OF STAT PRESENTS', mode: 'turns', countdown: 15, finalists: 2,
  points: { win: 1, exact: 1, bluff: 1, showcase: 3 }, poolPer: 20, lateJoin: true, outro: 'GG, barkada!',
});
const newGame = (keep) => ({
  v: 1, code: NIR.newCode(), created: Date.now(), stage: 0,
  settings: keep ? keep.settings : DEFAULTS(),
  rounds: keep ? keep.rounds.filter(r => r.owner === 'host') : [],
  players: [], guesses: {},
});
const blankRound = (kind = 'normal', owner = 'host') => ({
  id: uid(), kind, owner, question: '', about: '', answer: '', unit: kind === 'showcase' || kind === 'tiebreaker' ? '₱' : '',
  claimed: '', breakdown: '', image: '', category: '', note: '', ready: owner === 'host', skip: false,
});
let G = null;
const conns = new Map();      // connection id -> pid
const pidConn = new Map();    // pid -> connection id
const seen = new Map();       // pid -> last message time
let link = null, netText = 'Starting…', netOk = false, qrCache = { key: '', svg: '' };

const started = () => Show.index() > 0;
const online = pid => pidConn.has(pid) && Date.now() - (seen.get(pid) || 0) < 15000;
const playerBy = pid => G.players.find(p => p.pid === pid);
const roundBy = id => G.rounds.find(r => r.id === id);
const ownerName = R => R.owner === 'host' ? '' : playerBy(R.owner)?.name || '';

// ---------------------------------------------------------------- data for the TV
function joinUrl() {
  const u = new URL('play.html', location.href);
  u.search = '?code=' + G.code + (isLocal() ? '&local=1' : '');
  return u.href;
}
function qrSvg(url) {
  if (qrCache.key === url) return qrCache.svg;
  let svg = '';
  try { const q = qrcode(0, 'M'); q.addData(url); q.make(); svg = q.createSvgTag({ cellSize: 4, margin: 2, scalable: true }); } catch (e) {}
  qrCache = { key: url, svg };
  return svg;
}
function liveRounds() {  // rounds that are in the show, in order
  return G.rounds.filter(R => !R.skip && (R.owner === 'host' || playerBy(R.owner)) && (R.question || R.owner !== 'host' || R.kind === 'showcase'));
}
function buildData() {
  const s = G.settings;
  const rounds = liveRounds().map(R => {
    const owner = R.owner !== 'host' ? playerBy(R.owner) : null;
    const about = owner ? owner.name : R.kind === 'showcase' || R.kind === 'tiebreaker' ? (R.about || 'The Barkada') : (R.about || '');
    const pending = !!owner && !R.ready;
    const unit = R.unit || '';
    const breakdown = R.kind === 'showcase' ? String(R.breakdown || '').split(/\n|;/).map(l => l.trim()).filter(Boolean).map(l => {
      const m = l.match(/^(.*?)[:=]\s*([^:=]+)$/); return m ? { label: m[1].trim() || 'Item', value: parseValue(unit, m[2]) } : { label: l, value: null };
    }) : [];
    let answer = parseValue(unit, R.answer);
    if (R.kind === 'showcase' && answer == null && breakdown.length && breakdown.every(b => b.value != null)) answer = breakdown.reduce((a, b) => a + b.value, 0);
    const claimed = R.kind === 'bluff' ? parseValue(unit, R.claimed) : null;
    return {
      key: R.id, kind: pending ? 'normal' : R.kind, about, unit, pending, has_col: true,
      question: pending ? `${about}'s round is coming up…` : (R.question || 'Mystery number'),
      answer: pending ? null : answer, claimed: pending ? null : claimed,
      truth: R.kind === 'bluff' && claimed != null && answer != null ? (Math.abs(claimed - answer) < 1e-9 ? 'real' : 'fake') : null,
      breakdown, image: pending ? '' : R.image || '', category: pending ? '' : R.category || '', note: pending ? '' : R.note || '',
    };
  });
  const players = G.players.map((p, i) => {
    const guess = {}, bet = {};
    rounds.forEach(r => { const g = G.guesses[r.key]?.[p.pid]; if (!g) return; if (g.value != null) guess[r.key] = g.value; if (g.bet) bet[r.key] = g.bet; });
    return { no: i + 1, pid: p.pid, name: p.name, online: online(p.pid) || !!p.manual, guess, bet };
  });
  const url = joinUrl();
  return {
    ok: true, title: s.title || 'THE NUMBER IS RIGHT', subtitle: s.subtitle || '', countdown: +s.countdown || 10, finalists: +s.finalists || 2,
    points: { win: +s.points.win || 0, exact: +s.points.exact || 0, bluff: +s.points.bluff || 0, showcase: +s.points.showcase || 0 },
    pool: (+s.poolPer || 0) * players.length, outro: s.outro, rounds, players,
    join: { code: G.code, url: url.replace(/^https?:\/\//, '').replace(/\?.*$/, ''), qr: qrSvg(url) },
  };
}

// ---------------------------------------------------------------- change pipeline
let saveT, sendT;
function changed(opts = {}) {
  Show.update(buildData());
  clearTimeout(saveT); saveT = setTimeout(save, 300);
  clearTimeout(sendT); sendT = setTimeout(broadcast, 60);
  if (opts.panel !== false) panelRefresh();
}
function save() { db.set('game', G).catch(e => toast('Could not save in this browser: ' + e.message, true)); }

// ---------------------------------------------------------------- what each phone sees
function roundPill(st) {
  const r = st.r;
  return r.kind === 'tiebreaker' ? 'TIEBREAKER' : r.kind === 'showcase' ? 'SHOWCASE FINALE' : `ROUND ${st.k + 1} OF ${Show.scoring().filter(x => x.kind !== 'showcase').length}`;
}
function introIndex(id) { return Show.stages().findIndex(st => st.r && st.r.key === id && (st.t === 'intro' || st.t === 'scIntro')); }
function roundEditable(R) { const i = introIndex(R.id); return i < 0 || Show.index() <= i; }
function stateFor(p) {
  const d = Show.data(), st = Show.stage(), no = d.players.findIndex(x => x.pid === p.pid) + 1;
  const s = { t: 'state', title: d.title, code: G.code, mode: G.settings.mode, countdown: d.countdown, me: { pid: p.pid, name: p.name }, phase: 'lobby' };
  const k = Show.progressK();
  if (k > 0 && no) {
    const end = ['podium', 'final', 'thanks'].includes(st.t), rows = Show.standings(k, end), row = rows.find(r => r.p.no === no);
    if (row) Object.assign(s.me, { points: row.total, rank: row.rank, of: rows.length });
  }
  const R = G.rounds.find(r => r.owner === p.pid);
  if (R) s.myRound = { id: R.id, kind: R.kind, question: R.question, answer: R.answer, unit: R.unit, claimed: R.claimed, note: R.note,
    hasImage: !!R.image, ready: R.ready, editable: roundEditable(R), skip: R.skip };
  if (!st) return s;
  if (st.t === 'title') return s;
  if (st.r) {
    const r = st.r, el = Show.eligible(r), g = G.guesses[r.key]?.[p.pid];
    const phase = OPEN.includes(st.t) ? (r.pending ? 'waiting' : 'open') : ['reveal', 'scReveal'].includes(st.t) ? 'locked' : 'revealed';
    s.phase = 'round';
    s.round = {
      id: r.key, kind: r.kind, pill: roundPill(st), question: r.question, about: r.about, unit: r.unit, phase,
      claimed: r.kind === 'bluff' && st.t !== 'intro' ? r.claimed : null, eligible: !!no && el.has(no),
      subject: (r.kind === 'normal' || r.kind === 'bluff') && same(r.about, p.name), mine: roundBy(r.key)?.owner === p.pid,
      my: g ? { raw: g.raw, value: g.value, bet: g.bet || null } : null,
    };
    if (phase === 'revealed') {
      const x = Show.result(r).rows.find(y => y.p.no === no);
      s.round.answer = r.answer; s.round.truth = r.truth;
      if (x && !x.subject) s.round.res = { win: x.win, exact: x.exact, bust: x.bust, miss: x.miss, pts: x.pts, betOk: x.betOk, diff: x.diff, guess: x.guess };
    }
    return s;
  }
  s.phase = st.t === 'tie' ? 'tie' : st.t === 'podium' ? 'podium' : 'end';
  return s;
}
const send = (pid, msg) => { const c = pidConn.get(pid); if (c != null && link) link.send(c, msg); };
function broadcast() { if (Show.data()) G.players.forEach(p => { if (pidConn.has(p.pid)) send(p.pid, stateFor(p)); }); }

// ---------------------------------------------------------------- lobby networking
function startLink() {
  link && link.close();
  conns.clear(); pidConn.clear();
  link = NIR.hostLink(G.code, {
    onStatus: (t, ok) => { netText = t; netOk = ok; const el = $('#netStatus'); if (el) { el.textContent = t; el.className = ok ? 'ok' : 'bad'; } setStatusPill(); },
    onConnect: () => {},
    onClose: id => { const pid = conns.get(id); conns.delete(id); if (pid && pidConn.get(pid) === id) { pidConn.delete(pid); changed(); } },
    onData: (id, m) => { try { handle(id, m); } catch (e) { console.error(e); } },
  });
}
function bind(id, p) {
  const old = pidConn.get(p.pid);
  if (old != null && old !== id) conns.delete(old);
  conns.set(id, p.pid); pidConn.set(p.pid, id); seen.set(p.pid, Date.now());
}
const reply = (id, msg) => link.send(id, msg);
function hello(id, m) {
  const name = String(m.name || '').replace(/\s+/g, ' ').trim().slice(0, 20);
  if (!name) return reply(id, { t: 'reject', reason: 'Type your name first.' });
  let p = m.pid && playerBy(m.pid);
  if (!p) {
    const twin = G.players.find(x => same(x.name, name));
    if (twin) {
      // phones ping every 4 s, so a phone quiet for 9 s is gone (WebRTC itself can take ~30 s to notice)
      const alive = pidConn.has(twin.pid) && Date.now() - (seen.get(twin.pid) || 0) < 9000;
      if (alive && pidConn.get(twin.pid) !== id && !twin.manual) return reply(id, { t: 'reject', reason: `“${name}” is already connected. If that's you on a new phone, wait 10 seconds and join again. Otherwise add an initial, like “${name} B”.` });
      p = twin;  // same name, that player is offline: it's them on a new phone / cleared browser
      p.manual = false;
    }
  }
  if (!p) {
    if (started() && !G.settings.lateJoin) return reply(id, { t: 'reject', reason: 'The game already started. Ask the host to let you in.' });
    if (G.players.length >= 60) return reply(id, { t: 'reject', reason: 'The game is full.' });
    p = { pid: m.pid || uid(), name, joinedAt: Date.now() };
    G.players.push(p);
    if (G.settings.mode === 'turns') addPlayerRound(p);
    toast(`${name} joined`);
  }
  bind(id, p);
  reply(id, { t: 'welcome', pid: p.pid, name: p.name });
  changed();
  send(p.pid, stateFor(p));
}
function addPlayerRound(p) {
  if (G.rounds.some(r => r.owner === p.pid)) return;
  const R = blankRound('normal', p.pid), at = G.rounds.findIndex(r => r.kind === 'showcase' || r.kind === 'tiebreaker');
  at < 0 ? G.rounds.push(R) : G.rounds.splice(at, 0, R);
}
function handle(id, m) {
  if (!m || typeof m !== 'object') return;
  if (m.t === 'hello') return hello(id, m);
  const pid = conns.get(id), p = pid && playerBy(pid);
  if (!p) { if (m.t === 'ping' && m.name) return hello(id, m); return reply(id, { t: 'who' }); }
  const wasOnline = online(pid);
  seen.set(pid, Date.now());
  if (m.t === 'ping') { reply(id, { t: 'pong' }); if (!wasOnline) changed(); return; }
  if (m.t === 'guess') return phoneGuess(p, m);
  if (m.t === 'myRound') return phoneRound(p, m);
}
function phoneGuess(p, m) {
  const st = Show.stage(), r = st && st.r;
  const no = Show.data().players.findIndex(x => x.pid === p.pid) + 1;
  const fail = msg => send(p.pid, { t: 'err', msg });
  if (!r || r.key !== m.id || !OPEN.includes(st.t) || r.pending) return fail('Too late — guessing for that round is closed.');
  if (!Show.eligible(r).has(no)) return fail('You are not playing this round.');
  const g = { ...(G.guesses[r.key]?.[p.pid] || {}) };
  if (m.value !== undefined) {
    const v = parseValue(r.unit, m.value);
    if (v == null) return fail(`That doesn't look like ${unitHint(r.unit)}.`);
    g.value = v; g.raw = String(m.value).trim();
  }
  if (m.bet !== undefined && r.kind === 'bluff') g.bet = m.bet === 'real' || m.bet === 'fake' ? m.bet : null;
  g.by = 'phone'; g.at = Date.now();
  (G.guesses[r.key] ||= {})[p.pid] = g;
  changed();
}
function phoneRound(p, m) {
  let R = G.rounds.find(r => r.owner === p.pid);
  const fail = msg => send(p.pid, { t: 'err', msg });
  if (!R) { if (G.settings.mode !== 'turns') return fail('The host is running this game, so no rounds from phones.'); addPlayerRound(p); R = G.rounds.find(r => r.owner === p.pid); }
  if (!roundEditable(R)) return fail('Your round was already played.');
  const d = m.round || {};
  R.kind = d.kind === 'bluff' ? 'bluff' : 'normal';
  R.question = String(d.question || '').trim().slice(0, 200);
  R.unit = String(d.unit || '').trim().slice(0, 20);
  R.answer = String(d.answer ?? '').trim().slice(0, 30);
  R.claimed = String(d.claimed ?? '').trim().slice(0, 30);
  R.note = String(d.note || '').trim().slice(0, 140);
  if (typeof d.image === 'string' && (d.image === '' || d.image.startsWith('data:image/'))) R.image = d.image.slice(0, 3e6);
  const err = roundProblem(R);
  R.ready = !err;
  if (err) fail(err); else send(p.pid, { t: 'ok', msg: 'Locked in! 🔒' });
  changed();
}
function roundProblem(R) {
  if (!R.question) return 'Add a question.';
  if (parseValue(R.unit, R.answer) == null) return `Your secret number should be ${unitHint(R.unit)}.`;
  if (R.kind === 'bluff' && parseValue(R.unit, R.claimed) == null) return 'Add the number you will show for the bluff.';
  return '';
}
// mark players offline when their phone goes quiet
let lastOnline = '';
setInterval(() => {
  if (!G) return;
  const now = G.players.map(p => online(p.pid) ? 1 : 0).join('');
  if (now !== lastOnline) { lastOnline = now; changed(); }
}, 3000);

// ---------------------------------------------------------------- host panel
let tab = 'setup', panelDirty = false, follow = true, pickRound = null, showAns = false;
const panel = () => $('#panel');
function togglePanel(open) {
  const el = panel(), on = open ?? !el.classList.contains('open');
  el.classList.toggle('open', on); document.body.classList.toggle('panel-open', on);
  if (on) panelRefresh(true);
  setTimeout(() => Show.render(), 280);
}
function panelRefresh(force) {
  const el = panel(); if (!el || !el.classList.contains('open')) return;
  const a = document.activeElement;
  if (!force && a && el.contains(a) && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)) { panelDirty = true; return; }
  panelDirty = false;
  const body = $('#pbody'), top = body.scrollTop;
  $$('.tabs button', el).forEach(b => b.classList.toggle('on', b.dataset.tab === tab));
  body.innerHTML = tab === 'setup' ? setupHTML() : tab === 'players' ? playersHTML() : guessesHTML();
  body.scrollTop = top;
  $('#netStatus').textContent = netText; $('#netStatus').className = netOk ? 'ok' : 'bad';
}

// ----- setup tab
const num = (f, v, min = 0, max = 999) => `<input type="number" min="${min}" max="${max}" data-s="${f}" value="${esc(v)}">`;
function setupHTML() {
  const s = G.settings, hasSC = G.rounds.some(r => r.kind === 'showcase'), hasTB = G.rounds.some(r => r.kind === 'tiebreaker');
  const names = G.players.map(p => `<option value="${esc(p.name)}">`).join('');
  return `
  <section class="ps">
    <h4>Game</h4>
    <label class="f">Title<input data-s="title" value="${esc(s.title)}"></label>
    <label class="f">Subtitle<input data-s="subtitle" value="${esc(s.subtitle)}"></label>
    <div class="f">Who makes the rounds?
      <label class="radio"><input type="radio" name="mode" value="turns" ${s.mode === 'turns' ? 'checked' : ''}>
        <span><b>Turn by turn</b> · every barkada member makes one round about themselves on their phone (question, secret number, picture). You can add your own rounds too.</span></label>
      <label class="radio"><input type="radio" name="mode" value="gm" ${s.mode === 'gm' ? 'checked' : ''}>
        <span><b>Game master</b> · you write every round here. Phones are only for guessing.</span></label>
    </div>
    <div class="grid3">
      <label class="f">Countdown (s)${num('countdown', s.countdown, 3, 120)}</label>
      <label class="f">Showcase finalists${num('finalists', s.finalists, 1, 10)}</label>
      <label class="f">Prize pool / player (₱)${num('poolPer', s.poolPer, 0, 100000)}</label>
    </div>
    <div class="grid4">
      <label class="f">Win pts${num('points.win', s.points.win)}</label>
      <label class="f">Exact bonus${num('points.exact', s.points.exact)}</label>
      <label class="f">Bluff call${num('points.bluff', s.points.bluff)}</label>
      <label class="f">Showcase${num('points.showcase', s.points.showcase)}</label>
    </div>
    <label class="chk"><input type="checkbox" data-s="lateJoin" ${s.lateJoin ? 'checked' : ''}> Let people join after the game has started</label>
    <label class="f">Closing line<input data-s="outro" value="${esc(s.outro)}"></label>
  </section>
  <section class="ps">
    <h4>Rounds <small>${liveRounds().length} in the show</small></h4>
    ${s.mode === 'turns' ? '<p class="tip">📱 A round appears here for each person who joins. They fill it in on their phone, or you can fill it in for them. Their secret numbers are hidden unless you press 👁.</p>' : ''}
    <datalist id="dlNames">${names}<option value="The Barkada"></datalist>
    <datalist id="dlUnits"><option value="₱"><option value="time"><option value="photos"><option value="pairs"><option value="unread"><option value="times"><option value="orders"><option value="steps"></datalist>
    <div id="rounds">${G.rounds.map((R, i) => roundCard(R, i)).join('') || '<p class="tip">No rounds yet. Add one below, or load the sample rounds.</p>'}</div>
    <div class="btns">
      <button data-add="normal">+ Round</button><button data-add="bluff">+ Bluff round</button>
      <button data-add="showcase" ${hasSC ? 'disabled' : ''}>+ Showcase finale</button><button data-add="tiebreaker" ${hasTB ? 'disabled' : ''}>+ Tiebreaker</button>
    </div>
    <div class="btns sub"><button data-act="samples">Load sample rounds</button><button data-act="showAns">${showAns ? '🙈 Hide' : '👁 Show'} all secret numbers</button></div>
  </section>
  <section class="ps">
    <h4>Game file</h4>
    <p class="tip">Prepare rounds before the night: export the game file, then import it on the party laptop. Importing replaces settings and your own rounds; players and guesses stay.</p>
    <div class="btns"><button data-act="export">⬇ Export game file</button><label class="btn">⬆ Import game file<input type="file" accept=".json,application/json" data-act="import" hidden></label></div>
    <div class="btns sub"><button data-act="newgame" class="danger">Start a fresh game (new code)</button></div>
  </section>`;
}
function roundCard(R, i) {
  const own = R.owner !== 'host', name = ownerName(R), problem = (own || R.kind !== 'showcase') ? roundProblem(R) : '';
  const hide = own && !showAns && !R._peek;
  const status = R.skip ? '<span class="st skip">skipped</span>' : own ? (R.ready ? '<span class="st ok">✓ locked in</span>' : '<span class="st wait">⏳ waiting</span>')
    : problem && R.kind !== 'showcase' ? `<span class="st wait">${esc(problem)}</span>` : '';
  const pic = R.image ? (/^data:/.test(R.image) ? `<img src="${R.image}" alt="">` : `<span class="emo">${esc(R.image)}</span>`) : '<span class="emo dim">🖼️</span>';
  return `
  <div class="rc ${R.skip ? 'skipped' : ''} ${own ? 'own' : ''}" data-id="${R.id}">
    <div class="rc-h"><b>${i + 1}</b>
      <select data-f="kind">${Object.entries(KINDS).filter(([k]) => !own || k === 'normal' || k === 'bluff').map(([k, v]) => `<option value="${k}" ${R.kind === k ? 'selected' : ''}>${v}</option>`).join('')}</select>
      ${own ? `<span class="owner">📱 ${esc(name)}</span>` : ''}${status}<span class="sp"></span>
      <button data-a="up" title="Move up">↑</button><button data-a="down" title="Move down">↓</button>
      <button data-a="skip" title="Leave out of the show">${R.skip ? 'Use' : 'Skip'}</button><button data-a="del" title="Delete">🗑</button>
    </div>
    <label class="f">Question<input data-f="question" value="${esc(R.question)}" placeholder="${R.kind === 'showcase' ? 'How much did our Baguio trip cost per head?' : 'How many photos are in Paolo’s camera roll?'}"></label>
    <div class="grid3">
      ${own ? `<label class="f">About<input value="${esc(name)}" disabled></label>` : `<label class="f">About (they sit out)<input data-f="about" list="dlNames" value="${esc(R.about)}" placeholder="${R.kind === 'showcase' || R.kind === 'tiebreaker' ? 'The Barkada' : 'nobody'}"></label>`}
      <label class="f">${R.kind === 'showcase' ? 'Total (blank = add up)' : 'Secret answer'}<span class="pw"><input data-f="answer" type="${hide ? 'password' : 'text'}" value="${esc(R.answer)}" placeholder="${esc(unitHint(R.unit))}">${own ? `<button data-a="peek" title="Show/hide">👁</button>` : ''}</span></label>
      <label class="f">Unit<input data-f="unit" list="dlUnits" value="${esc(R.unit)}" placeholder="₱ / time / photos"></label>
    </div>
    ${R.kind === 'bluff' ? `<label class="f">Number shown for the bluff (same as the answer = it was REAL)<input data-f="claimed" type="${hide ? 'password' : 'text'}" value="${esc(R.claimed)}"></label>` : ''}
    ${R.kind === 'showcase' ? `<label class="f">Breakdown, one per line (label: amount)<textarea data-f="breakdown" rows="4" placeholder="Airbnb split: 3200&#10;Food run: 1850">${esc(R.breakdown)}</textarea></label>` : ''}
    <div class="grid-pic">
      <div class="pic">${pic}</div>
      <div>
        <div class="btns tight"><label class="btn">Upload picture<input type="file" accept="image/*" data-a="pic" hidden></label>${R.image ? '<button data-a="nopic">Remove</button>' : ''}</div>
        <label class="f">…or an emoji<input data-f="image" value="${/^data:/.test(R.image) ? '' : esc(R.image)}" placeholder="📸" maxlength="8"></label>
      </div>
    </div>
    <div class="grid2">
      <label class="f">Label (optional)<input data-f="category" value="${esc(R.category)}" placeholder="PRICE THEIR STUFF"></label>
      <label class="f">Note (optional)<input data-f="note" value="${esc(R.note)}" placeholder="Receipt or it didn't happen"></label>
    </div>
  </div>`;
}

// ----- players tab
function playersHTML() {
  const url = joinUrl(), turns = G.settings.mode === 'turns';
  return `
  <section class="ps">
    <h4>Join</h4>
    <div class="joinbox">
      <div class="qr">${qrSvg(url)}</div>
      <div><div class="code">${G.code}</div><div class="url">${esc(url)}</div>
        <div class="btns tight"><button data-act="copy">Copy link</button><a class="btn" href="${esc(url)}" target="_blank" rel="noopener">Open a test phone ↗</a></div></div>
    </div>
    <p id="netStatus2" class="${netOk ? 'ok' : 'bad'} net">${esc(netText)}</p>
  </section>
  <section class="ps">
    <h4>Players <small>${G.players.length} · ${G.players.filter(p => online(p.pid)).length} connected</small></h4>
    <div class="plist">${G.players.map((p, i) => {
      const R = G.rounds.find(r => r.owner === p.pid), on = online(p.pid);
      return `<div class="pl" data-pid="${p.pid}">
        <span class="dot ${on ? 'on' : p.manual ? 'man' : ''}" title="${on ? 'Connected' : p.manual ? 'Added by host' : 'Not connected'}"></span>
        <input data-p="name" value="${esc(p.name)}">
        <span class="pmeta">${on ? 'connected' : p.manual ? 'no phone' : 'offline'}${turns && R ? ` · round ${R.ready ? '✓' : '⏳'}` : ''}</span>
        <button data-p="del" title="Remove">✕</button></div>`; }).join('') || '<p class="tip">Nobody yet. Show the code on the TV and have everyone open the link.</p>'}
    </div>
    <div class="addp"><input id="newName" placeholder="Add someone without a phone"><button data-act="addp">Add</button></div>
    <p class="tip">Someone got disconnected? They can reopen the link and type the same name to get their spot back. Or type their guesses for them in the <b>Guesses</b> tab.</p>
  </section>
  <section class="ps"><div class="btns"><button class="go" data-act="start">${started() ? 'Back to the show ▶' : 'Start the show ▶'}</button></div></section>`;
}

// ----- guesses tab (manual entry)
function guessRound() {
  const rs = Show.data().rounds.filter(r => !r.pending);
  const st = Show.stage();
  if (follow && st && st.r && !st.r.pending) return st.r;
  return rs.find(r => r.key === pickRound) || (st && st.r && !st.r.pending ? st.r : rs[0]) || null;
}
function guessesHTML() {
  const d = Show.data(), rs = d.rounds.filter(r => !r.pending), r = guessRound(), st = Show.stage();
  if (!r) return '<section class="ps"><p class="tip">No rounds ready yet.</p></section>';
  const open = st && st.r && st.r.key === r.key && OPEN.includes(st.t);
  const el = Show.eligible(r), bluff = r.kind === 'bluff';
  const rows = d.players.map(p => {
    const P = playerBy(p.pid), g = G.guesses[r.key]?.[p.pid], on = online(p.pid);
    if (!el.has(p.no)) return (r.kind === 'normal' || r.kind === 'bluff') ? `<div class="gr sub"><span class="dot ${on ? 'on' : ''}"></span><b>${esc(p.name)}</b><span class="pmeta">🤫 it's about them</span></div>` : '';
    return `<div class="gr" data-pid="${p.pid}">
      <span class="dot ${on ? 'on' : P.manual ? 'man' : ''}"></span><b>${esc(p.name)}</b>
      <input data-g="value" value="${esc(g?.raw ?? '')}" placeholder="${esc(unitHint(r.unit))}" inputmode="${isTime(r.unit) ? 'text' : 'decimal'}">
      ${bluff ? `<span class="seg"><button data-bet="real" class="${g?.bet === 'real' ? 'on' : ''}">Real</button><button data-bet="fake" class="${g?.bet === 'fake' ? 'on' : ''}">Fake</button></span>` : ''}
      <span class="gsrc">${g ? (g.by === 'host' ? '✍️' : '📱') : ''}</span>
      ${g ? '<button data-g="clear" title="Clear">✕</button>' : '<span class="sp0"></span>'}
    </div>`;
  }).join('');
  const missing = d.players.filter(p => el.has(p.no) && (p.guess[r.key] == null || (bluff && p.bet[r.key] == null))).map(p => p.name);
  return `
  <section class="ps">
    <h4>Enter or fix guesses</h4>
    <div class="grid2">
      <label class="f">Round<select id="gRound">${rs.map((x, i) => `<option value="${x.key}" ${x.key === r.key ? 'selected' : ''}>${esc(x.kind === 'showcase' ? 'Showcase' : x.kind === 'tiebreaker' ? 'Tiebreaker' : 'Round ' + (i + 1))} · ${esc(x.question.slice(0, 50))}</option>`).join('')}</select></label>
      <label class="chk"><input type="checkbox" id="gFollow" ${follow ? 'checked' : ''}> Follow the TV</label>
    </div>
    <p class="tip">${open ? '🟢 Phones can send guesses for this round right now.' : '🔒 Phones are closed for this round. You can still type or fix guesses here; the screens update right away.'}
      Answer: <b>${showAns || roundBy(r.key)?.owner === 'host' ? esc(fmtU(r.unit, r.answer)) : '••••'}</b>${bluff ? ` · ${r.truth ? r.truth.toUpperCase() : ''}` : ''}</p>
    ${missing.length ? `<p class="tip warn">Waiting on: ${missing.map(esc).join(', ')}</p>` : '<p class="tip ok">Everyone is in ✔</p>'}
    <div class="glist">${rows}</div>
    <p class="tip">📱 = sent from their phone · ✍️ = typed by you. ${r.kind === 'showcase' ? 'Only the finalists bid.' : r.kind === 'tiebreaker' ? 'Only players tied for 1st play.' : ''}</p>
  </section>`;
}

// ----- panel events
function setPath(obj, path, v) { const k = path.split('.'); let o = obj; while (k.length > 1) o = o[k.shift()]; o[k[0]] = v; }
function bindPanel() {
  const el = panel(), body = $('#pbody');
  $$('.tabs button', el).forEach(b => b.onclick = () => { tab = b.dataset.tab; panelRefresh(true); });
  $('#pClose').onclick = () => togglePanel(false);
  el.addEventListener('focusout', () => setTimeout(() => { if (panelDirty && !el.contains(document.activeElement)) panelRefresh(); }, 50));
  body.addEventListener('input', e => {
    const t = e.target;
    if (t.dataset.s) {
      const v = t.type === 'checkbox' ? t.checked : t.type === 'number' ? (t.value === '' ? 0 : +t.value) : t.value;
      setPath(G.settings, t.dataset.s, v); changed({ panel: false });
    } else if (t.dataset.f && t.dataset.f !== 'kind') {
      const R = roundBy(t.closest('.rc').dataset.id); R[t.dataset.f] = t.value;
      if (R.owner !== 'host') R.ready = !roundProblem(R);
      panelDirty = true; changed({ panel: false });
    } else if (t.dataset.p === 'name') {
      const p = playerBy(t.closest('.pl').dataset.pid), v = t.value.trim().slice(0, 20);
      if (v && !G.players.some(x => x !== p && same(x.name, v))) { p.name = v; t.classList.remove('bad'); changed({ panel: false }); } else t.classList.add('bad');
    }
  });
  body.addEventListener('change', async e => {
    const t = e.target;
    if (t.name === 'mode') { G.settings.mode = t.value; if (t.value === 'turns') G.players.forEach(addPlayerRound); changed(); return; }
    if (t.dataset.f === 'kind') { const R = roundBy(t.closest('.rc').dataset.id); R.kind = t.value; if ((R.kind === 'showcase' || R.kind === 'tiebreaker') && !R.unit) R.unit = '₱'; changed(); panelRefresh(true); return; }
    if (t.dataset.a === 'pic' && t.files[0]) {
      const R = roundBy(t.closest('.rc').dataset.id);
      try { R.image = await shrinkImage(t.files[0]); changed(); panelRefresh(true); } catch (err) { toast(err.message, true); }
      return;
    }
    if (t.dataset.act === 'import' && t.files[0]) { importGame(t.files[0]); t.value = ''; return; }
    if (t.id === 'gRound') { pickRound = t.value; follow = false; panelRefresh(true); return; }
    if (t.id === 'gFollow') { follow = t.checked; panelRefresh(true); return; }
    if (t.dataset.g === 'value') {
      const r = guessRound(), pid = t.closest('.gr').dataset.pid, raw = t.value.trim();
      const g = { ...(G.guesses[r.key]?.[pid] || {}) };
      if (!raw) { delete g.value; delete g.raw; } else {
        const v = parseValue(r.unit, raw);
        if (v == null) { t.classList.add('bad'); toast(`“${raw}” isn't ${unitHint(r.unit)}`, true); return; }
        g.value = v; g.raw = raw;
      }
      t.classList.remove('bad'); g.by = 'host'; g.at = Date.now();
      (G.guesses[r.key] ||= {})[pid] = g;
      changed({ panel: false });
    }
  });
  body.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    const rc = b.closest('.rc'), R = rc && roundBy(rc.dataset.id);
    if (b.dataset.add) {
      const R2 = blankRound(b.dataset.add);
      if (b.dataset.add === 'showcase' || b.dataset.add === 'tiebreaker') G.rounds.push(R2);
      else { const at = G.rounds.findIndex(r => r.kind === 'showcase' || r.kind === 'tiebreaker'); at < 0 ? G.rounds.push(R2) : G.rounds.splice(at, 0, R2); }
      changed(); panelRefresh(true);
      setTimeout(() => { const c = $(`.rc[data-id="${R2.id}"]`); c && c.scrollIntoView({ block: 'center' }); c && $('input[data-f="question"]', c).focus(); }, 30);
      return;
    }
    if (R && b.dataset.a) {
      const i = G.rounds.indexOf(R);
      if (b.dataset.a === 'up' && i > 0) [G.rounds[i - 1], G.rounds[i]] = [G.rounds[i], G.rounds[i - 1]];
      else if (b.dataset.a === 'down' && i < G.rounds.length - 1) [G.rounds[i + 1], G.rounds[i]] = [G.rounds[i], G.rounds[i + 1]];
      else if (b.dataset.a === 'skip') R.skip = !R.skip;
      else if (b.dataset.a === 'peek') { R._peek = !R._peek; panelRefresh(true); return; }
      else if (b.dataset.a === 'nopic') R.image = '';
      else if (b.dataset.a === 'del') { if (!confirm(`Delete round ${i + 1}${R.question ? ` (“${R.question}”)` : ''}? Its guesses go too.`)) return; G.rounds.splice(i, 1); delete G.guesses[R.id]; }
      changed(); panelRefresh(true); return;
    }
    const act = b.dataset.act;
    if (act === 'samples') { if (G.rounds.some(r => r.owner === 'host' && r.question) && !confirm('Add the sample rounds after your current rounds?')) return; addSamples(); changed(); panelRefresh(true); }
    else if (act === 'showAns') { showAns = !showAns; panelRefresh(true); }
    else if (act === 'export') exportGame();
    else if (act === 'newgame') newGameFlow();
    else if (act === 'copy') navigator.clipboard.writeText(joinUrl()).then(() => toast('Link copied'), () => toast('Copy failed — select the link instead', true));
    else if (act === 'addp') {
      const inp = $('#newName'), v = inp.value.trim().slice(0, 20);
      if (!v) return;
      if (G.players.some(x => same(x.name, v))) return toast('That name is already in the game', true);
      const p = { pid: uid(), name: v, manual: true, joinedAt: Date.now() };
      G.players.push(p); if (G.settings.mode === 'turns') addPlayerRound(p);
      changed(); panelRefresh(true);
    }
    else if (act === 'start') { document.activeElement.blur(); togglePanel(false); if (!started()) Show.go(1, true); }
    else if (b.dataset.p === 'del') {
      const p = playerBy(b.closest('.pl').dataset.pid);
      if (!confirm(`Remove ${p.name} from the game? Their guesses${G.rounds.some(r => r.owner === p.pid) ? ' and their round' : ''} go too.`)) return;
      G.players = G.players.filter(x => x !== p);
      G.rounds = G.rounds.filter(r => r.owner !== p.pid);
      Object.values(G.guesses).forEach(m => delete m[p.pid]);
      const c = pidConn.get(p.pid); if (c != null) { link.send(c, { t: 'kicked' }); conns.delete(c); pidConn.delete(p.pid); }
      changed(); panelRefresh(true);
    }
    else if (b.dataset.bet) {
      const r = guessRound(), pid = b.closest('.gr').dataset.pid, g = { ...(G.guesses[r.key]?.[pid] || {}) };
      g.bet = g.bet === b.dataset.bet ? null : b.dataset.bet; g.by = 'host'; g.at = Date.now();
      (G.guesses[r.key] ||= {})[pid] = g; changed(); panelRefresh(true);
    }
    else if (b.dataset.g === 'clear') {
      const r = guessRound(), pid = b.closest('.gr').dataset.pid;
      if (G.guesses[r.key]) delete G.guesses[r.key][pid];
      changed(); panelRefresh(true);
    }
  });
  $('#newName') && $('#newName').addEventListener('keydown', e => { if (e.key === 'Enter') $('[data-act="addp"]').click(); });
  body.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.id === 'newName') { e.preventDefault(); $('[data-act="addp"]').click(); } });
}

// ---------------------------------------------------------------- game files
function exportGame() {
  const keep = { kind: 'number-is-right-game', v: 1, settings: G.settings, rounds: G.rounds.filter(r => r.owner === 'host').map(r => { const { _peek, ...x } = r; return x; }) };
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify(keep, null, 1)], { type: 'application/json' }));
  a.download = (G.settings.title || 'number-is-right').toLowerCase().replace(/[^a-z0-9]+/g, '-') + '.json';
  a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
async function importGame(file) {
  try {
    const d = JSON.parse(await file.text());
    if (d.kind !== 'number-is-right-game' || !Array.isArray(d.rounds)) throw new Error('This is not a Number Is Right game file.');
    if (!confirm(`Load “${d.settings?.title || 'game'}” with ${d.rounds.length} rounds? This replaces the settings and your own rounds.`)) return;
    G.settings = { ...DEFAULTS(), ...d.settings, points: { ...DEFAULTS().points, ...(d.settings?.points || {}) } };
    const mine = d.rounds.map(r => ({ ...blankRound(r.kind || 'normal'), ...r, id: uid(), owner: 'host', ready: true }));
    G.rounds = [...G.rounds.filter(r => r.owner !== 'host'), ...mine].sort((a, b) => rank(a) - rank(b));
    changed(); panelRefresh(true); toast('Game file loaded');
  } catch (e) { toast(e.message, true); }
}
const rank = r => r.kind === 'tiebreaker' ? 3 : r.kind === 'showcase' ? 2 : 0;
function newGameFlow() {
  if (!confirm('Start a fresh game?\n\nYou get a NEW code, and all players and guesses are cleared. Settings and your own rounds stay.')) return;
  G = newGame(G); Show.setStart(0); qrCache = { key: '', svg: '' };
  startLink(); changed(); Show.go(0, true); panelRefresh(true);
}
function addSamples() {
  const S = [
    ['normal', 'How many unread emails does Kat have right now?', 'Kat', '1284', 'unread', '', '📩', '', 'Kat reveals it live!'],
    ['normal', 'What’s Migs’s phone screen time today?', 'Migs', '6:52', 'time', '', '📱', '', ''],
    ['normal', 'How much was Bea’s most expensive impulse buy this year?', 'Bea', '8999', '₱', '', '🛍️', '', ''],
    ['bluff', 'How many pairs of shoes does Trish own?', 'Trish', '23', 'pairs', '41', '👟', '', 'Trish might be lying...'],
    ['normal', 'How much did Ria pay for these sunglasses?', 'Ria', '1450', '₱', '', '🕶️', 'PRICE THEIR STUFF', 'Receipt or it didn’t happen'],
    ['normal', 'Janjan’s mystery pasalubong (under ₱100)', 'Janjan', '85', '₱', '', '🎁', 'PASALUBONG EDITION', 'Round winner takes it home!'],
  ];
  const rs = S.map(([kind, question, about, answer, unit, claimed, image, category, note]) => ({ ...blankRound(kind), question, about, answer, unit, claimed, image, category, note }));
  const at = G.rounds.findIndex(r => r.kind === 'showcase' || r.kind === 'tiebreaker');
  at < 0 ? G.rounds.push(...rs) : G.rounds.splice(at, 0, ...rs);
  if (!G.rounds.some(r => r.kind === 'showcase')) G.rounds.push({ ...blankRound('showcase'), question: 'How much did our Baguio trip cost per head?', about: 'The Barkada', image: '🏔️', breakdown: 'Airbnb split: 3200\nFood run: 1850\nGas and toll: 1400\nPasalubong: 650' });
  if (!G.rounds.some(r => r.kind === 'tiebreaker')) G.rounds.push({ ...blankRound('tiebreaker'), question: 'How much was the group’s last Grab Food order?', about: 'The Barkada', answer: '1876', image: '🛵' });
}

// ---------------------------------------------------------------- misc UI
function toast(msg, bad) {
  const t = document.createElement('div'); t.className = 'toast' + (bad ? ' bad' : ''); t.textContent = msg;
  $('#toasts').appendChild(t); setTimeout(() => t.classList.add('out'), 2600); setTimeout(() => t.remove(), 3100);
}
function setStatusPill() {
  const el = $('#status'); if (!el || !G) return;
  const n = G.players.filter(p => online(p.pid)).length;
  el.className = netOk ? 'ok' : 'bad';
  el.textContent = netOk ? `● Code ${G.code} · ${n} phone${n === 1 ? '' : 's'} connected` : '⚠ ' + netText;
}
setInterval(setStatusPill, 2000);

// ---------------------------------------------------------------- boot
Show.onStage = (st, idx) => {
  if (!G) return;
  G.stage = idx; clearTimeout(saveT); saveT = setTimeout(save, 300);
  clearTimeout(sendT); sendT = setTimeout(broadcast, 30);
  if (tab === 'guesses') panelRefresh();
};
addEventListener('keydown', e => {
  if (e.target.closest && e.target.closest('input,textarea,select,[contenteditable]')) return;
  if (e.key === 'h' || e.key === 'H') togglePanel();
});
$('#bPanel').addEventListener('click', e => { e.currentTarget.blur(); togglePanel(); });

(async () => {
  try { G = await db.get('game'); } catch (e) { G = null; }
  if (!G || !G.code) G = newGame();
  G.settings = { ...DEFAULTS(), ...G.settings, points: { ...DEFAULTS().points, ...(G.settings?.points || {}) } };
  Show.setStart(G.stage || 0);
  bindPanel();
  startLink();
  changed({ panel: false });
  togglePanel(!started());
  save();
})();
})();
