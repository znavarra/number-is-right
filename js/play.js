/* The Number Is Right — phone screen: join with the code, make your own round, send guesses. */
(() => {
'use strict';
const { esc, fmtU, unitWord, isTime, isPeso, unitHint, parseValue, shrinkImage, ls, cleanCode, IDEAS, isLocal } = NIR;
const $ = (s, el = document) => el.querySelector(s);
const root = $('#root');
const qs = new URLSearchParams(location.search);
let code = cleanCode(qs.get('code')), name = ls.get('nir-name') || '', pid = null;
let link = null, S = null, joined = false, lastMsg = 0, netText = '', lastHTML = '', lastPhaseKey = '';
const drafts = {};               // round id -> { raw, bet }
let rd = null, rdDirty = false, rdOpen = false;  // my-round draft

// ---------------------------------------------------------------- join
function joinScreen(err) {
  link && link.close(); link = null; joined = false; S = null; lastHTML = '';
  root.innerHTML = `
  <div class="join-screen">
    <div class="logo-s"><span class="y">THE</span> NUMBER <span class="c">IS</span> <span class="p">RIGHT</span></div>
    <div class="card">
      <label class="fl">Game code<input id="jCode" value="${esc(code)}" maxlength="8" autocapitalize="characters" autocomplete="off" placeholder="ABCDE"></label>
      <label class="fl">Your name<input id="jName" value="${esc(name)}" maxlength="20" autocomplete="nickname" placeholder="What the barkada calls you"></label>
      <button id="jGo" class="big">Join game</button>
      ${err ? `<p class="msg bad">${esc(err)}</p>` : ''}
    </div>
    <p class="fine">Closest guess <b>without going over</b> wins.</p>
  </div>`;
  const go = () => {
    code = cleanCode($('#jCode').value); name = $('#jName').value.replace(/\s+/g, ' ').trim().slice(0, 20);
    if (!code) return joinScreen('Type the game code from the TV.');
    if (!name) return joinScreen('Type your name.');
    ls.set('nir-name', name);
    history.replaceState(null, '', '?code=' + code + (isLocal() ? '&local=1' : ''));
    start();
  };
  $('#jGo').onclick = go;
  root.querySelectorAll('input').forEach(i => i.addEventListener('keydown', e => { if (e.key === 'Enter') go(); }));
  if (!code) $('#jCode').focus(); else if (!name) $('#jName').focus();
}
function start() {
  pid = ls.get('nir-pid-' + code);
  render();
  link = NIR.playerLink(code, {
    onOpen: () => { lastMsg = Date.now(); link.send({ t: 'hello', pid, name }); },
    onData: onMsg,
    onClose: () => { joined = false; render(); },
    onStatus: t => { netText = t; render(); },
  });
}
setInterval(() => {
  if (!link) return;
  link.send({ t: 'ping', pid, name });
  if (lastMsg && Date.now() - lastMsg > 14000) { lastMsg = Date.now(); joined = false; netText = 'Lost the host · reconnecting…'; render(); link.reconnect(); }
}, 4000);
document.addEventListener('visibilitychange', () => { if (!document.hidden && link) { link.send({ t: 'ping', pid, name }); } });

function onMsg(m) {
  if (!m || typeof m !== 'object') return;
  lastMsg = Date.now();
  if (m.t === 'welcome') { pid = m.pid; name = m.name; joined = true; ls.set('nir-pid-' + code, pid); netText = ''; render(); }
  else if (m.t === 'reject') joinScreen(m.reason);
  else if (m.t === 'kicked') { ls.del('nir-pid-' + code); joinScreen('The host removed you from this game.'); }
  else if (m.t === 'who') link.send({ t: 'hello', pid, name });
  else if (m.t === 'state') { S = m; joined = true; render(); }
  else if (m.t === 'err') toast(m.msg, true);
  else if (m.t === 'ok') { toast(m.msg); rdDirty = false; render(true); }
}

// ---------------------------------------------------------------- views
function render(force) {
  if (!link) return;
  const html = barHTML() + `<main class="view">${viewHTML()}</main>`;
  if (!force && html === lastHTML) return;
  const a = document.activeElement, id = a && a.id, sel = a && 'selectionStart' in a ? [a.selectionStart, a.selectionEnd] : null;
  lastHTML = html; root.innerHTML = html;
  if (id) { const b = document.getElementById(id); if (b && b.type !== 'file') { b.focus({ preventScroll: true }); if (sel && b.setSelectionRange) try { b.setSelectionRange(...sel); } catch (e) {} } }
  const key = S && S.round ? S.round.id + S.round.phase : S ? S.phase : '';
  if (key !== lastPhaseKey) { if (S && S.round && S.round.phase === 'open' && S.round.eligible && navigator.vibrate) navigator.vibrate(90); lastPhaseKey = key; }
}
function barHTML() {
  const ok = joined && Date.now() - lastMsg < 14000;
  const pts = S && S.me && S.me.points != null ? `<span class="pts">${S.me.points} pt${S.me.points === 1 ? '' : 's'}${S.me.rank ? ` · #${S.me.rank}` : ''}</span>` : '';
  return `<header class="bar"><span class="dot ${ok ? 'on' : ''}"></span><b>${esc(name)}</b>${pts}<span class="sp"></span><button id="bLeave" class="code">${esc(code)}</button></header>
    ${ok ? '' : `<div class="conn">${esc(netText || 'Connecting…')}</div>`}`;
}
function viewHTML() {
  if (!S) return `<div class="card center"><div class="spin"></div><p>Joining game <b>${esc(code)}</b>…</p><p class="fine">${esc(netText)}</p>
    <p class="fine">Make sure the host's screen is open.</p></div>`;
  if (S.phase === 'lobby') return `
    <div class="card center hero"><div class="big-emo">🎉</div><h2>You're in, ${esc(name)}!</h2>
      <p>Waiting for the host to start the show. Watch the TV.</p></div>
    ${S.myRound ? roundFormHTML(false) : '<p class="fine center">The host made all the rounds. You just guess!</p>'}`;
  if (S.phase === 'round') return roundHTML(S.round) + (S.myRound && S.myRound.editable && !(S.round.mine && S.round.phase === 'waiting') && S.round.phase !== 'open' ? roundFormHTML(true) : '');
  if (S.phase === 'tie') return `<div class="card center hero"><div class="big-emo">🔥</div><h2>It's a tie at the top!</h2><p>Tiebreaker coming up. Eyes on the TV.</p></div>`;
  if (S.phase === 'podium') return `<div class="card center hero"><div class="big-emo">🥁</div><h2>Drumroll…</h2><p>Look at the screen!</p></div>`;
  const me = S.me || {}, medal = ['🥇', '🥈', '🥉'][me.rank - 1] || '🎊';
  return `<div class="card center hero"><div class="big-emo">${medal}</div><h2>${me.rank ? `You finished #${me.rank} of ${me.of}` : 'Game over!'}</h2>
    <p>${me.points != null ? `${me.points} point${me.points === 1 ? '' : 's'}` : ''}</p><p class="fine">Thanks for playing ${esc(S.title.toLowerCase().replace(/\b\w/g, c => c.toUpperCase()))}!</p></div>`;
}
function headHTML(r) {
  return `<div class="rhead"><span class="pill">${esc(r.pill)}</span>${r.about && r.kind !== 'showcase' && r.kind !== 'tiebreaker' ? `<span class="about">ABOUT: <b>${esc(r.about.toUpperCase())}</b></span>` : ''}</div>
    <h2 class="q">${esc(r.question)}</h2>`;
}
function roundHTML(r) {
  const head = headHTML(r);
  if (r.phase === 'waiting') return r.mine
    ? `<div class="card hero center"><div class="big-emo">📱</div><h2>It's your turn!</h2><p>Lock in your round below. Everyone is waiting 👀</p></div>${roundFormHTML(false)}`
    : `<div class="card center"><div class="big-emo">⏳</div><p>Waiting for <b>${esc(r.about)}</b> to lock in their round…</p></div>`;
  if (r.phase === 'open') {
    if (r.subject) return `<div class="card">${head}</div><div class="card center hero"><div class="big-emo">🤫</div><h2>This one's about you!</h2><p>Keep a straight face while they guess.</p></div>`;
    if (!r.eligible) return `<div class="card">${head}</div><div class="card center"><div class="big-emo">📣</div><p>${r.kind === 'showcase' ? 'Only the finalists bid on the showcase.' : r.kind === 'tiebreaker' ? 'Only the players tied for 1st play the tiebreaker.' : 'You sit this one out.'} Cheer them on!</p></div>`;
    return `<div class="card">${head}${guessFormHTML(r)}</div>`;
  }
  const mine = r.my && r.my.value != null ? `Your guess: <b>${esc(fmtU(r.unit, r.my.value))}</b>${r.my.bet ? ` · bet <b>${r.my.bet.toUpperCase()}</b>` : ''}` : r.eligible ? 'No guess sent.' : '';
  if (r.phase === 'locked') return `<div class="card">${head}</div><div class="card center hero"><div class="big-emo">👀</div><h2>Eyes on the screen!</h2><p>${mine}</p></div>`;
  // revealed
  const x = r.res;
  let verdict = '', cls = '';
  if (r.subject || !x) verdict = r.subject ? '🤫 It was about you.' : '';
  else if (x.miss) { verdict = 'No guess this round.'; cls = 'meh'; }
  else if (x.bust) { verdict = `💥 BUST! Over by ${esc(fmtU(r.unit, -x.diff))}`; cls = 'bad'; }
  else if (x.win) { verdict = x.exact ? '🎯 EXACT! Spot on!' : (r.kind === 'tiebreaker' ? '🏆 Closest!' : `🏆 You won the round! (${esc(fmtU(r.unit, Math.abs(x.diff)))} ${r.kind === 'tiebreaker' ? 'off' : 'under'})`); cls = 'good'; }
  else { verdict = r.kind === 'tiebreaker' ? `Off by ${esc(fmtU(r.unit, Math.abs(x.diff)))}` : `Under by ${esc(fmtU(r.unit, x.diff))}. Not the closest.`; cls = 'meh'; }
  const bet = r.kind === 'bluff' && x && !x.miss ? `<p>${x.betOk ? '✔ You called the bluff right!' : r.my && r.my.bet ? '✘ Wrong call on the bluff.' : ''}</p>` : '';
  return `<div class="card">${head}</div>
    <div class="card center reveal ${cls}"><small>${r.kind === 'bluff' ? `THE TRUTH · ${r.truth === 'fake' ? 'IT WAS FAKE' : 'IT WAS REAL'}` : 'THE ANSWER'}</small>
      <div class="ans">${esc(fmtU(r.unit, r.answer))}</div><p>${mine}</p><h3>${verdict}</h3>${bet}${x && x.pts ? `<div class="plus">+${x.pts} pt${x.pts === 1 ? '' : 's'}</div>` : ''}</div>`;
}
function guessFormHTML(r) {
  const dr = drafts[r.id] || (drafts[r.id] = { raw: r.my && r.my.raw != null ? r.my.raw : '', bet: null });
  const bet = r.my && r.my.bet, v = parseValue(r.unit, dr.raw);
  let bluff = '';
  if (r.kind === 'bluff') bluff = r.claimed != null
    ? `<div class="claim">${esc(r.about)} says <b>${esc(fmtU(r.unit, r.claimed))}</b></div>
       <div class="bets"><button data-bet="real" class="${bet === 'real' ? 'on' : ''}">REAL ✔</button><button data-bet="fake" class="${bet === 'fake' ? 'on' : ''}">FAKE ✘</button></div>`
    : '<p class="fine">Wait for the claim on the TV, then bet REAL or FAKE.</p>';
  const sent = r.my && r.my.value != null;
  return `${bluff}
    <label class="fl">${r.kind === 'bluff' ? 'The TRUE number is…' : r.kind === 'showcase' ? 'Your bid' : 'Your guess'}${unitWord(r.unit) ? ` <small>(${esc(unitWord(r.unit))})</small>` : isPeso(r.unit) ? ' <small>(₱)</small>' : ''}
      <input id="gIn" class="num" value="${esc(dr.raw)}" inputmode="${isTime(r.unit) ? 'text' : 'decimal'}" placeholder="${esc(unitHint(r.unit))}" autocomplete="off" enterkeyhint="send"></label>
    <div class="parsed" id="gParsed">${dr.raw ? (v == null ? `<span class="bad">Type ${esc(unitHint(r.unit))}</span>` : '= ' + esc(fmtU(r.unit, v))) : ''}</div>
    <button id="gSend" class="big">${sent ? 'Update my guess' : 'Lock in my guess'}</button>
    ${sent ? `<p class="msg good">✔ Locked in: <b>${esc(fmtU(r.unit, r.my.value))}</b>${bet ? ` · ${bet.toUpperCase()}` : ''}. You can change it until time's up.</p>` : ''}
    <p class="fine center">${r.kind === 'tiebreaker' ? 'Closest either way wins.' : 'Closest <b>without going over</b> wins.'}</p>`;
}
function unitMode(u) { return !u ? '' : isPeso(u) ? '₱' : isTime(u) ? 'time' : 'word'; }
function roundFormHTML(collapsible) {
  const m = S.myRound;
  if (!rdDirty || !rd) rd = { kind: m.kind || 'normal', question: m.question || '', answer: m.answer || '', mode: unitMode(m.unit), word: unitMode(m.unit) === 'word' ? m.unit : '',
    claimed: m.claimed || '', note: m.note || '', image: undefined };
  if (!m.editable) return `<div class="card"><h3>Your round</h3><p>${m.ready ? '✔ Locked in.' : 'Not filled in.'} It has been played or is being played now.</p></div>`;
  const unit = rd.mode === 'word' ? rd.word : rd.mode, ans = parseValue(unit, rd.answer);
  const pic = rd.image ? `<img src="${rd.image}" alt="">` : m.hasImage && rd.image === undefined ? '<span>✔ Picture uploaded</span>' : '';
  const body = `
    <p class="fine">Everyone guesses your secret number. Pick an idea or write your own. Keep it fun: no income, debt or body stats.</p>
    <div class="ideas">${IDEAS.map((q, i) => `<button data-idea="${i}">${esc(q[0])}</button>`).join('')}</div>
    <label class="fl">Question<textarea id="rQ" rows="2" maxlength="200" placeholder="How many photos are in my camera roll?">${esc(rd.question)}</textarea></label>
    <div class="two">
      <label class="fl">Secret number<input id="rA" value="${esc(rd.answer)}" inputmode="${rd.mode === 'time' ? 'text' : 'decimal'}" placeholder="${esc(unitHint(unit))}" autocomplete="off"></label>
      <label class="fl">Unit<select id="rU">
        <option value="" ${rd.mode === '' ? 'selected' : ''}>Just a number</option><option value="₱" ${rd.mode === '₱' ? 'selected' : ''}>₱ Pesos</option>
        <option value="time" ${rd.mode === 'time' ? 'selected' : ''}>Time (h:mm)</option><option value="word" ${rd.mode === 'word' ? 'selected' : ''}>A count of…</option></select></label>
    </div>
    ${rd.mode === 'word' ? `<label class="fl">Count of what?<input id="rW" value="${esc(rd.word)}" maxlength="20" placeholder="photos, pairs, tabs…"></label>` : ''}
    <div class="parsed">${rd.answer ? (ans == null ? `<span class="bad">Type ${esc(unitHint(unit))}</span>` : '= ' + esc(fmtU(unit, ans))) : ''}</div>
    <label class="tog"><input type="checkbox" id="rB" ${rd.kind === 'bluff' ? 'checked' : ''}> <span><b>Bluff round</b> · show everyone a number that might be fake. They bet REAL or FAKE.</span></label>
    ${rd.kind === 'bluff' ? `<label class="fl">Number to show (make it the same as your secret number if you're telling the truth)<input id="rC" value="${esc(rd.claimed)}" inputmode="${rd.mode === 'time' ? 'text' : 'decimal'}" autocomplete="off"></label>` : ''}
    <div class="fl">Picture (optional)
      <div class="picrow"><label class="btn">📷 Choose picture<input type="file" id="rP" accept="image/*" hidden></label><div class="pv">${pic}</div>
      ${pic ? '<button id="rPx" class="link">Remove</button>' : ''}</div></div>
    <label class="fl">Note on the TV (optional)<input id="rN" value="${esc(rd.note)}" maxlength="140" placeholder="Receipt or it didn't happen"></label>
    <button id="rSend" class="big">${m.ready ? 'Update my round 🔒' : 'Lock in my round 🔒'}</button>
    <p class="msg ${m.ready ? 'good' : ''}">${m.ready ? (rdDirty ? 'You have unsaved changes.' : '✔ Locked in. You can change it until your round is played.') : 'Not locked in yet.'}</p>`;
  return collapsible
    ? `<details class="card" id="myRoundBox" ${rdDirty || rdOpen ? 'open' : ''}><summary><b>Your round</b> ${m.ready ? '✔ locked in' : '⏳ not locked in yet'} · tap to ${m.ready ? 'edit' : 'fill in'}</summary>${body}</details>`
    : `<div class="card"><h3>Your round 📱</h3>${body}</div>`;
}

// ---------------------------------------------------------------- events
root.addEventListener('input', e => {
  const t = e.target;
  if (t.id === 'gIn' && S && S.round) {
    const r = S.round; drafts[r.id] = { ...(drafts[r.id] || {}), raw: t.value };
    const v = parseValue(r.unit, t.value), p = $('#gParsed');
    if (p) p.innerHTML = t.value ? (v == null ? `<span class="bad">Type ${esc(unitHint(r.unit))}</span>` : '= ' + esc(fmtU(r.unit, v))) : '';
    return;
  }
  const map = { rQ: 'question', rA: 'answer', rW: 'word', rC: 'claimed', rN: 'note' };
  if (map[t.id]) { rd[map[t.id]] = t.value; rdDirty = true; if (t.id === 'rA' || t.id === 'rW') render(true); }
});
root.addEventListener('change', async e => {
  const t = e.target;
  if (t.id === 'rU') { rd.mode = t.value; rdDirty = true; render(true); }
  else if (t.id === 'rB') { rd.kind = t.checked ? 'bluff' : 'normal'; rdDirty = true; render(true); }
  else if (t.id === 'rP' && t.files[0]) {
    try { toast('Shrinking picture…'); rd.image = await shrinkImage(t.files[0], 1000, .78); rdDirty = true; render(true); }
    catch (err) { toast(err.message, true); }
  }
});
root.addEventListener('toggle', e => { if (e.target.id === 'myRoundBox') { rdOpen = e.target.open; lastHTML = ''; } }, true);
root.addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.id === 'bLeave') { if (confirm('Leave this game? You can rejoin with the same name.')) { joinScreen(); } return; }
  if (b.id === 'jGo') return;
  const r = S && S.round;
  if (b.id === 'gSend' && r) {
    const raw = (drafts[r.id]?.raw ?? '').trim();
    if (parseValue(r.unit, raw) == null) return toast(`Type ${unitHint(r.unit)}`, true);
    link.send({ t: 'guess', id: r.id, value: raw });
    b.disabled = true; b.textContent = 'Sending…';
    $('#gIn') && $('#gIn').blur();
    setTimeout(() => render(true), 3000);
  } else if (b.dataset.bet && r) {
    link.send({ t: 'guess', id: r.id, bet: b.dataset.bet });
    b.parentNode.querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b));
  } else if (b.dataset.idea != null) {
    const [q, u] = IDEAS[+b.dataset.idea];
    rd.question = q; rd.mode = unitMode(u); rd.word = rd.mode === 'word' ? u : ''; rdDirty = true; render(true);
    $('#rA') && $('#rA').focus();
  } else if (b.id === 'rPx') { rd.image = ''; rdDirty = true; render(true); }
  else if (b.id === 'rSend') {
    const unit = rd.mode === 'word' ? rd.word.trim() : rd.mode;
    if (!rd.question.trim()) return toast('Add a question.', true);
    if (parseValue(unit, rd.answer) == null) return toast(`Your secret number should be ${unitHint(unit)}.`, true);
    if (rd.kind === 'bluff' && parseValue(unit, rd.claimed) == null) return toast('Add the number to show for the bluff.', true);
    const round = { kind: rd.kind, question: rd.question.trim(), answer: rd.answer.trim(), unit, claimed: rd.claimed.trim(), note: rd.note.trim() };
    if (rd.image !== undefined) round.image = rd.image;
    link.send({ t: 'myRound', round });
    b.disabled = true; b.textContent = 'Sending…';
    setTimeout(() => { if (b.isConnected) render(true); }, 4000);
  }
});
root.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.id === 'gIn') { e.preventDefault(); $('#gSend') && $('#gSend').click(); } });

function toast(msg, bad) {
  const t = document.createElement('div'); t.className = 'toast' + (bad ? ' bad' : ''); t.textContent = msg;
  $('#toasts').appendChild(t); setTimeout(() => t.classList.add('out'), 2600); setTimeout(() => t.remove(), 3100);
}
setInterval(() => { if (link) render(); }, 3000);  // keep the connection dot honest

if (code && name) start(); else joinScreen();
})();
