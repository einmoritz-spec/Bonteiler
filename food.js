// Vorschläge der Tastatur, ohne Oberfläche: welche Lebensmittel zu den getippten Buchstaben passen und
// was wohl als Nächstes gebraucht wird. Gelernt wird aus Bons, aus der Liste und aus dem, was man antippt.
// Gelernt (state.words): { id: { name, n, at, log: [wann], q: [Mengen], t: { getippt: Treffer }, next: { id: Häufigkeit }, off } }
// Zeiten sind Ortszeit, „2026-12-31T18:05“; bei Bons ohne Uhrzeit nur der Tag.
import { guessCategory } from './categories.js';
import { productId } from './data.js';
import { BASE } from './words.js';

const HALF = 60, KEEP = 400, LOG = 12; // nach 60 Tagen zählt ein Kauf halb; so viele Wörter und Zeitpunkte bleiben
const days = (from, to) => Math.max(0, (Date.parse(to) - Date.parse(from)) / 864e5) || 0;
const fade = (n, from, to) => n * 0.5 ** (days(from, to) / HALF);
const guess = name => guessCategory({ raw: name, name });
const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));

// „Brötchen“, „Broetchen“ und „Brotchen“ sind dasselbe
export const fold = s => s.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/ß/g, 'ss')
  .replace(/([aou])e/g, '$1').replace(/[^a-z0-9%]+/g, ' ').trim();

/* ---------- Lernen ---------- */
export function learn(words, name, { typed = '', prev = '', qty = 1, now }) {
  const id = productId(name), w = words[id] ||= { n: 0, at: now };
  Object.assign(w, { name: w.name || name, n: fade(w.n, w.at, now) + 1, at: now, log: [...w.log || [], now].slice(-LOG), q: [...w.q || [], qty].slice(-5) });
  delete w.off;
  const key = fold(typed).slice(0, 3);
  if (key) (w.t ||= {})[key] = (w.t[key] || 0) + 1;
  const before = words[prev];
  if (before && prev !== id) (before.next ||= {})[id] = (before.next[id] || 0) + 1;
  prune(words, now);
}
// Menge nach dem Eintragen noch geändert: die letzte zählt
export function relearnQty(words, name, qty) {
  const w = words[productId(name)];
  if (w?.q?.length) w.q[w.q.length - 1] = qty;
}
// Was der andere auf die Liste setzt, kennt die Tastatur danach auch, samt Zeitpunkt
export function absorb(words, list, now) {
  let any = false;
  for (const { name, added = now } of list) {
    const w = words[productId(name)];
    if (w && (w.off || days(w.at, added) < .01)) continue; // schon gezählt, auch das eigene Eintragen
    words[productId(name)] = { ...w, name: w?.name || name, n: (w ? fade(w.n, w.at, added) : 0) + .5, at: added, log: [...w?.log || [], added].slice(-LOG) };
    any = true;
  }
  if (any) prune(words, now);
  return any;
}
export function forget(words, name, now) {
  words[productId(name)] = { name, n: 0, at: now, off: true };
}
function prune(words, now) {
  const all = Object.entries(words);
  if (all.length <= KEEP) return;
  all.sort((a, b) => fade(b[1].n, b[1].at, now) - fade(a[1].n, a[1].at, now)).slice(KEEP).forEach(([id]) => delete words[id]);
}

/* ---------- Wortschatz ---------- */
// Eigene Artikel zuerst, dann der Grundwortschatz. p = Artikel aus den Bons (für Preis und Kategorie),
// s = wie gut er gerade jetzt passt, why = warum, qty = übliche Menge
export function vocabulary(products, words, now) {
  const map = new Map();
  for (const p of products) map.set(p.id, { id: p.id, name: p.name, cat: p.cat, p, own: true, n: p.buys.reduce((s, b) => s + fade(1, b.date, now), 0) });
  for (const [id, w] of Object.entries(words)) {
    if (w.off) { map.set(id, null); continue; }
    const v = map.get(id) || { id, name: w.name, cat: guess(w.name), own: true, n: 0 };
    map.set(id, { ...v, n: v.n + fade(w.n, w.at, now), t: w.t, w });
  }
  for (const v of map.values()) if (v) Object.assign(v, moment(v, now), { qty: usual(v) });
  for (const name of BASE) if (!map.has(productId(name))) map.set(productId(name), { id: productId(name), name, cat: guess(name), own: false, n: 0, s: 0, qty: 1 });
  const all = [...map.values()].filter(Boolean);
  for (const v of all) v.key = fold(v.name); // einmal rechnen, beim Tippen zählt jede Millisekunde
  return all;
}

