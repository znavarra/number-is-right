/* The Price is Right — game data, kept in this browser (localStorage). Shared by the show, the host
   controls and the game chooser. Replaces the old PriceIsRight.xlsx workbook. */
const TPIR = (() => {
'use strict';
const KEY = 'tpir-game';
const BUILTIN_IMAGES = ['candle.jpg', 'cornetto.png', 'fan.jpg', 'jersey.png', 'kimono.png', 'mahjong.png',
  'pasalubong.png', 'pashmina.png', 'pen.jpg', 'pillow.jpg', 'wine.png', 'wipes.jpg'];
const TYPES = ['Individual', 'Bundle', 'Tiebreaker', 'Example'];
const uid = () => Math.random().toString(36).slice(2, 9);

// Number from a cell-like value ("₱1,250", "1250", 1250) or null.
function num(v) {
  if (v == null || v === '' || typeof v === 'boolean') return null;
  if (typeof v === 'number') return isFinite(v) ? v : null;
  const s = String(v).replace(/[^0-9.\-]/g, '');
  if (s === '' || s === '.' || s === '-') return null;
  const n = parseFloat(s);
  return isFinite(n) ? n : null;
}

const DEFAULT_SETTINGS = {
  title: 'THE PRICE IS RIGHT',
  subtitle: 'MPSS YEAR-END PARTY · FESTIVALS OF THE WORLD',
  mode: 'mpe',          // 'mpe' = mean % error (lowest wins) · 'points' = closest guesses earn points (most wins)
  penalty: 100,         // mpe: a missing guess counts as this % off
  countdown: 5,
  points: '10, 7, 5, 3, 1', // points: for the closest, 2nd closest, 3rd closest, …
  exactBonus: 5,        // points: extra points for an exact guess
  noOver: true,         // points: guesses over the price score 0 (closest without going over)
};

function sample() {
  const it = (name, type, desc, price, image, source, link, extra) =>
    Object.assign({ id: uid(), name, type, desc, price, image, source, link }, extra || {});
  return {
    v: 1,
    settings: { ...DEFAULT_SETTINGS },
    items: [
      it('Selecta Cornetto Chocolate', 'Example', 'Practice round: ice cream cone, 100 ml', 20.5, 'cornetto.png', 'Ever Supermarket',
        'https://ever.ph/products/9000007507-commonwealth', { practice: 'Maui: 25; Yapan: 20' }),
      it('Cabernet Wine', 'Individual', 'Pride Mountain Vineyards Cabernet Sauvignon 2021, 750 ml', 7150, 'wine.png', "Ralph's Wines & Spirits",
        'https://ralphs.com.ph/collections/cabernet-sauvignon-wine/products/pride-mountain-vineyards-cabernet-sauvignon-2017-750ml'),
      it('Kimono', 'Individual', 'Floral satin kimono robe', 2552.32, 'kimono.png', 'Amazon · BABEYOND',
        'https://www.amazon.com/BABEYOND-Kimono-Bridesmaid-Wedding-Bachelorette/dp/B088QRZ8Z7'),
      it('Pashmina Shawl', 'Individual', 'Pashmina shawl with geometric pattern', 399, 'pashmina.png', 'Kultura',
        'https://www.kulturafilipino.com/products/pashmina-shawl-with-geometric-pattern'),
      it('Mahjong Set with Table', 'Bundle', 'Folding mahjong table with playing mat, cup holders and carry bag', 12732.88, 'mahjong.png',
        'Amazon · Queensell', 'https://www.amazon.com/Queensell-Folding-Domino-Mahjong-Heavy-Duty/dp/B0DTFKPJJN'),
      it('Pasalubong Set', 'Bundle', 'Chicharon, dried mangoes, caycay, otap and salvaro', 1999, 'pasalubong.png', "Angelo's Cebu Delicacies",
        'https://angeloscebudelicacies.com/products/ultimate-pasalubong-box'),
      it('Brazil National Team 2026 Jersey', 'Tiebreaker', 'Do-or-die item: only tied tables play', 2217, 'jersey.png', 'Nike Philippines',
        'https://www.nike.com/ph/t/brazil-national-team-2026-stadium-home-mens-nike-dri-fit-football-shirt-CVOBZvRU/IF7054-724'),
    ],
    groups: ['RED TEAM', 'BLUE TEAM', 'YELLOW TEAM', 'GREEN TEAM'].map(name => ({ id: uid(), name, guesses: {} })),
  };
}

function normalize(g) {
  g.settings = { ...DEFAULT_SETTINGS, ...(g.settings || {}) };
  g.items = (g.items || []).map(x => ({ id: x.id || uid(), name: '', type: 'Individual', desc: '', price: null, image: '',
    source: '', link: '', practice: '', ...x }));
  g.groups = (g.groups || []).map(x => ({ id: x.id || uid(), name: '', guesses: {}, ...x }));
  return g;
}

function load() {
  try { const g = JSON.parse(localStorage.getItem(KEY)); if (g && Array.isArray(g.items)) return normalize(g); } catch (e) {}
  return sample();
}
// Throws when the browser storage is full (usually from too many big uploaded pictures).
function save(g) { g.saved = Date.now(); localStorage.setItem(KEY, JSON.stringify(g)); }

const pointsList = s => String(s ?? '').split(/[,;\s]+/).map(num).filter(n => n != null);
const pctOff = (guess, price) => guess == null || price == null || !price ? null : Math.abs(guess - price) / price * 100;

// Points per guess for one item. guesses: array of numbers/null. Closest gets pts[0], ties share a place.
function itemPoints(guesses, price, st) {
  const P = pointsList(st.points), bonus = num(st.exactBonus) || 0;
  const out = guesses.map(() => (price == null ? null : 0));
  if (price == null) return out;
  const ok = guesses.map((g, i) => ({ i, g, d: g == null ? null : Math.abs(g - price) }))
    .filter(x => x.g != null && !(st.noOver && x.g > price + 1e-9));
  ok.sort((a, b) => a.d - b.d);
  let place = 0;
  ok.forEach((x, k) => {
    if (k === 0 || x.d - ok[k - 1].d > 1e-9) place = k;
    out[x.i] = (P[place] || 0) + (x.d < 1e-9 ? bonus : 0);
  });
  return out;
}

// Build what the show needs (same shape the old Excel server returned, plus scores for the chosen mode).
function derive(game) {
  const st = { ...DEFAULT_SETTINGS, ...game.settings };
  const mode = st.mode === 'points' ? 'points' : 'mpe';
  const penalty = num(st.penalty) ?? 100;
  const countdown = Math.max(1, Math.round(num(st.countdown) || 5));
  const items = []; let tiebreaker = null, example = null;
  for (const x of game.items) {
    const price = num(x.price);
    const it = { id: x.id, name: (x.name || '').trim() || 'Mystery item', desc: x.desc || '', image: x.image || '',
      source: x.source || '', link: x.link || '', price: price && price > 0 ? price : null, type: TYPES.includes(x.type) ? x.type : 'Individual' };
    if (it.type === 'Example') {
      if (example) continue;
      example = it;
      const parts = String(x.practice || '').split(/[;\n]/).filter(p => p.includes(':'));
      const gs = parts.map(p => { const [who, val] = p.split(/:(.*)/s); return { name: who.trim(), guess: num(val) }; });
      const pts = itemPoints(gs.map(q => q.guess), it.price, st);
      example.guesses = gs.map((q, i) => ({ ...q, pct: pctOff(q.guess, it.price), pts: pts[i], over: q.guess != null && it.price != null && q.guess > it.price }));
    } else if (it.type === 'Tiebreaker') { if (!tiebreaker) tiebreaker = it; }
    else { it.no = items.length + 1; items.push(it); }
  }
  const groups = game.groups.filter(g => (g.name || '').trim()).map((g, k) => {
    const guesses = items.map(it => num(g.guesses?.[it.id]));
    const tbg = tiebreaker ? num(g.guesses?.[tiebreaker.id]) : null;
    return { id: g.id, no: k + 1, name: g.name.trim(), guesses, missing: guesses.map(v => v == null),
      pct: items.map((it, j) => pctOff(guesses[j], it.price)),
      over: items.map((it, j) => guesses[j] != null && it.price != null && guesses[j] > it.price),
      tb: tiebreaker ? { guess: tbg, pct: pctOff(tbg, tiebreaker.price), over: tbg != null && tiebreaker.price != null && tbg > tiebreaker.price } : null };
  });
  // Per-item score in the chosen mode (mpe: % off, missing = penalty; points: points earned).
  groups.forEach(g => { g.score = items.map(() => null); });
  items.forEach((it, j) => {
    if (mode === 'points') {
      const pts = itemPoints(groups.map(g => g.guesses[j]), it.price, st);
      groups.forEach((g, i) => { g.score[j] = pts[i]; });
    } else groups.forEach(g => { g.score[j] = it.price == null ? null : g.missing[j] ? penalty : g.pct[j]; });
  });
  return { title: (st.title || '').trim() || 'THE PRICE IS RIGHT', subtitle: (st.subtitle || '').trim(), mode, penalty, countdown,
    points: pointsList(st.points), exactBonus: num(st.exactBonus) || 0, noOver: !!st.noOver,
    example, tiebreaker, items, groups };
}

const imgSrc = name => !name ? '' : /^(data:|https?:|blob:)/i.test(name) ? name : 'images/' + encodeURIComponent(name);

return { KEY, BUILTIN_IMAGES, TYPES, DEFAULT_SETTINGS, uid, num, sample, normalize, load, save, derive, itemPoints, pctOff, imgSrc };
})();
