import { norm } from './categories.js';

// Reine Rechenfunktionen für Archiv, Lebensmittel und Auswertung (ohne DOM, getestet in tests/).

// Anteil, den man selbst trägt: nichts zugeordnet = ganz, ½ = halb, Ganz = nichts
export const ownPrice = i => i.choice === 'sie' ? 0 : i.choice === 'halb' ? i.price / 2 : i.price;
export const shopOf = b => b.shop || 'REWE';

// Alle Artikel aller Bons als flache Liste. Was laut Bon-Summe fehlt, steht als eigene Zeile
// darin, damit die Auswertung genau die Bon-Summen ergibt.
export function entries(bons, catOf) {
  const out = [];
  for (const b of bons) {
    for (const i of b.items) out.push({
      bon: b, item: i, date: b.date, shop: shopOf(b), cat: catOf(i, shopOf(b)), name: i.name, price: i.price, own: ownPrice(i),
    });
    if (b.mismatch) out.push({
      bon: b, item: null, date: b.date, shop: shopOf(b), cat: 'sonstiges', name: 'Nicht erkannt', price: b.mismatch, own: b.mismatch,
    });
  }
  return out;
}

/* ---------- Lebensmittel ---------- */
export const productId = name => name.trim().toLowerCase();

// Preis je Stück bzw. je kg, ohne Pfand
export function unitPrice(i) {
  if (typeof i.qty === 'string') return i.unit ?? i.price;
  return (i.price - (i.pfand || 0)) / (i.qty || 1);
}

// Gleiche Namen gehören zusammen, auch wenn sie auf den Bons verschieden heißen (Umbenennen führt zusammen)
export function products(list) {
  const map = new Map();
  for (const e of list) {
    if (!e.item || e.item.coupon || e.cat === 'pfand') continue;
    const id = productId(e.name);
    let p = map.get(id);
    if (!p) map.set(id, p = { id, name: e.name, cat: e.cat, keys: new Set(), shops: new Set(), buys: [], total: 0, last: '' });
    p.keys.add(e.item.key); p.shops.add(e.shop); p.buys.push(e); p.total += e.price;
    if (e.date >= p.last) { p.last = e.date; p.cat = e.cat; }
  }
  for (const p of map.values()) p.buys.sort((a, b) => (b.date + (b.bon.time || '')).localeCompare(a.date + (a.bon.time || '')));
  return [...map.values()];
}
export const SORTS = {
  last: (a, b) => b.last.localeCompare(a.last) || a.name.localeCompare(b.name, 'de'),
  count: (a, b) => b.buys.length - a.buys.length || b.total - a.total,
  total: (a, b) => b.total - a.total,
  name: (a, b) => a.name.localeCompare(b.name, 'de'),
};

/* ---------- Einkaufsliste ---------- */
// „2 Milch“ oder „2x Milch“ → Menge 2. „7 Up“ und „5 Minuten Terrine“ bleiben heil, wenn der Artikel bekannt ist.
export function parseEntry(text, known = () => false) {
  const name = text.trim().replace(/\s+/g, ' ');
  const m = !known(productId(name)) && name.match(/^(\d{1,2})\s*[x×]?\s+(\S.*)$/i);
  return m && +m[1] ? { name: m[2], qty: +m[1] } : { name, qty: 1 };
}

// Voraussichtlicher Preis: Stückpreis des letzten Einkaufs, bei Gewichtsware der zuletzt gezahlte Betrag
const paid = e => typeof e.item.qty === 'string' ? e.price : unitPrice(e.item);
export const estimate = p => paid(p.buys[0]);

// Letzter Preis je Laden, günstigster zuerst
export function shopPrices(p) {
  const m = new Map();
  for (const e of p.buys) if (!m.has(e.shop)) m.set(e.shop, { shop: e.shop, date: e.date, price: paid(e) });
  return [...m.values()].sort((a, b) => a.price - b.price);
}

// Bekannte Artikel zur Eingabe: Namensanfang vor Wortanfang vor Wortmitte, dann nach Häufigkeit
export function suggest(list, text, limit = 6) {
  const q = norm(text.trim());
  if (!q) return [];
  const rank = p => { const n = norm(p.name); return n.startsWith(q) ? 0 : n.split(/[\s.\-\/]+/).some(w => w.startsWith(q)) ? 1 : n.includes(q) ? 2 : 3; };
  return list.map(p => ({ p, r: rank(p) })).filter(x => x.r < 3)
    .sort((a, b) => a.r - b.r || SORTS.count(a.p, b.p)).slice(0, limit).map(x => x.p);
}

// Passt ein gekaufter Artikel zu einem Listeneintrag? Gleicher Name immer. Sonst muss die Kategorie
// stimmen und jedes Wort vorkommen: ganz, im Plural oder als Ende eines längeren Worts
// („Tomaten“ → „Rispentomaten“, aber „Milch“ nicht → „Milchreis“ und nicht → „Milka Alpenmilch“).
export function matchesEntry(entry, item) {
  if (productId(entry.name) === productId(item.name)) return true;
  if (entry.cat !== item.cat) return false;
  const words = s => norm(s).split(/[^a-z0-9]+/).filter(Boolean);
  const have = words(item.name), want = words(entry.name);
  return want.length > 0 && want.every(w => have.some(h =>
    h === w || (w.length >= 4 && (h.endsWith(w) || (h.startsWith(w) && h.length <= w.length + 2)))));
}

