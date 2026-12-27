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

/* ---------- Zeiträume ---------- */
const pad = n => String(n).padStart(2, '0');
export const isoDay = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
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
