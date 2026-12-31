// Verbindung zum gemeinsamen Server, ohne Oberfläche. Der Stand liegt unter einem eigenen
// Schlüssel, damit auch der Trainingsplan (gleiche Adresse, gleicher Speicher) ihn nutzen kann.
//   base   zuletzt vom Server gemeldete Liste      wait   eigene Änderungen, die er noch nicht bestätigt hat
// Zu sehen ist immer base mit wait darauf. So geht ohne Netz alles sofort weiter.
import { change, visible } from './list-data.js';
import { changeStock } from './stock-data.js';

const SERVER = 'https://vorrat.einmoritz.workers.dev', KEY = 'vorrat-gemeinsam';
const PING = 25e3, REMOVED = 4001, BATCH = 100;

export let home = read(); // { house, token, me, letter, base, stock, wait, devices } oder null
let listeners = [], ws = null, sent = new Set(), retry = 0, timer, alive, waiting = {};

function read() {
  try { const h = JSON.parse(localStorage.getItem(KEY)); return h?.token ? h : null; } catch { return null; }
}
let stored = true;
function write() {
  try { if (home) localStorage.setItem(KEY, JSON.stringify(home)); else localStorage.removeItem(KEY); stored = true; } catch { stored = false; }
}
// Vorrat und Trainingsplan können gleichzeitig offen sein: vor jedem Schreiben den Stand des anderen übernehmen
function reread() {
  const h = stored && read();
  if (h && h.token === home?.token) { home = h; return mend(); }
}
// Dabei kann eine App die andere mit einem alten Stand überschreiben. Was von hier kommt, weiß dieses Fenster besser:
// Unbestätigtes bleibt vorgemerkt, Bestätigtes bleibt weg. Liefert, ob etwas zu berichtigen war.
const own = new Map(), done = new Set();
function mend() {
  const there = new Set(home.wait.map(c => c.n)), lost = [...own.values()].filter(c => !there.has(c.n));
  const wait = home.wait.filter(c => !done.has(c.n)).concat(lost), changed = lost.length > 0 || wait.length !== home.wait.length;
  home.wait = wait;
  return changed;
}
export const newId = () => [...crypto.getRandomValues(new Uint8Array(10))].map(b => b.toString(16).padStart(2, '0')).join('');
export const online = () => ws?.readyState === 1;
export const onSync = fn => listeners.push(fn); // fn('list' | 'devices' | 'removed', letzter Stand { list, stock })
const emit = (what, last) => listeners.forEach(fn => fn(what, last));

export function sharedList() {
  const rows = home.base.map(r => ({ ...r }));
  home.wait.forEach(c => c.t || change(rows, c, home.letter));
  return visible(rows);
}
export function sharedStock() {
  const db = { goods: [], moves: [], known: { ...home.names } };
  for (const { moves, ...g } of home.stock || []) { db.goods.push(g); db.moves.push(...moves.map(m => ({ ...m }))); }
  home.wait.forEach(c => c.t && changeStock(db, c, home.letter));
  return db;
}
export function send(changes) {
  reread();
  const mine = changes.map(c => ({ n: newId(), ...c }));
  mine.forEach(c => own.set(c.n, c));
  home.wait.push(...mine);
  write(); flush(); connect();
}
function flush() {
  if (!online()) return;
  const next = home.wait.filter(c => !sent.has(c.n));
  for (let i = 0; i < next.length; i += BATCH) ws.send(JSON.stringify({ changes: next.slice(i, i + BATCH) }));
  next.forEach(c => sent.add(c.n));
}

