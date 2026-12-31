// Verbindung zum gemeinsamen Server, ohne Oberfläche. Der Stand liegt unter einem eigenen
// Schlüssel, damit auch der Trainingsplan (gleiche Adresse, gleicher Speicher) ihn nutzen kann.
//   base   zuletzt vom Server gemeldete Liste      wait   eigene Änderungen, die er noch nicht bestätigt hat
// Zu sehen ist immer base mit wait darauf. So geht ohne Netz alles sofort weiter.
import { change, visible } from './list-data.js';

const SERVER = 'https://vorrat.einmoritz.workers.dev', KEY = 'vorrat-gemeinsam';
const PING = 25e3, REMOVED = 4001, BATCH = 100;

export let home = read(); // { house, token, me, letter, base, wait, devices } oder null
let listeners = [], ws = null, sent = new Set(), retry = 0, timer, alive, waitingForCode = null;

function read() {
  try { const h = JSON.parse(localStorage.getItem(KEY)); return h?.token ? h : null; } catch { return null; }
}
function write() {
  try { if (home) localStorage.setItem(KEY, JSON.stringify(home)); else localStorage.removeItem(KEY); } catch {}
}
export const newId = () => [...crypto.getRandomValues(new Uint8Array(10))].map(b => b.toString(16).padStart(2, '0')).join('');
export const online = () => ws?.readyState === 1;
export const onSync = fn => listeners.push(fn); // fn('list' | 'devices' | 'removed', letzte Liste)
const emit = (what, list) => listeners.forEach(fn => fn(what, list));

export function sharedList() {
  const rows = home.base.map(r => ({ ...r }));
  home.wait.forEach(c => change(rows, c, home.letter));
  return visible(rows);
}
export function send(changes) {
  home.wait.push(...changes.map(c => ({ n: newId(), ...c })));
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
export async function pair(letter, code, list) {
  const access = await post(code ? '/join' : '/create', { letter, kind: kind(), code });
  home = { ...access, base: [], devices: [], wait: [] };
  send(list.filter(x => !code || !x.done).map(({ name, qty, done, added }) => ({ id: newId(), put: { name: name.slice(0, 80), qty, done, ...(added && { added }) } })));
}
export function requestCode() {
  if (!online()) return Promise.reject(new Error('Keine Verbindung zum Server'));
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('Keine Antwort vom Server')), 8e3);
    waitingForCode = m => { clearTimeout(t); waitingForCode = null; resolve(m); };
    ws.send('{"code":true}');
  });
}
export function removeDevice(id) {
  if (!online()) return false;
  ws.send(JSON.stringify({ remove: id }));
  return true;
}
export function leave() {
  removeDevice(home.me);
  forget();
}
function forget() { disconnect(); home = null; write(); }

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
    if (e.code === REMOVED) { const list = sharedList(); forget(); return emit('removed', list); }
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
  if (m.code) return waitingForCode?.(m);
  if (m.letter) home.letter = m.letter;
  if (m.devices) home.devices = m.devices;
  if (m.list) home.base = m.list;
  if (m.ok) {
    const ok = new Set(m.ok);
    home.wait = home.wait.filter(c => !ok.has(c.n));
    // Der Server hat Einträge zusammengelegt: wartende Änderungen meinen jetzt den gemeinsamen
    for (const c of home.wait) c.id = m.alias[c.id] || c.id;
  }
  write();
  emit(m.list ? 'list' : 'devices');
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
    if (old?.token !== home?.token) { disconnect(); connect(); }
    emit(home ? 'list' : 'removed');
  });
}