// Übliche Menge: was bei den letzten Malen meistens war, sonst 1
function usual(v) {
  const list = v.w?.q?.length > 1 ? v.w.q : [...v.w?.q || [], ...(v.p?.buys || []).slice(0, 5).map(b => b.item.qty)].filter(q => Number.isInteger(q));
  const count = new Map();
  for (const q of list) count.set(q, (count.get(q) || 0) + 1);
  const [q, n] = [...count].sort((a, b) => b[1] - a[1])[0] || [1, 0];
  return n > 1 && n / list.length >= .6 ? clamp(q, 1, 99) : 1;
}

const WEEKDAYS = ['sonntags', 'montags', 'dienstags', 'mittwochs', 'donnerstags', 'freitags', 'samstags'];
const weekday = t => new Date(t.slice(0, 10) + 'T12:00').getDay();
const hour = t => t.length > 10 ? +t.slice(11, 13) + t.slice(14, 16) / 60 : null;
const dayPart = h => h < 5 ? 'nachts' : h < 11 ? 'morgens' : h < 14 ? 'mittags' : h < 18 ? 'nachmittags' : h < 23 ? 'abends' : 'nachts';
const apart = (a, b) => { const d = Math.abs(a - b); return Math.min(d, 24 - d); };

// Wie gut passt ein Artikel zu diesem Moment? Häufigkeit × wieder fällig × passender Wochentag und passende Uhrzeit
function moment(v, now) {
  const log = v.w?.log || [], buys = (v.p?.buys || []).map(b => b.date + (b.bon?.time ? `T${b.bon.time}` : ''));

  // Fällig: übliche Pause zwischen zwei Malen. Eintragen und der Einkauf kurz danach sind ein Mal.
  const all = [...log, ...buys].sort(), starts = [];
  for (const t of all) if (!starts.length || days(starts.at(-1), t) > 1.6) starts.push(t);
  const gaps = starts.slice(-9).map((t, i, a) => i ? days(a[i - 1], t) : 0).slice(1).sort((a, b) => a - b);
  const pause = gaps.length ? Math.max(1, gaps[gaps.length >> 1]) : 7;
  const since = all.length ? days(all.at(-1), now) : 7;
  const due = clamp((since / pause - .3) / .6, 0, gaps.length ? 1.1 : .8);

  // Rhythmus: Eintragen zählt voll, der Einkauf selbst nur etwas. Erst mehrere Male ergeben ein Muster.
  const day = weekday(now), h = hour(now) ?? 12;
  const sameDay = t => weekday(t) === day, sameHour = t => apart(hour(t), h) <= 2.5;
  const share = (test, list, weight) => list.reduce((s, t) => s + (test(t) ? weight : 0), 0);
  const timed = buys.filter(t => hour(t) !== null);
  const byDay = (share(sameDay, log, 1) + share(sameDay, buys, .35) + 1) / (log.length + buys.length * .35 + 7) * 7;
  const byHour = (share(sameHour, log, 1) + share(sameHour, timed, .15) + 1) / (log.length + timed.length * .15 + 4.8) * 4.8;
  const rhythm = clamp(Math.sqrt(byDay * byHour), .5, 2.5);

  const seen = log.length > 2 ? log : buys, often = (test, list, min) => { const n = list.filter(test).length; return n > 2 && n / list.length >= min; };
  const why = due < .5 ? '' : often(sameDay, seen, .6) ? `meist ${WEEKDAYS[day]}` : often(sameHour, log, .7) ? `meist ${dayPart(h)}`
    : due >= 1 && gaps.length > 1 ? 'wieder dran' : '';
  return { s: Math.log2(1 + v.n) * due * rhythm, due, why };
}

/* ---------- Beim Tippen ---------- */
// Nachbartasten: links, rechts und die Reihe darüber und darunter
const ROWS = ['qwertzuiop', 'asdfghjkl', 'yxcvbnm'];
const at = c => { for (let r = 0; r < 3; r++) { const x = ROWS[r].indexOf(c); if (x >= 0) return [r, x + [0, .3, 1.5][r]]; } };
const near = (a, b) => { const p = at(a), q = at(b); return !!p && !!q && Math.abs(p[0] - q[0]) <= 1 && Math.abs(p[1] - q[1]) <= 1.25; };