/* ---------- Koppeln ---------- */
async function post(path, body) {
  let res, data;
  try {
    res = await fetch(SERVER + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    data = await res.json();
  } catch { throw new Error('Keine Verbindung zum Server'); }
  if (!res.ok) throw new Error(data.error);
  return data;
}
const kind = () => /iPad|Tablet/.test(navigator.userAgent) || (/Android/.test(navigator.userAgent) && !/Mobile/.test(navigator.userAgent)) ? 'Tablet'
  : /Android|iPhone/.test(navigator.userAgent) ? 'Handy' : 'Computer';

// Ohne Code entsteht ein neuer Haushalt. Die eigene Liste kommt mit; steht etwas auf beiden, bleibt ein Eintrag.
export async function pair(letter, code, list, stock) {
  const access = await post(code ? '/join' : '/create', { letter, kind: kind(), code });
  home = { ...access, base: [], stock: [], devices: [], wait: [] };
  send([...list.filter(x => !code || !x.done).map(({ name, qty, done, added }) => ({ id: newId(), put: { name: name.slice(0, 80), qty, done, ...(added && { added }) } })), ...stock]);
}
// Eine Frage an den Server, seine Antwort trägt denselben Namen
function request(name, value) {
  if (!online()) return Promise.reject(new Error('Keine Verbindung zum Server'));
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('Keine Antwort vom Server')), 8e3);
    waiting[name] = m => { clearTimeout(t); delete waiting[name]; resolve(m); };
    ws.send(JSON.stringify({ [name]: value }));
  });
}
export const requestCode = () => request('code', true);
// Benachrichtigungen: Ausweis des Servers holen, Adresse dieses Geräts hinterlegen (null = abmelden)
export const pushKey = async () => (await request('key', true)).key;
export const setPush = async to => (await request('push', to)).push;
export function removeDevice(id) {
  if (!online()) return false;
  ws.send(JSON.stringify({ remove: id }));
  return true;
}
export function leave() {
  removeDevice(home.me);
  forget();
}
function forget() { disconnect(); own.clear(); home = null; write(); }

/* ---------- Verbindung ---------- */
function disconnect() {
  clearTimeout(timer); clearTimeout(alive);
  const old = ws; ws = null;
  if (old) { old.onopen = old.onmessage = old.onclose = null; old.close(); }
}
export function connect() {
  if (!home || ws) return;
  clearTimeout(timer);
  sent = new Set();
  const s = ws = new WebSocket(SERVER.replace('http', 'ws') + '/ws', ['vorrat', `${home.house}.${home.token}`]);
  s.onopen = () => { flush(); beat(); emit('devices'); };
  s.onmessage = e => {
    clearTimeout(alive);
    if (e.data !== 'pong') take(JSON.parse(e.data));
  };
  s.onclose = e => {
    clearTimeout(alive); clearTimeout(timer); ws = null;
    if (e.code === REMOVED) { const last = { list: sharedList(), stock: sharedStock() }; forget(); return emit('removed', last); }
    emit('devices');
    if (!document.hidden) timer = setTimeout(connect, Math.min(60e3, 1e3 * 2 ** retry++));
  };
}
// Mobilnetze lassen Verbindungen still sterben: regelmäßig anklopfen, ohne Antwort neu aufbauen
function beat() {
  clearTimeout(timer); clearTimeout(alive);
  if (!online() || document.hidden) return;
  ws.send('ping');
  alive = setTimeout(() => { disconnect(); connect(); }, 6e3);
  timer = setTimeout(beat, PING);
}
function take(m) {
  retry = 0;
  if (m.code) return waiting.code?.(m);
  if (m.key) return waiting.key?.(m);
  reread();
  if (m.push !== undefined) { home.push = m.push; if (!m.whole) { write(); return waiting.push?.(m); } }
  if (m.letter) home.letter = m.letter;
  if (m.devices) home.devices = m.devices;
  if (m.list) home.base = m.list;
  if (m.names) home.names = m.whole ? m.names : { ...home.names, ...m.names };
  if (m.gone) home.stock = home.stock.filter(g => !m.gone.includes(g.id));
  if (m.stock) {
    const fresh = new Set(m.stock.map(g => g.id));
    home.stock = [...(m.whole ? [] : (home.stock || []).filter(g => !fresh.has(g.id))), ...m.stock];
  }
  if (m.ok) {
    const ok = new Set(m.ok);
    m.ok.forEach(n => { done.add(n); own.delete(n); });
    home.wait = home.wait.filter(c => !ok.has(c.n));
    // Der Server hat Einträge zusammengelegt: wartende Änderungen meinen jetzt den gemeinsamen
    for (const c of new Set([...home.wait, ...own.values()])) {
      c.id = m.alias[c.id] || c.id;
      if (c.put?.good) c.put.good = m.alias[c.put.good] || c.put.good;
      if (c.join) c.join = m.alias[c.join] || c.join;
    }
  }
  write();
  emit(m.list || m.stock || m.names || m.ok ? 'list' : 'devices');
}

if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    if (document.hidden || !home) return;
    if (ws) beat(); else { retry = 0; connect(); }
  });
  addEventListener('online', () => { if (home) { disconnect(); retry = 0; connect(); } });
  // Dieselbe App in einem zweiten Fenster hat etwas geändert
  addEventListener('storage', e => {
    if (e.key !== KEY) return;
    const old = home;
    home = read();
    if (old?.token !== home?.token) { own.clear(); disconnect(); connect(); } else if (home && mend()) write();
    emit(home ? 'list' : 'removed');
  });
}
