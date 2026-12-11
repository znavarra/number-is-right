/* The Price is Right — host controls. Everything the Excel workbook used to hold: settings, items, groups, guesses. */
(() => {
'use strict';
const $ = (s, el = document) => el.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const peso = n => n == null ? '—' : '₱' + Number(n).toLocaleString('en-PH', { minimumFractionDigits: Number.isInteger(n) ? 0 : 2, maximumFractionDigits: 2 });
const pct = n => n == null ? '—' : n.toFixed(2) + '%';
const pts = n => (Math.round(n * 100) / 100).toLocaleString('en-PH') + ' pts';
const embed = /embed=1/.test(location.search);
const main = $('#main');
let game = TPIR.load();
let tab = (() => { try { return localStorage.getItem('tpir-tab') || 'setup'; } catch (e) { return 'setup'; } })();

// ---------------------------------------------------------------- save + tell the show
let saveTimer;
function save(now) {
  clearTimeout(saveTimer);
  const run = () => {
    const el = $('#saved');
    try { TPIR.save(game); el.className = 'saved'; el.textContent = 'All changes saved in this browser'; }
    catch (e) { el.className = 'saved err'; el.textContent = '⚠ Not saved: browser storage is full. Use smaller pictures.'; return; }
    for (const w of [window.parent !== window ? window.parent : null, window.opener]) {
      try { w && w.postMessage('tpir-changed', location.origin); } catch (e) {}
    }
  };
  if (now) run(); else { $('#saved').textContent = 'Saving…'; saveTimer = setTimeout(run, 250); }
}
// Another window changed the game (e.g. the game chooser's scoring switch): reload unless we're typing.
addEventListener('storage', e => {
  if (e.key !== TPIR.KEY) return;
  game = TPIR.load();
  if (!document.activeElement || !/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) render();
});

// ---------------------------------------------------------------- header + tabs
if (embed) {
  $('#popout').hidden = false;
  $('#popout').onclick = () => { window.open('control.html', 'tpir-control', 'width=1280,height=860'); window.parent.postMessage('tpir-close', location.origin); };
  $('#back').onclick = e => { e.preventDefault(); save(true); window.parent.postMessage('tpir-close', location.origin); };
} else if (window.opener) {
  $('#back').textContent = '✓ Done (close window)';
  $('#back').onclick = e => { e.preventDefault(); save(true); window.close(); };
}
addEventListener('keydown', e => { if (e.key === 'Escape' && embed) { save(true); window.parent.postMessage('tpir-close', location.origin); } });
$('#tabs').addEventListener('click', e => {
  const b = e.target.closest('button[data-tab]'); if (!b) return;
  tab = b.dataset.tab; try { localStorage.setItem('tpir-tab', tab); } catch (er) {}
  render();
});

function render() {
  document.querySelectorAll('#tabs button').forEach(b => b.classList.toggle('on', b.dataset.tab === tab));
  ({ setup: renderSetup, items: renderItems, guesses: renderGuesses })[tab]();
}

// ---------------------------------------------------------------- setup + scoring
function renderSetup() {
  const s = game.settings, pm = s.mode === 'points';
  main.innerHTML = `
  <div class="card">
    <h2>Scoring</h2>
    <p class="help">You can switch at any time, even mid-game. The show and the score sheet recalculate right away.</p>
    <div class="modes">
      <label class="mode ${pm ? '' : 'on'}"><input type="radio" name="mode" value="mpe" ${pm ? '' : 'checked'}><b>Mean % error</b>
        <p>Each guess scores |guess − price| ÷ price. A group's score is its average % error over the items. <b>Lowest wins.</b> Fair for big and small prices alike.</p></label>
      <label class="mode ${pm ? 'on' : ''}"><input type="radio" name="mode" value="points" ${pm ? 'checked' : ''}><b>Points</b>
        <p>On each item the closest guesses earn points (e.g. 10, 7, 5…). <b>Most points wins.</b> Optional "closest without going over" rule, like the TV show.</p></label>
    </div>
    <div class="opts">${pm ? `
      <label class="f">Points for closest, 2nd, 3rd, …<input data-s="points" value="${esc(s.points)}" placeholder="10, 7, 5, 3, 1"></label>
      <label class="f">Bonus for an exact guess<input data-s="exactBonus" type="number" min="0" step="1" value="${esc(s.exactBonus)}"></label>
      <label class="chk"><input type="checkbox" data-s="noOver" ${s.noOver ? 'checked' : ''}> No going over (guesses above the price get 0)</label>`
      : `
      <label class="f">A missing guess counts as (% error)<input data-s="penalty" type="number" min="0" step="1" value="${esc(s.penalty)}"></label>`}
    </div>
  </div>
  <div class="card">
    <h2>Show</h2>
    <div class="grid g2">
      <label class="f">Title<input data-s="title" value="${esc(s.title)}"></label>
      <label class="f">Subtitle<input data-s="subtitle" value="${esc(s.subtitle)}"></label>
      <label class="f">Countdown (seconds)<input data-s="countdown" type="number" min="1" max="60" value="${esc(s.countdown)}"></label>
    </div>
  </div>
  <div class="card">
    <h2>Game file</h2>
    <p class="help">The game is saved in this browser on this laptop. To move it to another laptop or keep a backup, export it and import it there.</p>
    <div class="row">
      <button class="btn blue" id="exp">⬇ Export game file</button>
      <button class="btn" id="imp">⬆ Import game file</button>
      <span style="flex:1"></span>
      <button class="btn danger" id="clr">Clear all guesses</button>
      <button class="btn danger" id="rst">Reset to the sample game</button>
    </div>
  </div>`;
  main.querySelectorAll('input[name=mode]').forEach(r => r.onchange = () => { s.mode = r.value; save(true); renderSetup(); });
  main.querySelectorAll('[data-s]').forEach(inp => {
    inp.addEventListener(inp.type === 'checkbox' ? 'change' : 'input', () => {
      s[inp.dataset.s] = inp.type === 'checkbox' ? inp.checked : inp.type === 'number' ? (inp.value === '' ? '' : +inp.value) : inp.value;
      save();
    });
  });
  $('#exp').onclick = () => {
    const blob = new Blob([JSON.stringify(game, null, 1)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = 'price-is-right-game.json'; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  };
  $('#imp').onclick = () => $('#importFile').click();
  $('#clr').onclick = () => {
    if (!confirm('Clear every group\'s guesses? Items and group names stay.')) return;
    game.groups.forEach(g => { g.guesses = {}; }); save(true); render();
  };
  $('#rst').onclick = () => {
    if (!confirm('Replace everything with the sample game? Export first if you want to keep this one.')) return;
    game = TPIR.sample(); save(true); render();
  };
}
$('#importFile').onchange = async e => {
  const f = e.target.files[0]; e.target.value = ''; if (!f) return;
  try {
    const g = JSON.parse(await f.text());
    if (!g || !Array.isArray(g.items) || !Array.isArray(g.groups)) throw new Error('not a game file');
    game = TPIR.normalize(g); save(true); render();
  } catch (er) { alert('That file could not be read as a Price is Right game file.'); }
};

// ---------------------------------------------------------------- items
function renderItems() {
  let n = 0;
  main.innerHTML = `
  <div class="card">
    <h2>Items, in reveal order</h2>
    <p class="help"><b>Individual</b> and <b>Bundle</b> items are scored. <b>Tiebreaker</b> is the do-or-die item, played only if groups tie for 1st.
      <b>Example</b> is a practice round shown first (not scored). Prices can be typed as 1250 or ₱1,250.</p>
    ${game.items.map((it, i) => {
      const scored = it.type === 'Individual' || it.type === 'Bundle';
      const no = scored ? `<div class="no">${++n}</div>` : it.type === 'Tiebreaker' ? '<div class="no tb">TB</div>' : '<div class="no ex">EX</div>';
      const src = TPIR.imgSrc(it.image), builtin = TPIR.BUILTIN_IMAGES.includes(it.image);
      const custom = it.image && !builtin;
      return `<div class="item" data-i="${i}">
        ${no}
        <div class="pic">
          <div class="thumb" style="${src ? `background-image:url('${esc(src)}')` : ''}">${src ? '' : '🎁'}</div>
          <select data-act="pick">
            <option value="">No picture (🎁)</option>
            ${TPIR.BUILTIN_IMAGES.map(f => `<option value="${esc(f)}" ${it.image === f ? 'selected' : ''}>${esc(f)}</option>`).join('')}
            ${custom ? `<option value="__keep" selected>${/^data:/.test(it.image) ? 'Uploaded picture' : 'Picture link'}</option>` : ''}
            <option value="__upload">Upload a picture…</option>
            <option value="__url">Paste a picture link…</option>
          </select>
        </div>
        <div class="fields">
          <label class="f">Item name<input data-k="name" value="${esc(it.name)}"></label>
          <label class="f">Type<select data-k="type">${TPIR.TYPES.map(t => `<option ${it.type === t ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
          <label class="f">Actual price (₱)<input data-k="price" inputmode="decimal" value="${esc(it.price ?? '')}" placeholder="e.g. 1250"></label>
          <label class="f wide">Description (optional)<input data-k="desc" value="${esc(it.desc)}"></label>
          <div class="src">
            <label class="f">Source (store)<input data-k="source" value="${esc(it.source)}"></label>
            <label class="f">Source link<input data-k="link" value="${esc(it.link)}"></label>
          </div>
          ${it.type === 'Example' ? `<label class="f wide">Practice guesses (name: guess; name: guess)<input data-k="practice" value="${esc(it.practice)}" placeholder="Maui: 25; Yapan: 20"></label>` : ''}
        </div>
        <div class="side">
          <button class="btn sm" data-act="up" title="Move up" ${i ? '' : 'disabled'}>▲</button>
          <button class="btn sm" data-act="down" title="Move down" ${i < game.items.length - 1 ? '' : 'disabled'}>▼</button>
          <button class="btn sm danger" data-act="del" title="Delete item">🗑</button>
        </div>
      </div>`;
    }).join('') || '<div class="empty">No items yet.</div>'}
    <div class="row" style="margin-top:12px">
      <button class="btn blue" data-add="Individual">＋ Add item</button>
      <button class="btn" data-add="Bundle">＋ Add bundle</button>
      ${game.items.some(x => x.type === 'Tiebreaker') ? '' : '<button class="btn" data-add="Tiebreaker">＋ Add tiebreaker</button>'}
      ${game.items.some(x => x.type === 'Example') ? '' : '<button class="btn" data-add="Example">＋ Add practice item</button>'}
    </div>
  </div>`;
  main.querySelectorAll('.item').forEach(row => {
    const it = game.items[+row.dataset.i];
    row.querySelectorAll('[data-k]').forEach(inp => {
      inp.addEventListener(inp.tagName === 'SELECT' ? 'change' : 'input', () => {
        it[inp.dataset.k] = inp.value;
        if (inp.dataset.k === 'type') { save(true); renderItems(); } else save();
      });
    });
    row.querySelector('[data-act=pick]').onchange = e => {
      const v = e.target.value;
      if (v === '__upload') { picTarget = it; $('#picFile').click(); renderItems(); return; }
      if (v === '__url') {
        const u = prompt('Paste the picture link (https://…):', /^https?:/.test(it.image) ? it.image : '');
        if (u && /^https?:\/\//i.test(u.trim())) it.image = u.trim();
      } else if (v !== '__keep') it.image = v;
      save(true); renderItems();
    };
    row.querySelector('[data-act=up]').onclick = () => move(+row.dataset.i, -1);
    row.querySelector('[data-act=down]').onclick = () => move(+row.dataset.i, 1);
    row.querySelector('[data-act=del]').onclick = () => {
      if (!confirm(`Delete "${it.name || 'this item'}" and everyone's guesses for it?`)) return;
      game.items.splice(+row.dataset.i, 1);
      game.groups.forEach(g => { delete g.guesses[it.id]; });
      save(true); renderItems();
    };
  });
  main.querySelectorAll('[data-add]').forEach(b => b.onclick = () => {
    const type = b.dataset.add;
    const it = { id: TPIR.uid(), name: '', type, desc: '', price: null, image: '', source: '', link: '', practice: '' };
    if (type === 'Example') game.items.unshift(it);
    else if (type === 'Tiebreaker') game.items.push(it);
    else { const tb = game.items.findIndex(x => x.type === 'Tiebreaker'); game.items.splice(tb < 0 ? game.items.length : tb, 0, it); }
    save(true); renderItems();
    const idx = game.items.indexOf(it);
    main.querySelector(`.item[data-i="${idx}"] [data-k=name]`)?.focus();
  });
}
function move(i, d) {
  const j = i + d; if (j < 0 || j >= game.items.length) return;
  [game.items[i], game.items[j]] = [game.items[j], game.items[i]];
  save(true); renderItems();
}
// Uploaded pictures are shrunk so many fit in browser storage.
let picTarget = null;
$('#picFile').onchange = async e => {
  const f = e.target.files[0]; e.target.value = ''; if (!f || !picTarget) return;
  try {
    const url = URL.createObjectURL(f);
    const img = await new Promise((ok, bad) => { const im = new Image(); im.onload = () => ok(im); im.onerror = bad; im.src = url; });
    const scale = Math.min(1, 900 / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement('canvas');
    c.width = Math.round(img.naturalWidth * scale); c.height = Math.round(img.naturalHeight * scale);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    URL.revokeObjectURL(url);
    let data = c.toDataURL('image/webp', 0.82);
    if (!/^data:image\/webp/.test(data)) data = c.toDataURL('image/png');
    picTarget.image = data; save(true); renderItems();
  } catch (er) { alert('That picture could not be opened.'); }
  picTarget = null;
};

// ---------------------------------------------------------------- groups + guesses
function renderGuesses() {
  const d = TPIR.derive(game);
  const cols = game.items.filter(x => x.type === 'Individual' || x.type === 'Bundle' || (x.type === 'Tiebreaker' && x === game.items.find(y => y.type === 'Tiebreaker')));
  const pm = d.mode === 'points';
  main.innerHTML = `
  <div class="card">
    <h2>Groups &amp; guesses</h2>
    <p class="help">One row per group or table. Type each group's guess under the item (1250 or ₱1,250). Leave it blank if they didn't guess.
      <b>Enter</b> moves down, <b>Tab</b> moves right. Scoring now: <b>${pm ? 'Points' : 'Mean % error'}</b> (change it in Scoring &amp; setup).</p>
    ${d.tiebreaker ? '<div class="note">Fill in the <b>Tiebreaker</b> column only for the groups tied for 1st. The show plays the do-or-die item only if there is a tie.</div>' : ''}
    <div class="tblwrap"><table>
      <thead><tr><th class="name">Group / table</th>${cols.map(it => `<th class="${it.type === 'Tiebreaker' ? 'tb' : ''}">${it.type === 'Tiebreaker' ? 'TIEBREAKER<br>' : ''}${esc(it.name || 'Untitled item')}<small>${esc(peso(TPIR.num(it.price)))}</small></th>`).join('')}
        <th>${pm ? 'Total points' : 'Mean % error'}</th><th>Rank</th><th></th></tr></thead>
      <tbody>${game.groups.map((g, gi) => `<tr data-g="${gi}">
        <td class="name"><input data-name value="${esc(g.name)}" placeholder="Group name"></td>
        ${cols.map((it, ci) => `<td><input data-item="${it.id}" data-c="${ci}" inputmode="decimal" value="${esc(g.guesses[it.id] ?? '')}"><div class="res" data-res="${it.id}"></div></td>`).join('')}
        <td class="total" data-total></td><td class="rank" data-rank></td>
        <td><button class="btn sm danger" data-del title="Delete group">🗑</button></td></tr>`).join('')}</tbody>
    </table>${game.groups.length ? '' : '<div class="empty">No groups yet.</div>'}</div>
    <div class="row" style="margin-top:12px">
      <button class="btn blue" id="addG">＋ Add group</button>
      <button class="btn" id="addMany">＋ Add several…</button>
    </div>
  </div>`;
  const tbody = main.querySelector('tbody');
  tbody.addEventListener('input', e => {
    const tr = e.target.closest('tr'), g = game.groups[+tr.dataset.g];
    if (e.target.hasAttribute('data-name')) g.name = e.target.value;
    else if (e.target.dataset.item) {
      const v = e.target.value.trim();
      if (v === '') delete g.guesses[e.target.dataset.item]; else g.guesses[e.target.dataset.item] = v;
    }
    save(); updateResults();
  });
  tbody.addEventListener('keydown', e => {
    if (e.key !== 'Enter' || e.target.tagName !== 'INPUT') return;
    e.preventDefault();
    const tr = e.target.closest('tr'), nx = e.shiftKey ? tr.previousElementSibling : tr.nextElementSibling;
    const sel = e.target.hasAttribute('data-name') ? 'input[data-name]' : `input[data-c="${e.target.dataset.c}"]`;
    nx?.querySelector(sel)?.focus();
  });
  tbody.addEventListener('focusin', e => { if (e.target.tagName === 'INPUT') e.target.select(); });
  tbody.querySelectorAll('[data-del]').forEach(b => b.onclick = () => {
    const g = game.groups[+b.closest('tr').dataset.g];
    if (!confirm(`Delete ${g.name || 'this group'} and its guesses?`)) return;
    game.groups.splice(game.groups.indexOf(g), 1); save(true); renderGuesses();
  });
  $('#addG').onclick = () => {
    game.groups.push({ id: TPIR.uid(), name: `Table ${game.groups.length + 1}`, guesses: {} }); save(true); renderGuesses();
    const last = tbody.lastElementChild; last?.querySelector('input[data-name]')?.focus();
  };
  $('#addMany').onclick = () => {
    const t = prompt('Type or paste group names, one per line or separated by commas:');
    if (!t) return;
    t.split(/[\n,]+/).map(x => x.trim()).filter(Boolean).forEach(name => game.groups.push({ id: TPIR.uid(), name, guesses: {} }));
    save(true); renderGuesses();
  };
  updateResults();
}
// Show each guess's % error or points, each group's total and rank, without redrawing the inputs.
function updateResults() {
  const d = TPIR.derive(game), pm = d.mode === 'points', N = d.items.length;
  const byId = new Map(d.groups.map(g => [g.id, g]));
  const tot = d.groups.map(g => ({ id: g.id, t: g.score.reduce((s, x) => s + (x ?? 0), 0) }));
  tot.sort((a, b) => pm ? b.t - a.t : a.t - b.t);
  const rank = new Map(); tot.forEach((x, i) => rank.set(x.id, i && Math.abs(x.t - tot[i - 1].t) < 1e-9 ? rank.get(tot[i - 1].id) : i + 1));
  main.querySelectorAll('tbody tr').forEach(tr => {
    const src = game.groups[+tr.dataset.g], g = byId.get(src.id);
    tr.querySelectorAll('[data-res]').forEach(el => {
      const id = el.dataset.res, j = d.items.findIndex(x => x.id === id);
      el.className = 'res'; el.textContent = '';
      if (!g) return;
      if (j < 0) { // tiebreaker
        if (d.tiebreaker && d.tiebreaker.id === id && g.tb && g.tb.guess != null) el.textContent = pct(g.tb.pct) + ' off' + (g.tb.over ? ' · over' : '');
        return;
      }
      if (g.missing[j]) { el.textContent = pm ? 'no guess · 0 pts' : `no guess · counts ${pct(d.penalty)}`; el.classList.add('bad'); return; }
      if (d.items[j].price == null) { el.textContent = 'set the price'; return; }
      if (pm) {
        el.textContent = pct(g.pct[j]) + ' off · ' + (g.over[j] && d.noOver ? 'over · ' : '') + '+' + pts(g.score[j]);
        if (g.score[j] > 0) el.classList.add('good'); else if (g.over[j] && d.noOver) el.classList.add('bad');
      } else el.textContent = g.pct[j] < 1e-9 ? 'EXACT · 0% off' : pct(g.pct[j]) + ' off' + (g.over[j] ? ' · over' : ' · under');
      if (g.pct[j] < 1e-9) el.classList.add('good');
    });
    const t = g ? g.score.reduce((s, x) => s + (x ?? 0), 0) : null;
    tr.querySelector('[data-total]').textContent = g == null ? '' : pm ? pts(t) : pct(N ? t / N : 0);
    const r = g ? rank.get(g.id) : '';
    tr.querySelector('[data-rank]').textContent = r || '';
    tr.classList.toggle('first', r === 1 && d.groups.length > 1);
  });
}

render();
})();
