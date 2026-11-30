/* The Number Is Right — shared helpers for the host screen and the phones.
   Networking: the host's browser IS the game server. Phones connect to it peer-to-peer (WebRTC) through
   the free public PeerJS lobby server, using the game code. Add ?local=1 to test in one browser (tabs). */
window.NIR = (() => {
'use strict';
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const newCode = (n = 5) => Array.from(crypto.getRandomValues(new Uint8Array(n)), b => CODE_CHARS[b % CODE_CHARS.length]).join('');
const cleanCode = s => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const same = (a, b) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();

// ---------------------------------------------------------------- units & numbers
const isPeso = u => /^(₱|php|peso|pesos|p)$/i.test((u || '').trim());
const isTime = u => /^(time|screen time|mins?|minutes|hh?:mm)$/i.test((u || '').trim());
const peso = n => n == null ? '—' : '₱' + Number(n).toLocaleString('en-PH',
  { minimumFractionDigits: Number.isInteger(n) ? 0 : 2, maximumFractionDigits: 2 });
function fmt(unit, n) {
  if (n == null) return '—';
  if (isPeso(unit)) return peso(n);
  if (isTime(unit)) { const t = Math.round(n), h = Math.floor(t / 60), m = t % 60; return h ? `${h}h ${String(m).padStart(2, '0')}m` : `${m}m`; }
  return Number(n).toLocaleString('en-PH', { maximumFractionDigits: 2 });
}
const unitWord = u => isPeso(u) || isTime(u) || !u || u === '#' ? '' : u;
const fmtU = (unit, n) => n == null ? '—' : fmt(unit, n) + (unitWord(unit) ? ' ' + unitWord(unit) : '');

// "1,250" "₱1.2k" "3m" -> number
function parseNum(s) {
  if (s == null) return null;
  if (typeof s === 'number') return isFinite(s) ? s : null;
  let t = String(s).trim().toLowerCase().replace(/php|pesos?|₱|,|\s/g, '');
  if (!t) return null;
  let mult = 1;
  if (/k$/.test(t)) { mult = 1e3; t = t.slice(0, -1); } else if (/m$/.test(t)) { mult = 1e6; t = t.slice(0, -1); }
  if (!/^-?(\d+\.?\d*|\.\d+)$/.test(t)) return null;
  return Math.round(parseFloat(t) * mult * 100) / 100;
}
// "6:52" "6h 52m" "6h" "45m" "412" (minutes) -> minutes
function toMinutes(s) {
  if (s == null) return null;
  if (typeof s === 'number') return isFinite(s) ? s : null;
  const t = String(s).trim().toLowerCase();
  if (!t) return null;
  let m = t.match(/^(\d+):(\d{1,2})$/);
  if (m) return +m[1] * 60 + +m[2];
  m = t.match(/^(?:(\d+(?:\.\d+)?)\s*h(?:rs?|ours?)?)?\s*(?:(\d+)\s*m(?:ins?|inutes?)?)?$/);
  if (m && (m[1] || m[2])) return Math.round(+(m[1] || 0) * 60 + +(m[2] || 0));
  return /^\d+(\.\d+)?$/.test(t) ? parseFloat(t) : null;
}
const parseValue = (unit, s) => isTime(unit) ? toMinutes(s) : parseNum(s);
const unitHint = u => isTime(u) ? 'e.g. 6:52 or 6h 52m' : isPeso(u) ? 'e.g. 1,450' : 'a number';

// ---------------------------------------------------------------- pictures
function shrinkImage(file, max = 1000, q = .8) {
  return new Promise((res, rej) => {
    const url = URL.createObjectURL(file), img = new Image();
    img.onload = () => {
      const s = Math.min(1, max / Math.max(img.width, img.height)), c = document.createElement('canvas');
      c.width = Math.round(img.width * s); c.height = Math.round(img.height * s);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url); res(c.toDataURL('image/jpeg', q));
    };
    img.onerror = () => { URL.revokeObjectURL(url); rej(new Error('That file is not a picture.')); };
    img.src = url;
  });
}

// ---------------------------------------------------------------- tiny IndexedDB key/value store
const db = (() => {
  let p;
  const open = () => p || (p = new Promise((res, rej) => {
    const r = indexedDB.open('number-is-right', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('kv');
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  }));
  const tx = (mode, fn) => open().then(d => new Promise((res, rej) => {
    const t = d.transaction('kv', mode), q = fn(t.objectStore('kv'));
    t.oncomplete = () => res(q && q.result); t.onerror = () => rej(t.error);
  }));
  return { get: k => tx('readonly', s => s.get(k)), set: (k, v) => tx('readwrite', s => s.put(v, k)), del: k => tx('readwrite', s => s.delete(k)) };
})();
const ls = {
  get: k => { try { return localStorage.getItem(k); } catch (e) { return null; } },
  set: (k, v) => { try { localStorage.setItem(k, v); } catch (e) {} },
  del: k => { try { localStorage.removeItem(k); } catch (e) {} },
};

// ---------------------------------------------------------------- connections
const isLocal = () => /[?&]local=1\b/.test(location.search);
const hostPeerId = code => 'number-is-right-' + code.toLowerCase();
const PEER_OPTS = { debug: 1, config: { iceServers: [
  { urls: 'stun:stun.l.google.com:19302' }, { urls: 'stun:stun1.l.google.com:19302' }, { urls: 'stun:stun.cloudflare.com:3478' }] } };

/* Host side. h = { onConnect(id), onData(id, msg), onClose(id), onStatus(text, ok) } */
function hostLink(code, h) {
  if (isLocal()) {
    const bc = new BroadcastChannel('nir-' + code), known = new Set();
    bc.onmessage = e => {
      const m = e.data; if (!m || m.to !== 'host') return;
      if (m.kind === 'close') { known.delete(m.from); h.onClose(m.from); return; }
      if (!known.has(m.from)) { known.add(m.from); h.onConnect(m.from); }
      if (m.data) h.onData(m.from, m.data);
    };
    setTimeout(() => h.onStatus('Local test mode · phones must be tabs in this browser', true));
    return { send: (id, data) => bc.postMessage({ to: id, from: 'host', data }), close: () => bc.close() };
  }
  const conns = new Map();
  let peer, dead = false, retry;
  const again = ms => { clearTimeout(retry); retry = setTimeout(start, ms); };
  function start() {
    if (dead) return;
    if (typeof Peer === 'undefined') { h.onStatus('Could not load the connection library (PeerJS). Check the internet connection.', false); again(5000); return; }
    h.onStatus('Opening the lobby…', false);
    peer = new Peer(hostPeerId(code), PEER_OPTS);
    peer.on('open', () => h.onStatus('Online · phones can join with the code', true));
    peer.on('connection', c => {
      c.on('open', () => { conns.set(c.connectionId, c); h.onConnect(c.connectionId); });
      c.on('data', d => h.onData(c.connectionId, d));
      c.on('close', () => { if (conns.get(c.connectionId) === c) { conns.delete(c.connectionId); h.onClose(c.connectionId); } });
      c.on('error', () => {});
    });
    peer.on('disconnected', () => {
      if (dead || peer.destroyed) return;
      h.onStatus('Lost the lobby server · reconnecting… (players already in can keep playing)', false);
      setTimeout(() => { try { if (!peer.destroyed && peer.disconnected) peer.reconnect(); } catch (e) {} }, 2000);
    });
    peer.on('error', err => {
      const t = err.type;
      if (t === 'unavailable-id') { h.onStatus('This game code is still held by an old tab · retrying…', false); peer.destroy(); again(4000); }
      else if (['network', 'server-error', 'socket-error', 'socket-closed', 'browser-incompatible'].includes(t)) {
        h.onStatus(`Can't reach the lobby server (${t}) · retrying…`, false); peer.destroy(); again(5000);
      } else if (t !== 'peer-unavailable') h.onStatus('Connection problem: ' + t, false);
    });
  }
  start();
  return {
    send: (id, data) => { const c = conns.get(id); if (c && c.open) try { c.send(data); } catch (e) {} },
    close: () => { dead = true; clearTimeout(retry); try { peer && peer.destroy(); } catch (e) {} },
  };
}

/* Phone side. h = { onOpen(), onData(msg), onClose(), onStatus(text, ok) }. Reconnects by itself. */
function playerLink(code, h) {
  if (isLocal()) {
    const me = 'tab-' + uid(), bc = new BroadcastChannel('nir-' + code);
    bc.onmessage = e => { const m = e.data; if (m && m.to === me) h.onData(m.data); };
    addEventListener('pagehide', () => bc.postMessage({ to: 'host', from: me, kind: 'close' }));
    setTimeout(() => h.onOpen(), 30);
    return { send: data => bc.postMessage({ to: 'host', from: me, data }), reconnect: () => h.onOpen(), close: () => bc.close() };
  }
  let peer, conn = null, dead = false, timer;
  const later = ms => { clearTimeout(timer); timer = setTimeout(connect, ms); };
  function connect() {
    if (dead) return;
    if (typeof Peer === 'undefined') { h.onStatus('Could not load the connection library. Check your internet.', false); later(4000); return; }
    if (!peer || peer.destroyed) {
      h.onStatus('Connecting…', false);
      peer = new Peer(PEER_OPTS);
      peer.on('open', dial);
      peer.on('disconnected', () => { if (!dead && !peer.destroyed) try { peer.reconnect(); } catch (e) {} });
      peer.on('error', err => {
        if (err.type === 'peer-unavailable') h.onStatus('Game not found. Is the code right and the host screen open?', false);
        else h.onStatus('Connection problem (' + err.type + ') · retrying…', false);
        if (['network', 'server-error', 'socket-error', 'socket-closed'].includes(err.type)) { try { peer.destroy(); } catch (e) {} }
        later(3500);
      });
      return;
    }
    if (peer.disconnected) { try { peer.reconnect(); } catch (e) {} later(3000); return; }
    dial();
  }
  function dial() {
    if (dead || (conn && conn.open)) return;
    h.onStatus('Joining game ' + code + '…', false);
    const c = conn = peer.connect(hostPeerId(code), { reliable: true });
    const to = setTimeout(() => { if (!c.open) { try { c.close(); } catch (e) {} if (conn === c) conn = null; later(1000); } }, 9000);
    c.on('open', () => { clearTimeout(to); if (conn === c) h.onOpen(); });
    c.on('data', d => { if (conn === c) h.onData(d); });
    c.on('close', () => { if (conn === c) { conn = null; h.onClose(); later(1500); } });
    c.on('error', () => {});
  }
  connect();
  return {
    send: d => { if (conn && conn.open) try { conn.send(d); } catch (e) {} },
    reconnect: () => { const c = conn; conn = null; try { c && c.close(); } catch (e) {} later(200); },
    close: () => { dead = true; clearTimeout(timer); try { peer && peer.destroy(); } catch (e) {} },
  };
}

// Question ideas for the phone (first person: the TV shows "ABOUT: <name>")
const IDEAS = [
  ['How many unread emails do I have right now?', 'unread'],
  ['How many unread chats do I have right now?', 'unread'],
  ['What is my phone screen time today?', 'time'],
  ['How much was my most expensive impulse buy this year?', '₱'],
  ['How many photos are in my camera roll?', 'photos'],
  ['How many pairs of shoes do I own?', 'pairs'],
  ['How many Grab / Foodpanda orders did I make last month?', 'orders'],
  ['How much did I pay for this? (show it!)', '₱'],
  ['How many times have I said "grabe" today?', 'times'],
  ['How many tabs are open on my phone browser?', 'tabs'],
  ['How many steps did I walk today?', 'steps'],
  ['How much was my most expensive pasalubong ever?', '₱'],
];

return { newCode, cleanCode, uid, esc, same, isPeso, isTime, peso, fmt, fmtU, unitWord, parseNum, toMinutes, parseValue, unitHint,
         shrinkImage, db, ls, isLocal, hostLink, playerLink, IDEAS };
})();