// Wie viel müsste man ändern, damit das Wort mit der Eingabe beginnt? Nachbartaste oder z statt y zählt nur halb.
function slip(q, word) {
  let before = [], row = Array.from({ length: word.length + 1 }, (_, j) => j);
  for (let i = 1; i <= q.length; i++) {
    const next = [i];
    for (let j = 1; j <= word.length; j++) {
      const a = q[i - 1], b = word[j - 1];
      const swap = a === b ? 0 : near(a, b) || (a + b).match(/^(yz|zy)$/) ? .5 : 1;
      next[j] = Math.min(row[j - 1] + swap, row[j] + 1, next[j - 1] + 1);
      if (i > 1 && j > 1 && a === word[j - 2] && q[i - 2] === b) next[j] = Math.min(next[j], before[j - 2] + .5);
    }
    before = row; row = next;
  }
  return Math.min(...row.slice(Math.max(1, q.length - 1)));
}

// Treffer: 6 ganzer Name · 3 Namensanfang · 2,5 Wortanfang (auch mehrere Wörter: „airf br“) · 0,5 mitten im Wort · 0 keiner
function fit(q, name) {
  if (name.startsWith(q)) return name === q ? 6 : 3;
  const words = name.split(' ');
  if (q.split(' ').every(x => words.some(w => w.startsWith(x)))) return 2.5;
  return name.includes(q) ? .5 : 0;
}
const habit = v => (v.own ? 1 : 0) + Math.min(2, Math.log2(1 + v.n) * .7) + Math.min(.8, v.s * .3);

export function predict(vocab, text, limit = 8) {
  const q = fold(text);
  if (!q) return [];
  const hits = vocab.map(v => {
    const f = fit(q, v.key);
    if (f < 1 && q.length < (v.own ? 3 : 4)) return null; // „eis“ soll nicht Hackfleisch finden
    // Genau so geschrieben („Käse“ bei „kä“) schlägt nur ähnlich Geschriebenes („Kaffee“)
    const exact = v.name.toLowerCase().includes(text.trim().toLowerCase()) ? .4 : 0;
    return f > 0 && { v, s: f + exact + habit(v) + Math.min(3, v.t?.[q.slice(0, 3)] || 0) };
  }).filter(Boolean);
  // Vertippt? Erst dann suchen, wenn fast nichts passt
  if (hits.length < 3 && q.length > 2) {
    const have = new Set(hits.map(h => h.v)), most = q.length > 3 ? 1 : .5;
    for (const v of vocab) if (!have.has(v)) {
      const d = Math.min(slip(q, v.key), ...v.key.split(' ').map(w => slip(q, w)));
      if (d <= most) hits.push({ v, s: -4 * d + habit(v) / 2 });
    }
  }
  return hits.sort((a, b) => b.s - a.s || a.v.name.length - b.v.name.length).slice(0, limit).map(h => h.v);
}

/* ---------- Ohne Eingabe ---------- */
// Was passt gerade jetzt? Dazu, was meist zusammen mit dem letzten Eintrag kommt. Gerade erst Gekauftes
// und was noch im Vorrat ist (have) steht ganz hinten.
export function nextUp(vocab, words, { prev = '', skip, have = new Set(), limit = 8 }) {
  const last = vocab.find(v => v.id === prev), after = words[prev]?.next || {};
  const bons = new Set(last?.p?.buys.map(b => b.bon));
  const follow = Object.values(after).reduce((s, n) => s + n, 0);
  const rate = v => {
    const n = after[v.id] || 0, pair = follow ? 3 * n / (follow + 1) : 0;
    const same = bons.size > 1 ? new Set(v.p?.buys.map(b => b.bon).filter(b => bons.has(b))).size / bons.size : 0;
    const why = have.has(v.id) ? '' : n > 1 && n / follow >= .4 ? `passt zu ${last?.name || words[prev].name}` : v.why;
    return { v: { ...v, why }, s: have.has(v.id) ? v.s / 100 : v.s + (pair + same) * Math.min(1, v.due) };
  };
  const open = vocab.filter(v => !skip.has(v.id) && v.cat !== 'wohnen');
  const own = open.filter(v => v.own || have.has(v.id)).map(rate).sort((a, b) => b.s - a.s);
  const good = own.filter(x => x.s > .15).map(x => x.v), rest = own.filter(x => x.s <= .15).map(x => x.v);
  // Wer gestern Bio Eier gekauft hat, braucht auch keine „Eier“
  const covered = vocab.filter(v => v.own && (skip.has(v.id) || have.has(v.id) || v.due < .3)).map(v => v.key);
  const base = open.filter(v => !v.own && !have.has(v.id) && !covered.some(n => n.includes(v.key)));
  return [...good, ...base.slice(0, Math.max(0, limit - good.length)), ...rest].slice(0, limit);
}
