import test from 'node:test';
import assert from 'node:assert/strict';
import { entries, products, tree, unitPrice, buckets, previous, groupSum, topRest, inRange, shiftMonth, ownPrice } from '../data.js';

const item = (name, price, o = {}) => ({ raw: name, key: name.toUpperCase(), name, price, qty: 1, choice: 'ich', ...o });
const bon = (date, items, o = {}) => ({ id: date, shop: 'REWE', date, time: '10:00', items, total: items.reduce((s, i) => s + i.price, 0) + (o.mismatch || 0), ...o });
const bons = [
  bon('2026-01-05', [item('Milch', 120), item('Brot', 300, { choice: 'halb' })]),
  bon('2026-01-31', [item('Milch', 260, { qty: 2 })], { mismatch: 40 }),
  bon('2025-12-20', [item('Milch', 110, { choice: 'sie' }), item('Käse', 500)]),
];
const all = entries(bons, i => i.name === 'Brot' ? 'brot' : 'milch');
const price = e => e.price;

test('Auswertung ergibt genau die Bon-Summen, auch bei nicht erkannten Beträgen', () => {
  assert.equal(all.reduce((s, e) => s + e.price, 0), bons.reduce((s, b) => s + b.total, 0));
});
test('eigener Anteil', () => {
  assert.deepEqual(['ich', 'halb', 'sie'].map(choice => ownPrice({ price: 100, choice })), [100, 50, 0]);
});
test('Artikel werden nach Namen zusammengefasst', () => {
  const m = products(all).find(p => p.id === 'milch');
  assert.equal(m.buys.length, 3); assert.equal(m.total, 490); assert.equal(m.last, '2026-01-31');
  assert.equal(m.buys[0].date, '2026-01-31');
});
test('Stückpreis ohne Pfand, Kilopreis bei Gewicht', () => {
  assert.equal(unitPrice({ price: 250, qty: 2, pfand: 50 }), 100);
  assert.equal(unitPrice({ price: 150, qty: '0,5 kg', unit: 300 }), 300);
});
test('Monat in Kalenderwochen, am Monatsrand gekürzt', () => {
  // Januar 2026 beginnt an einem Donnerstag und endet an einem Samstag
  const w = buckets(all, 'month', '2026-01', price);
  assert.deepEqual(w.map(b => [+b.key.slice(8), +b.end.slice(8)]), [[1, 4], [5, 11], [12, 18], [19, 25], [26, 31]]);
  assert.deepEqual(w.map(b => b.value), [0, 420, 0, 0, 300]);
});
test('Wochen decken jeden Monat lückenlos ab', () => {
  // Februar 2027 beginnt montags (genau 4 Wochen), August 2026 beginnt samstags (6 Wochen)
  assert.equal(buckets(all, 'month', '2027-02', price).length, 4);
  const aug = buckets(all, 'month', '2026-08', price);
  assert.equal(aug.length, 6); assert.equal(aug[0].end, '2026-08-02'); assert.equal(aug[5].key, '2026-08-31'); assert.equal(aug[5].end, '2026-08-31');
});
test('Säulen je Monat und gesamt', () => {
  assert.equal(buckets(all, 'year', '2026', price)[0].value, 720);
  assert.deepEqual(buckets(all, 'all', '', price).map(b => b.key), ['2025-12', '2026-01']);
});
test('fünf größte zuerst, der Rest getrennt und ohne Nullzeilen', () => {
  const rows = [9, 7, 5, 4, 3, 2, 0.2, -1].map((value, id) => ({ id, value }));
  const { top, rest } = topRest(rows, 5);
  assert.deepEqual(top.map(r => r.value), [9, 7, 5, 4, 3]); assert.deepEqual(rest.map(r => r.value), [2, -1]);
  assert.equal(topRest(rows.slice(0, 5), 5).rest.length, 0);
});
test('laufender Zeitraum wird nur bis zum gleichen Tag verglichen', () => {
  const p = previous(all, 'month', '2026-01', '2026-01-10');
  assert.equal(p.at, '2025-12'); assert.equal(p.list.length, 0);
  assert.equal(previous(all, 'month', '2026-01', '2026-03-01').list.length, 2);
});
test('Gruppen, Monate, Filter', () => {
  assert.deepEqual(groupSum(all, e => e.cat, price).map(g => g.id), ['milch', 'brot', 'sonstiges']);
  assert.equal(shiftMonth('2026-01', -1), '2025-12'); assert.equal(shiftMonth('2025-12', 1), '2026-01');
  assert.ok(inRange('2025-12-20', 'm1', '2026-01-10')); assert.ok(!inRange('2025-10-31', 'q', '2026-01-10'));
});

test('Artikelbaum: Reihenfolge der Kategorien, Unterkategorien von A bis Z, Rest am Ende, Summen stimmen', () => {
  const p = (name, cat, sub, total) => ({ name, cat, sub, total });
  const t = tree([p('x', 'b', 'Rest', 1), p('y', 'b', 'Zebra', 2), p('z', 'b', 'Äpfel', 3), p('w', 'a', '', 4), p('v', 'b', 'Äpfel', 5)], ['a', 'b', 'leer'], x => x.sub, 'Rest');
  assert.deepEqual(t.map(c => [c.id, c.list.length, c.total]), [['a', 1, 4], ['b', 4, 11]]);
  assert.deepEqual(t[1].subs.map(s => [s.name, s.list.map(x => x.name).join(''), s.total]), [['Äpfel', 'zv', 8], ['Zebra', 'y', 2], ['Rest', 'x', 1]]);
});