// Einträge, die ein neuer Bon erledigt. Ältere Einkäufe als der Eintrag selbst zählen nicht.
export function bought(list, bon, catOfEntry, catOfItem) {
  const when = `${bon.date}T${bon.time || '23:59'}`;
  const items = bon.items.filter(i => !i.coupon && i.price > 0).map(i => ({ name: i.name, cat: catOfItem(i) }));
  return list.filter(x => !x.done && (x.added || '') <= when
    && items.some(i => matchesEntry({ name: x.name, cat: catOfEntry(x) }, i)));
}

// Schreibt einen Artikel auf die Liste. Schon drauf: Menge erhöhen; war er abgehakt, beginnt er neu.
// „added“ sagt dem Abgleich mit neuen Bons, ab wann der Artikel gebraucht wird.
export function putOnList(list, name, qty, at) {
  const old = list.find(x => productId(x.name) === productId(name));
  if (!old) list.push({ name, qty, done: false, added: at });
  else if (old.done) Object.assign(old, { qty, done: false, added: at });
  else old.qty += qty;
}

// Übernimmt, was im Widget passiert ist. Jede Nummer zählt nur einmal. Gibt zurück, ob etwas neu war.
export function applyOps(state, ops) {
  const fresh = ops.filter(o => o.id > (state.widgetOp || 0));
  for (const o of fresh) {
    if (o.type === 'add') putOnList(state.list, o.name, o.qty, o.at);
    else {
      const x = state.list.find(x => productId(x.name) === productId(o.name));
      if (x && !!x.done !== o.done) { x.done = o.done; if (!o.done) x.added = o.at; }
    }
    state.widgetOp = o.id;
  }
  return fresh.length > 0;
}

/* ---------- Zeiträume ---------- */
const pad = n => String(n).padStart(2, '0');
export const isoDay = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const isoMinute = d => `${isoDay(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
export const daysIn = ym => new Date(+ym.slice(0, 4), +ym.slice(5, 7), 0).getDate();
export function shiftMonth(ym, n) {
  const m = +ym.slice(0, 4) * 12 + +ym.slice(5, 7) - 1 + n;
  return `${Math.floor(m / 12)}-${pad(m % 12 + 1)}`;
}
export const shiftPeriod = (mode, at, n) => mode === 'month' ? shiftMonth(at, n) : String(+at + n);

// Filter der Auswahlfelder: '' | 'm0' (dieser Monat) | 'm1' (letzter) | 'q' (3 Monate) | '2026'
export function inRange(date, range, today) {
  const ym = today.slice(0, 7);
  if (!range) return true;
  if (range === 'm0') return date.slice(0, 7) === ym;
  if (range === 'm1') return date.slice(0, 7) === shiftMonth(ym, -1);
  if (range === 'q') return date.slice(0, 7) >= shiftMonth(ym, -2) && date.slice(0, 7) <= ym;
  return date.startsWith(range);
}

// Säulen der Auswertung: Monat → Tage, Jahr → Monate, Gesamt → Monate (kurz) oder Jahre (lang)
export function buckets(list, mode, at, val) {
  let keys;
  if (mode === 'month') keys = Array.from({ length: daysIn(at) }, (_, i) => `${at}-${pad(i + 1)}`);
  else if (mode === 'year') keys = Array.from({ length: 12 }, (_, i) => `${at}-${pad(i + 1)}`);
  else {
    const dates = list.map(e => e.date).sort();
    if (!dates.length) return [];
    const a = dates[0].slice(0, 7), z = dates[dates.length - 1].slice(0, 7);
    keys = [];
    if (shiftMonth(a, 17) >= z) for (let m = a; m <= z; m = shiftMonth(m, 1)) keys.push(m);
    else for (let y = +a.slice(0, 4); y <= +z.slice(0, 4); y++) keys.push(String(y));
  }
  const sums = new Map(keys.map(k => [k, 0])), len = keys[0].length;
  for (const e of list) { const k = e.date.slice(0, len); if (sums.has(k)) sums.set(k, sums.get(k) + val(e)); }
  return keys.map(key => ({ key, value: sums.get(key) }));
}

// Vergleichszeitraum davor. Läuft der Zeitraum noch, wird nur bis zum gleichen Tag verglichen.
export function previous(list, mode, at, today) {
  if (mode === 'all') return null;
  const prev = shiftPeriod(mode, at, -1);
  const running = today.startsWith(at);
  const until = running ? prev + today.slice(at.length) : prev + '~';
  return { at: prev, running, list: list.filter(e => e.date.startsWith(prev) && e.date <= until) };
}

export function groupSum(list, key, val) {
  const m = new Map();
  for (const e of list) { const k = key(e); m.set(k, (m.get(k) || 0) + val(e)); }
  return [...m].map(([id, value]) => ({ id, value })).sort((a, b) => b.value - a.value);
}
